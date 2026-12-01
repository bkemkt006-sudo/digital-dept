/**
 * 在編輯器選 selfTest 按「執行」：用正式試算表跑一遍
 * 送出 → 查進度 → 核准 → 排程 → 進度 → 結案，以及退回、留言，最後刪掉測試資料。
 * 執行期間不寄信、不推 LINE。結果看「執行記錄」。
 */
function selfTest() {
  QUIET = true;
  const approver = USERS.find(u => u.role === 'approver'), executor = USERS.find(u => u.role === 'executor');
  const made = [], fails = [];
  const ok = (name, cond) => { if (!cond) fails.push(name); console.log((cond ? '✓ ' : '✗ ') + name); };
  const expectErr = (name, fn) => { let threw = false; try { fn(); } catch (e) { threw = true; } ok(name, threw); };
  const sub = t => submit({ prefix: 'DD', data: { summary: { dept: '自測', name: '自測', manager: '自測', type: '自測', pri: '一般', title: t, due: '' }, fields: [] } });
  const st = id => track({ id: id, name: '自測' }).item.status;
  try {
    const a = sub('【自測】可刪');
    made.push(a.id);
    ok('送出有單號與驗證碼', /^DD\d{4}-\d{3}$/.test(a.id) && /^[A-Z2-9]{4}$/.test(a.code));
    ok('查進度（小寫單號）', track({ id: a.id.toLowerCase(), name: '自測' }).item.status === '待主管審核');
    expectErr('查進度：姓名錯被擋', () => track({ id: a.id, name: '別人' }));
    expectErr('未核准不能排程', () => update(executor, { id: a.id, op: 'plan', payload: { start: '2026-12-01', end: '2026-12-02' } }));
    expectErr('數位發展部不能核准', () => update(executor, { id: a.id, op: 'approve', payload: {} }));
    update(approver, { id: a.id, op: 'approve', payload: {} }, true);
    ok('只檢查不會寫入', st(a.id) === '待主管審核');
    ok('核准', update(approver, { id: a.id, op: 'approve', payload: {} }).item.status === '已核准');
    ok('排程', update(executor, { id: a.id, op: 'plan', payload: { owner: executor.name, start: '2026-12-01', end: '2026-12-02' } }).item.status === '排程中');
    ['進行中', '待驗收', '已結案'].forEach(s => ok('狀態 ' + s, update(executor, { id: a.id, op: 'status', payload: { status: s } }).item.status === s));
    ok('查進度看到結案', st(a.id) === '已結案');
    const b = sub('【自測】退回');
    made.push(b.id);
    ok('單號遞增', b.id !== a.id);
    expectErr('退回要原因', () => update(approver, { id: b.id, op: 'reject', payload: {} }));
    ok('退回', update(approver, { id: b.id, op: 'reject', payload: { note: '自測' } }).item.status === '退回');
    expectErr('退回後不能執行', () => update(executor, { id: b.id, op: 'status', payload: { status: '進行中' } }));
    ok('留言', update(approver, { id: b.id, op: 'comment', payload: { note: '自測留言' } }).ok);
    ok('清單有這兩張', readAll().filter(x => made.indexOf(x.id) >= 0).length === 2);
  } catch (e) {
    fails.push('例外：' + (e.message || e));
  } finally {
    const sh = sheet();                                   // 只刪這次建立、申請人是「自測」的列
    made.slice().reverse().forEach(id => { const r = findRow(sh, id); if (r && sh.getRange(r, 5).getValue() === '自測') sh.deleteRow(r); });
    QUIET = false;
  }
  ok('測試資料已刪除', made.every(id => !findRow(sheet(), id)));
  console.log(fails.length ? '失敗：' + fails.join('、') : '全部通過');
  if (fails.length) throw new Error('自測失敗：' + fails.join('、'));
}
