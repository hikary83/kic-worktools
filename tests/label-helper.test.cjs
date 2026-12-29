// 필증 조회 프로그램(label-helper/index.php): 자동 필증 계산 규칙과 접근 제한. DB와 CMS는 부르지 않습니다.
const test = require('node:test'), assert = require('node:assert/strict'), http = require('node:http'), path = require('node:path');
const { execFileSync, spawn, spawnSync } = require('node:child_process');

const file = path.resolve(__dirname, '../label-helper/index.php').replace(/\\/g, '/');
const quiet = ['-d', 'display_errors=0', '-d', 'display_startup_errors=0'];
const skip = spawnSync('php', ['-v'], { stdio: 'ignore' }).status === 0 ? false : 'php 없음';
const php = (code, ...args) => JSON.parse(execFileSync('php', [...quiet, '-r', `require '${file}'; $a = array_map(fn($x) => json_decode($x, true), array_slice($argv, 1)); echo json_encode(${code});`, '--', ...args.map(a => JSON.stringify(a))], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));

const cert = { koc_calibration_no: '26000001-1', koc_sjs_gubun: 0, koc_pil: 2, koc_pil_chaki: 1, koc_calibration_date: '2026-12-28', koc_calibration_next_date: '2027-12-28',
  koc_next_display_int: 1, koc_mng_dvc_display: '전부 출력', koc_mng_dvc_display_int: 0, kcs_machine: 'M1', koc_manage_no: 'A7', own_kmc_idx: 10, kmc_idx: 10, km_name: '온도계' };
const small = { kpp_big: '0', kpp_reg_date: '2026-12-28' }, big = { ...small, kpp_big: '1' };
const label = (change, pill = small) => php('auto_label($a[0], $a[1])', { ...cert, ...change }, pill);

test('자동 필증은 CMS와 같은 규칙으로 계산한다', { skip }, () => {
  const basic = label({});
  assert.deepEqual(basic, { label_type: 1, label_cnt: 1, koc_calibration_no0: '26000001-1', kcs_machine0: 'M1 [A7]', koc_calibration_date0: '2026-12-28', koc_calibration_next_date0: '2027-12-28', kpo_cmi_idx0: 10 });
  assert.equal(label({}, big).label_type, 0);
  assert.equal(label({}, big).km_name0, '온도계', '품명은 대필증에만');
  assert.equal(label({ koc_sjs_gubun: 1 }, big).label_type, 6, '시험 건은 시험필증');
  assert.equal(label({ koc_mng_dvc_display: '관리번호만 출력' }).kcs_machine0, 'A7');
  assert.equal(label({ koc_mng_dvc_display: '', koc_mng_dvc_display_int: 2 }).kcs_machine0, 'M1');
  assert.equal(label({ koc_manage_no: null }).kcs_machine0, 'M1');
});

test('차기교정일: 미표기 · 자체주기 · 하루 전', { skip }, () => {
  const next = change => label(change).koc_calibration_next_date0;
  assert.equal(next({ koc_pil_chaki: 2 }), '');
  assert.equal(next({ koc_pil_chaki: 3 }), '자체교정주기에 따름');
  assert.equal(next({ koc_pil_chaki: 3, koc_sjs_gubun: 1 }), '자체시험주기에 따름');
  assert.equal(next({ koc_pil_chaki: 4 }), '2027-12-27');
  assert.equal(next({ koc_pil_chaki: 4, koc_next_display_int: 4 }), '2027-12-28', '이미 하루를 뺀 건은 다시 빼지 않음');
  assert.equal(next({ koc_pil: 0, koc_pil_chaki: 0, koc_next_display_int: 3 }), '자체교정주기에 따름', '설정이 지워진 건은 입고 설정');
});

test('값을 그대로 믿으면 안 되는 건은 안내를 붙인다', { skip }, () => {
  const notes = (change, pill = small) => php('auto_notes($a[0], $a[1])', { ...cert, ...change }, pill);
  assert.deepEqual(notes({}), []);
  assert.match(notes({ koc_pil: 0, koc_pil_chaki: 0 })[0], /설정이 지워진/);
  assert.match(notes({}, { ...small, kpp_reg_date: '2026-12-01' })[0], /2026-12-01/);
  assert.match(notes({ kmc_idx: null })[0], /0이 들어갑니다.*CMI ID: 10\)/);
  assert.match(notes({ kmc_idx: 99 })[0], /다른 번호\(99\).*CMI ID: 10\)/);
  assert.match(notes({ kmc_idx: 99, own_kmc_idx: null })[0], /CMI ID: 없음\)/);
});

test('여러 장 응답에서 찾는 번호 한 장만 꺼낸다', { skip }, () => {
  const list = { label_type: 1, label_cnt: 12 };
  for (let i = 0; i < 12; i++) { list['koc_calibration_no' + i] = '26000001-' + (i + 1); list['kcs_machine' + i] = 'M' + (i + 1); }
  assert.deepEqual(php('pick_label($a[0], $a[1])', list, '26000001-2'), { label_type: 1, label_cnt: 1, koc_calibration_no0: '26000001-2', kcs_machine0: 'M2' });
  assert.equal(php('pick_label($a[0], $a[1])', list, '26000001-99'), null);
  assert.equal(php('pick_label($a[0], $a[1])', null, '26000001-1'), null);
});

test('업무 도구 화면이 아닌 곳의 요청은 거절한다', { skip }, async t => {
  const port = 18791;
  const server = spawn('php', [...quiet, '-S', '127.0.0.1:' + port, file], { stdio: 'ignore' });
  t.after(() => server.kill());
  const Origin = 'https://hikary83.github.io';
  const call = (query, headers, method = 'GET') => new Promise((ok, no) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/' + query, method, headers }, res => { res.resume(); res.on('end', () => ok(res)); });
    req.on('error', no); req.end();
  });
  for (let i = 0; ; i++) {
    try { await call('', {}); break; } catch (e) { if (i > 50) throw e; await new Promise(r => setTimeout(r, 100)); }
  }
  const good = '?server=prod&group=1&no=26000001-1';
  assert.equal((await call(good, {})).statusCode, 403, '출처 없음');
  const other = await call(good, { Origin: 'https://example.com' });
  assert.equal(other.statusCode, 403); assert.equal(other.headers['access-control-allow-origin'], undefined);
  assert.equal((await call(good, { Origin, Host: 'evil.example:' + port })).statusCode, 403, '다른 주소 이름으로 접근');
  assert.equal((await call(good, { Origin }, 'DELETE')).statusCode, 405);
  assert.equal((await call('', {}, 'POST')).statusCode, 403, '출처 없는 요청으로는 끌 수 없음');
  assert.equal((await call('', { Origin: 'https://example.com' }, 'POST')).statusCode, 403, '다른 사이트에서는 끌 수 없음');
  assert.equal((await call('?ping=1', { Origin })).statusCode, 200);
  assert.equal((await call('', { Origin }, 'OPTIONS')).statusCode, 204);
  for (const bad of ['?server=x&group=1&no=26000001-1', '?server=prod&group=5&no=26000001-1', "?server=prod&group=1&no=1'or'1", '?server=prod&group=1&no[]=1', '?server=prod&group=1']) {
    assert.equal((await call(bad, { Origin })).statusCode, 400, bad);
  }
  assert.equal((await call('', { Origin }, 'POST')).statusCode, 200, '화면에서는 끌 수 있음');
  for (let i = 0; server.exitCode === null; i++) { assert.ok(i < 80, '종료를 눌렀는데 계속 켜져 있음'); await new Promise(r => setTimeout(r, 100)); }
});
