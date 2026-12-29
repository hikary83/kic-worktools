<?php
// 필증 조회 프로그램 (조회 전용). 이 PC 안(127.0.0.1)에서만 열리고, 업무 도구 화면이 보낸 요청만 받는다.
// 켜기: 화면의 [조회] (처음 한 번 setup.cmd 로 등록) / 끄기: 화면의 [종료]. start.cmd 는 창을 띄워 켜는 예비 방법
// DB 접속 정보는 이 PC에 이미 있는 설정 파일에서 읽기만 한다. 이 저장소에는 넣지 않는다.

const ALLOWED_ORIGIN = 'https://hikary83.github.io';
const COMPANY = 100;                                   // 코리아인스트루먼트
const GROUPS = [1, 11, 12];                            // 본사, 대전, 부산
const MAX_REQUESTS = 20;
const SERVERS = [
    'prod' => ['name' => '운영', 'host' => 'userver36-131', 'cms' => 'https://cms.kic21.co.kr'],
    'dev'  => ['name' => '개발', 'host' => 'localhost.localdomain', 'cms' => 'https://dev-cms.kic21.co.kr'],
];

/** CMS가 교정할 때 자동으로 뽑는 필증과 같은 규칙 (cms get_correct_excel_info.php 의 resp_progress) */
function auto_label(array $r, array $pill): array
{
    $exam = (int)$r['koc_sjs_gubun'] === 1;
    $big = !$exam && (int)$pill['kpp_big'] === 1;
    $machine = trim((string)$r['kcs_machine']);
    $manage = trim((string)$r['koc_manage_no']);
    $show = match ((string)$r['koc_mng_dvc_display']) {
        '' => (int)$r['koc_mng_dvc_display_int'],
        '전부 출력' => 0,
        '관리번호만 출력' => 1,
        default => 2,
    };
    $chaki = (int)$r['koc_pil_chaki'];
    // 출력한 뒤 필증 설정이 지워진 건은 입고 때 설정으로 계산한다
    if ((int)$r['koc_pil'] === 0 && $chaki === 0) $chaki = (int)$r['koc_next_display_int'];
    $next = (string)$r['koc_calibration_next_date'];

    $list = [
        'label_type' => $exam ? 6 : ($big ? 0 : 1),
        'label_cnt' => 1,
        'koc_calibration_no0' => $r['koc_calibration_no'],
        'kcs_machine0' => match ($show) {
            0 => $manage ? "$machine [$manage]" : $machine,
            1 => $manage,
            default => $machine,
        },
        'koc_calibration_date0' => $r['koc_calibration_date'],
        'koc_calibration_next_date0' => match ($chaki) {
            1 => $next,
            3 => $exam ? '자체시험주기에 따름' : '자체교정주기에 따름',
            // 입고 때 이미 하루를 뺀 건(4)은 다시 빼지 않는다
            4 => $next === '' || (int)$r['koc_next_display_int'] === 4 ? $next : date('Y-m-d', strtotime("$next -1 day")),
            default => '',
        },
        'kpo_cmi_idx0' => (int)$r['kmc_idx'],
    ];
    if ($big) $list['km_name0'] = $r['km_name'];
    return $list;
}

/** 자동 필증 값을 그대로 믿으면 안 되는 경우를 알려준다 */
function auto_notes(array $r, array $pill): array
{
    $notes = [];
    if ((int)$r['koc_pil'] === 0 && (int)$r['koc_pil_chaki'] === 0) {
        $notes[] = '출력한 뒤 필증 설정이 지워진 건이라, 차기교정일은 입고 때 설정으로 계산했습니다.';
    }
    if ($pill['kpp_reg_date'] !== $r['koc_calibration_date']) {
        $notes[] = "발행 기록의 교정일은 {$pill['kpp_reg_date']}입니다. 출력한 뒤 교정일이 바뀌었을 수 있습니다.";
    }
    $qr = (int)$r['kmc_idx'];
    $own = (int)$r['own_kmc_idx'];
    if (!$qr) $notes[] = 'QR은 찍히지만 CMI ID 대신 0이 들어갑니다.' . ($own ? " (이 건의 CMI ID: $own)" : '');
    elseif ($qr !== $own) $notes[] = "QR에 이 건의 CMI ID가 아닌 다른 번호({$qr})가 들어갑니다. (이 건의 CMI ID: " . ($own ?: '없음') . ')';
    return $notes;
}

/** CMS 응답의 여러 장 중 찾는 교정번호 한 장만 꺼낸다 */
function pick_label(?array $list, string $no): ?array
{
    foreach ($list ?? [] as $key => $value) {
        if (!preg_match('/^koc_calibration_no(\d+)$/', $key, $m) || strcasecmp((string)$value, $no) !== 0) continue;
        $one = ['label_type' => $list['label_type'] ?? '', 'label_cnt' => 1];
        foreach ($list as $k => $v) {
            if (preg_match('/^(\D+)(\d+)$/', $k, $p) && $p[2] === $m[1]) $one[$p[1] . '0'] = $v;
        }
        return $one;
    }
    return null;
}

