// 블로그 캘린더 월별 「총 N건」 검증(2026-12-02): 「11월」에 「1월」, 「12월」에 「2월」이 글자로 걸려 1·2월 건수가 부풀던 오류.
// 화면(docs/marketer.html renderCalendar)의 월 필터·날짜 칸 필터를 그대로 잘라 와 가짜 시트 데이터로 돌립니다. 운영 시트·서버는 건드리지 않습니다.
// 실행: node tests/blog-calendar-month.test.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const page = fs.readFileSync(path.resolve(__dirname, '../docs/marketer.html'), 'utf8');
const slice = (from, to) => { const s = page.indexOf(from), e = page.indexOf(to, s); assert(s >= 0 && e > s, 'marketer.html 에서 못 찾음: ' + from); return page.slice(s, e); };
const monthFilter = slice('      const targetMonthPad = String(currentCalMonth + 1)', '      const totalCount = monthPlans.length;');
const dayFilter = slice("        const dayPad = String(day).padStart(2, '0');", '        const cardsContainer');

// 시트 형식 그대로: 연 「YYYY년」, 월 「N월」, 날짜 「MM.DD (요일)」. 2027년은 매주 화요일 52편(1월 4·2월 4·11월 5·12월 4), 2026년 11·12월 글도 섞음.
const dow = ['일', '월', '화', '수', '목', '금', '토'];
const plan = d => ({ year: `${d.getFullYear()}년`, month: `${d.getMonth() + 1}월`, date: `${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')} (${dow[d.getDay()]})` });
const blogPlans = [plan(new Date(2026, 10, 3)), plan(new Date(2026, 11, 1)), plan(new Date(2026, 11, 15))];
for (let d = new Date(2027, 0, 5); d.getFullYear() === 2027; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7)) blogPlans.push(plan(d));
assert.equal(blogPlans.length - 3, 52);

const countMonth = (year, monthIndex) => vm.runInNewContext(`${monthFilter}
  let days = 0;
  for (let day = 1; day <= new Date(currentCalYear, currentCalMonth + 1, 0).getDate(); day++) {
${dayFilter}    days += dayPlans.length;
  }
  ({ total: monthPlans.length, days })`, { blogPlans, currentCalYear: year, currentCalMonth: monthIndex });

const real = m => blogPlans.filter(p => p.year === '2027년' && p.month === `${m + 1}월`).length;
for (const m of [0, 1, 10, 11]) {
  const { total, days } = countMonth(2027, m);
  assert.equal(total, real(m), `2027년 ${m + 1}월 「총 N건」`);
  assert.equal(days, total, `2027년 ${m + 1}월 날짜 칸 카드 합계`);
}
assert.deepEqual([0, 1, 10, 11].map(m => countMonth(2027, m).total), [4, 4, 5, 4]);
assert.equal([...Array(12).keys()].reduce((sum, m) => sum + countMonth(2027, m).total, 0), 52);
assert.deepEqual([10, 11].map(m => countMonth(2026, m).total), [1, 2]);
console.log('PASS 블로그 캘린더 1·2·11·12월 「총 N건」 = 실제 편수(4·4·5·4), 날짜 칸 합계와 같음, 2027년 합계 52편');
