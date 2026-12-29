// 필증 출력 확인 화면: 조회 프로그램 응답을 가짜로 넣어 서버·지사 전환, 표시, 꺼져 있을 때 안내를 검사합니다. DB와 CMS는 부르지 않습니다.
// 실행: NODE_PATH=<playwright 위치> node tests/print-label.ui.cjs
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { chromium } = require('playwright');

const docs = path.resolve(__dirname, '../docs'), site = 'https://hikary83.github.io';
const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const list = { label_type: 1, label_cnt: 1, koc_calibration_no0: '26000001-1', kcs_machine0: '<b id="hack">M1</b>', koc_calibration_date0: '2026-12-28', koc_calibration_next_date0: '', kpo_cmi_idx0: 10 };
const found = { no: '26000001-1', registered: true, more: false, auto: { list, notes: ['예시 안내'], issued: [{ date: '2026-12-28', name: '예시 직원' }] },
  requests: [{ id: 7, date: '2026-12-29', name: '예시 직원', kind: '결재상신 화면', total: 3, list }, { id: 6, date: '2026-12-28', name: '예시 직원', kind: '', total: 1, list: null }] };

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.addInitScript(() => localStorage.setItem('kic-session', JSON.stringify({ token: 't'.repeat(64), id: 'tester', name: '테스트', role: 'admin', keep: true })));
    const calls = [], errors = [];
    let answer = null, stops = 0;
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === site) {
        const file = path.join(docs, url.pathname.replace('/kic-worktools/', '/'));
        return fs.existsSync(file) ? route.fulfill({ contentType: types[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) }) : route.fulfill({ status: 404, body: '' });
      }
      if (url.host === '127.0.0.1:8791') {
        if (route.request().method() === 'POST') { if (++stops === 2) answer = null; return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': site }, body: '{"off":true}' }); }
        if (!url.searchParams.has('ping')) calls.push(Object.fromEntries(url.searchParams));
        return answer ? route.fulfill({ status: answer.status || 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': site }, body: JSON.stringify(answer.body) }) : route.abort();
      }
      if (/kic21\.co\.kr|allorigins|corsproxy/.test(url.host)) errors.push('부르면 안 되는 주소: ' + url.host);
      return url.hostname === 'cdn.tailwindcss.com' || url.pathname.includes('/qrcode-generator/') ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(site + '/kic-worktools/print.html');
    const status = page.locator('#formStatus'), result = page.locator('#result');
    const search = async no => { await page.fill('#calNo', no); await page.press('#calNo', 'Enter'); await page.waitForFunction(() => !document.querySelector('#searchBtn').disabled); };

    const stop = page.locator('#stopBtn');
    assert.equal(await stop.isVisible(), false, '꺼져 있으면 종료 버튼 없음');
    await page.evaluate(() => { window.started = 0; window.startHelper = () => { window.started++; }; }); // 실제 프로그램은 켜지 않음
    await page.fill('#calNo', ' 26000001-1 '); await page.press('#calNo', 'Enter');
    await page.waitForFunction(() => window.started === 1);
    assert.match(await status.innerText(), /켜고 있습니다/);
    assert.equal(calls.length, 0, '켜지기 전에는 조회하지 않음');
    answer = { body: { server: 'prod', serverName: '운영', items: [found] } };
    await page.waitForFunction(() => !document.querySelector('#searchBtn').disabled);
    assert.equal(calls.length, 1, '켜지면 다시 누르지 않아도 이어서 조회');
    assert.equal(await stop.isVisible(), true, '켜지면 종료 버튼 표시');
    assert.deepEqual(calls.at(-1), { server: 'prod', group: '1', no: '26000001-1' });
    const text = await result.innerText();
    for (const want of ['교정필증(소)', '발행 기록 1회', '예시 안내', '출력 요청 이력 2건', '3장 함께 요청', '결재상신 화면', '빈칸', 'CMS에서 내용을 받지 못했습니다']) assert.ok(text.includes(want), want);
    assert.equal(await page.locator('#hack').count(), 0, '값은 글자로만 표시');
    assert.deepEqual(await result.locator('figcaption').allInnerTexts(), ['스캔하면 10', '스캔하면 10']);
    assert.equal(await result.locator('figure svg').count(), 2, '필증마다 QR 그림');

    const qr = await page.evaluate(() => {
      const label = (type, cmi) => ({ label_type: type, koc_calibration_no0: '26000001-1', kpo_cmi_idx0: cmi });
      const texts = [qrText(label(1, 0), 0, true), qrText(label(0, 10), 0, true), qrText(label(1, 10), 0), qrText(label(1), 0), qrText(label(5), 0)];
      const zero = qrFigure('0,'), none = qrFigure('');
      const lib = window.qrcode; window.qrcode = undefined;
      const offline = qrFigure('10,'); window.qrcode = lib;
      return { texts, zero, none, offline };
    });
    assert.deepEqual(qr.texts, ['0,', '10,', '10', '', '26000001-1'], '출력 프로그램이 QR에 넣는 글자');
    assert.match(qr.zero, /<svg.*--err.*스캔하면 <[^>]*>0</s, 'CMI ID가 없는 자동 필증은 0이 든 QR을 빨간 글씨로 표시');
    assert.match(qr.none, /QR 없음/);
    assert.ok(!qr.offline.includes('<svg') && /스캔하면 <[^>]*>10</.test(qr.offline), 'QR 도구를 못 받아도 값은 표시');

    await page.check('input[name="server"][value="dev"]');
    assert.equal(await result.innerText(), '', '서버를 바꾸면 이전 결과를 지움');
    await page.selectOption('#mGroup', '12');
    answer = { body: { server: 'dev', serverName: '개발', items: [] } };
    await search('26000001-2');
    assert.deepEqual(calls.at(-1), { server: 'dev', group: '12', no: '26000001-2' });
    assert.match(await status.innerText(), /개발 부산지사에 이 교정번호가 없습니다/);

    answer = { body: { server: 'dev', serverName: '개발', items: [{ ...found, registered: false, auto: null }] } };
    await search('26000001-3');
    assert.match(await result.innerText(), /접수된 교정번호가 아닙니다/);

    answer = { status: 502, body: { error: '개발 DB를 조회하지 못했습니다.' } };
    await search('26000001-1');
    assert.match(await status.innerText(), /개발 DB를 조회하지 못했습니다/);

    await page.locator('#manualBox summary').click();
    await page.fill('#apiResponse', '\n' + JSON.stringify({ list: { ...list, koc_calibration_no1: '26000001-2' } }) + '\n<pre>Array</pre>');
    await page.getByRole('button', { name: '내용 보기' }).click();
    assert.match(await page.locator('#responseStatus').innerText(), /2장/);

    await stop.click();
    await page.waitForFunction(() => /종료했습니다/.test(document.querySelector('#formStatus').textContent));
    assert.equal(stops, 2, '두 번 켜져 있으면 둘 다 종료');
    assert.equal(await stop.isVisible(), false, '끄면 종료 버튼이 사라짐');
    assert.equal(await page.evaluate(() => window.started), 1, '켜져 있을 때는 다시 켜지 않음');

    // 윈도우가 아니면(휴대폰) 켜려고 기다리지 않고 바로 안내한다
    await page.evaluate(() => Object.defineProperty(navigator, 'userAgent', { value: 'iPhone' }));
    await search('26000001-1');
    assert.match(await status.innerText(), /setup\.cmd/, '켤 수 없으면 등록 방법 안내');
    assert.equal(await page.evaluate(() => window.started), 1);

    await stop.evaluate(b => { b.style.display = ''; }); // 버튼 두 개가 다 보일 때의 폭도 확인
    await page.setViewportSize({ width: 360, height: 780 });
    await page.waitForFunction(() => document.documentElement.scrollWidth <= 360, null, { timeout: 5000 }); // 360px 에서 옆으로 넘치지 않음
    assert.deepEqual(errors, []);
    console.log('print-label.ui: 통과');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