function connect(string $server): mysqli
{
    if ($server === 'dev') {
        include dirname(__DIR__, 2) . '/cms.kic21.co.kr/www/config/dbconfig.php';
        $c = ['host' => $host, 'user' => $user, 'password' => $password, 'port' => 3306];
    } else {
        $c = ['port' => 3306];
        foreach (file(getenv('USERPROFILE') . '/.kic-db/my.cnf', FILE_IGNORE_NEW_LINES) as $line) {
            if ($line === '' || $line[0] === '[' || $line[0] === '#') continue;
            [$k, $v] = array_pad(explode('=', $line, 2), 2, '');
            $c[trim($k)] = $v;
        }
    }
    $db = mysqli_init();
    $db->options(MYSQLI_OPT_CONNECT_TIMEOUT, 5);
    $db->real_connect($c['host'], $c['user'], $c['password'], 'kic', (int)$c['port']);
    $db->set_charset('utf8mb4');
    $db->query('SET SESSION TRANSACTION READ ONLY');
    // 날짜로는 운영·개발을 구분할 수 없어 서버 이름으로 확인한다
    if ($db->query('select @@hostname')->fetch_row()[0] !== SERVERS[$server]['host']) {
        throw new RuntimeException(SERVERS[$server]['name'] . ' DB가 아닌 다른 서버에 연결되어 조회를 멈췄습니다.');
    }
    return $db;
}

function rows(mysqli $db, string $sql, array $args): array
{
    return $db->execute_query($sql, $args)->fetch_all(MYSQLI_ASSOC);
}

/** 출력 요청 번호별로 CMS 응답(출력 프로그램이 받는 값)을 한꺼번에 받는다 */
function cms_labels(string $server, int $group, array $ids): array
{
    $multi = curl_multi_init();
    $calls = [];
    foreach ($ids as $id) {
        $url = SERVERS[$server]['cms'] . '/correction/get_correct_excel_info.php?' . http_build_query([
            'kpo_idx' => $id, 'cmd' => 'resp_print_label', 'koc_debug' => 0, 'm_group' => $group, 'm_company_idx' => COMPANY,
        ]);
        $calls[$id] = curl_init($url);
        curl_setopt_array($calls[$id], [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 10, CURLOPT_SSL_OPTIONS => CURLSSLOPT_NATIVE_CA]);
        curl_multi_add_handle($multi, $calls[$id]);
    }
    do {
        curl_multi_exec($multi, $running);
        if ($running) curl_multi_select($multi, 0.5);
    } while ($running);
    return array_map(function ($call) {
        $text = (string)curl_multi_getcontent($call);
        $start = strpos($text, '{');
        return $start === false ? null : (json_decode(substr($text, $start), true)['list'] ?? null);
    }, $calls);
}

