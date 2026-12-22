// 새로 등록한 행에도 시트 드롭다운이 붙는지 확인합니다. 합성 시트만 사용합니다.
const test=require('node:test'),assert=require('node:assert/strict');
const {fixture,record}=require('./fixtures/helpdesk-insertion-fixture.cjs');
// 가상 실행 환경의 Date 로 바꿔야 서버 코드의 날짜 비교(instanceof)가 실제처럼 동작합니다.
const add=(f,extra)=>{f.state.rows.forEach(row=>{row[2]=new f.context.Date(row[2]);});return f.context.addIssueFromDashboard({receiptDate:'2026-10-24',sourceTime:'08:00',branch:'서울본사',requester:'예시 직원',system:'CMS',type:'오류',title:'새 요청',details:'본문',...extra});};
test('맨 위에 등록한 새 행에도 드롭다운이 붙고 띄어쓰기만 다른 유형은 목록 값으로 저장한다',()=>{
  const f=fixture(),result=add(f,{type:'기능개선'});
  assert.equal(f.state.rows[0][0],result.id);assert.equal(f.state.rows[0][5],'기능 개선');assert.deepEqual(f.state.dropdowns,[true,true,true,true]);
});
test('지난 날짜로 중간·맨 아래에 등록해도 빈 행 없이 저장되고 드롭다운이 남는다',()=>{
  const middle=fixture([record(1),record(1,'이전 날짜',{date:'2026-10-21'})]),a=add(middle,{receiptDate:'2026-10-22',type:'목록에 없는 유형'});
  assert.equal(middle.state.rows[1][0],a.id);assert.equal(middle.state.rows[1][5],'목록에 없는 유형');assert.deepEqual(middle.state.dropdowns,[true,true,true]);
  const last=fixture([record(1)]),b=add(last,{receiptDate:'2026-10-20'});
  assert.equal(last.state.rows[1][0],b.id);assert.deepEqual(last.state.dropdowns,[true,true]);
});
test('드롭다운 복사가 실패해도 이미 저장한 등록은 성공으로 알린다',()=>{
  const f=fixture();f.state.copyFailure=true;const result=add(f);assert.equal(result.success,true);assert.equal(f.state.rows[0][0],result.id);
});
test('중간 등록은 드롭다운 복사까지 한 번에 저장하고 유형 띄어쓰기를 맞춘다',()=>{
  for(const [afterId,at] of [['IT-261023-001',2],['IT-261023-002',1]]){
    const f=fixture(),p=f.preview(afterId);assert.equal(p.allowed,true);f.state.dropdowns=[true,true,true];f.insert(p.token,{type:'단순문의'});
    assert.equal(f.state.rows[at][5],'단순 문의');assert.deepEqual(f.state.dropdowns,[true,true,true,true]);assert.equal(f.state.batches.length,1);
  }
});
test('중간 등록 행이 맨 위에 들어가면 아래 행의 드롭다운을, 맨 아래면 윗행의 드롭다운을 복사한다',()=>{
  const f=fixture([record(2),record(1)]),snapshot=f.snapshot(),form={branch:'서울본사',title:'t',details:'d'};
  const paste=time=>f.context.hdInsertBatchRequests_(f.sheet,snapshot,{id:'IT-261023-009',time,changes:[]},form,'t').at(-1).copyPaste;
  const top=paste(Date.parse('2026-10-23T18:00:00+09:00'));assert.deepEqual([top.source.startRowIndex,top.destination.startRowIndex],[3,2]);
  const bottom=paste(Date.parse('2026-10-22T18:00:00+09:00'));assert.deepEqual([bottom.source.startRowIndex,bottom.destination.startRowIndex],[3,4]);
});
test('시트 메뉴로 만든 새 입력칸에도 드롭다운이 붙는다',()=>{
  const f=fixture(),range=f.sheet.getRange;f.sheet.getRange=(...args)=>Object.assign(range(...args),{activate(){}});f.context.insertNewIssueRow();
  assert.deepEqual(f.state.dropdowns,[true,true,true,true]);
});