function lookup(string $server, int $group, string $no): array
{
    $db = connect($server);
    $items = [];
    $found = rows($db, 'select koc_idx from mem_order_calibration where m_company_idx=? and m_group=? and koc_calibration_no=? order by koc_idx desc limit 5', [COMPANY, $group, $no]);
    // 접수되지 않은 번호로 수동 출력한 건도 찾도록, 없으면 -1로 한 번 돈다 (0은 옛 발행 기록에 쓰여 있다)
    foreach (array_column($found, 'koc_idx') ?: [-1] as $koc) {
        // CMS와 같은 조인. 같은 기기번호가 여러 장비로 등록돼 있으면 CMS도 첫 줄의 QR 번호를 쓴다
        $cert = rows($db, 'select a.koc_calibration_no, a.koc_sjs_gubun, a.koc_pil, a.koc_pil_chaki, a.koc_calibration_date, a.koc_calibration_next_date,
                a.koc_next_display_int, a.koc_mng_dvc_display, a.koc_mng_dvc_display_int, a.kcs_machine, a.koc_manage_no,
                a.kmc_idx own_kmc_idx, b.km_name, c.kmc_idx
            from mem_order_calibration a
            left join mem_measuring b on a.km_idx=b.km_idx and a.from_m_company_idx=b.m_company_idx and a.from_m_group=b.m_group
            left join mem_measuring_customer c on c.kmi_idx=b.kmi_idx and c.kcs_machine=a.kcs_machine
            where a.koc_idx=? and a.m_company_idx=? and a.m_group=?', [$koc, COMPANY, $group])[0] ?? null;
        $pills = rows($db, 'select kpp_big, kpp_reg_date, kpp_reg_name from mem_pill_paper where koc_idx=? and m_company_idx=? and m_group=? order by kpp_idx desc', [$koc, COMPANY, $group]);
        // ponytail: 요청 표(약 200만 줄)를 매번 훑어 1~3초. 더 느려지면 최근 N만 줄로 좁힌다
        $requests = rows($db, "select p.kpo_idx, p.print_type, p.kpo_auto, p.print_chki, p.reg_datetime,
                if(p.kpo_auto=1, 1, 1+length(p.koc_idx)-length(replace(p.koc_idx,',',''))) total,
                (select m_name from common_member where m_id=p.reg_m_id limit 1) reg_name
            from mem_print_ok_tmp p
            where p.m_company_idx=? and p.m_group=?
                and ((p.kpo_auto=0 and find_in_set(?, p.koc_idx)) or (p.kpo_auto=1 and p.print_type in (1,2) and p.kpo_cal_no=?))
            order by p.kpo_idx desc limit " . (MAX_REQUESTS + 1), [COMPANY, $group, $koc, $no]);
        if (!$cert && !$requests) continue;
        $more = count($requests) > MAX_REQUESTS;
        $requests = array_slice($requests, 0, MAX_REQUESTS);
        $labels = $requests ? cms_labels($server, $group, array_column($requests, 'kpo_idx')) : [];
        $items[] = [
            'no' => $cert['koc_calibration_no'] ?? $no,
            'registered' => (bool)$cert,
            'auto' => $pills ? [
                'list' => auto_label($cert, $pills[0]),
                'notes' => auto_notes($cert, $pills[0]),
                'issued' => array_map(fn($p) => ['date' => $p['kpp_reg_date'], 'name' => $p['kpp_reg_name']], $pills),
            ] : null,
            'requests' => array_map(fn($q) => [
                'id' => (int)$q['kpo_idx'],
                'date' => $q['reg_datetime'],
                'name' => $q['reg_name'],
                'kind' => $q['kpo_auto'] ? '수동 입력' : ((int)$q['print_chki'] === 98 ? '결재상신 화면' : ''),
                'total' => (int)$q['total'],
                'list' => pick_label($labels[$q['kpo_idx']], $no),
            ], $requests),
            'more' => $more,
        ];
    }
    return ['server' => $server, 'serverName' => SERVERS[$server]['name'], 'items' => $items];
}

function reply(int $status, array $body): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

if (PHP_SAPI !== 'cli-server') return;   // 테스트에서는 위 함수만 쓴다

// 다른 사이트가 이 PC의 조회 프로그램을 몰래 부르지 못하게 막는다
if (($_SERVER['HTTP_HOST'] ?? '') !== '127.0.0.1:' . $_SERVER['SERVER_PORT'] || ($_SERVER['HTTP_ORIGIN'] ?? '') !== ALLOWED_ORIGIN) {
    reply(403, ['error' => 'KIC 업무 도구 화면에서만 조회할 수 있습니다.']);
}
header('Access-Control-Allow-Origin: ' . ALLOWED_ORIGIN);
header('Vary: Origin');
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    header('Access-Control-Allow-Private-Network: true');
    http_response_code(204);
    exit;
}
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    // [종료]: 응답을 보낸 뒤 이 프로그램만 끈다
    pclose(popen('start /b "" cmd /c "ping -n 2 127.0.0.1 >nul & taskkill /F /PID ' . getmypid() . ' >nul"', 'r'));
    reply(200, ['off' => true]);
}
if ($_SERVER['REQUEST_METHOD'] !== 'GET') reply(405, ['error' => '조회만 할 수 있습니다.']);
if (isset($_GET['ping'])) reply(200, ['on' => true]);

$param = fn(string $k) => is_string($_GET[$k] ?? null) ? trim($_GET[$k]) : '';
if (!isset(SERVERS[$param('server')])) reply(400, ['error' => '접속 서버를 선택해 주세요.']);
if (!in_array((int)$param('group'), GROUPS, true)) reply(400, ['error' => '지사를 선택해 주세요.']);
if (!preg_match('/^[0-9A-Za-z-]{3,30}$/', $param('no'))) reply(400, ['error' => '교정번호를 확인해 주세요. 예: 26033383-1']);

mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
try {
    reply(200, lookup($param('server'), (int)$param('group'), $param('no')));
} catch (Throwable $e) {
    // DB 오류 문구에는 계정·주소가 들어 있어 번호만 돌려준다. 직접 만든 안내(RuntimeException)만 그대로 보낸다
    reply(502, ['error' => $e::class === RuntimeException::class
        ? $e->getMessage()
        : SERVERS[$param('server')]['name'] . " DB를 조회하지 못했습니다. (오류 {$e->getCode()})"]);
}
