/**
 * 在編輯器選 selfTest 按「執行」：用正式試算表跑一遍
 * 送出 → 查進度 → 核准 → 排程 → 進度 → 結案，以及退回、留言，最後刪掉測試資料。
 * 執行期間不寄信、不推 LINE。結果看「執行記錄」。
 */
function selfTest() {
  QUIET = true;
  const approver = USERS.find(u => u.role === 'approver'), executor = USERS.find(u => u.role === 'executor');
  const made = [], fails = [], P = PropertiesService.getScriptProperties(), seq0 = {};
  Object.keys(P.getProperties()).forEach(k => { if (/^seq:/.test(k)) seq0[k] = P.getProperty(k); });
  const ok = (name, cond) => { if (!cond) fails.push(name); console.log((cond ? '✓ ' : '✗ ') + name); };
  const expectErr = (name, fn) => { let threw = false; try { fn(); } catch (e) { threw = true; } ok(name, threw); };
  const sub = t => submit({ prefix: 'DD', data: { summary: { dept: '自測', name: '自測', manager: '自測', type: '自測', pri: '一般', title: t, due: '' }, fields: [] } });
  const st = id => track({ id: id, name: '自測' }).item.status;
  try {
    const a = sub('【自測】可刪');
    made.push(a.id);
    ok('送出有單號', /^DD\d{4}-\d{3}$/.test(a.id));
    ok('查進度（小寫單號）', track({ id: a.id.toLowerCase(), name: '自測' }).item.status === '待主管審核');
    expectErr('查進度：姓名錯被擋', () => track({ id: a.id, name: '別人' }));
    expectErr('未核准不能排程', () => update(executor, { id: a.id, op: 'plan', payload: { start: '2026-12-01', end: '2026-12-02' } }));
    expectErr('數位發展部不能核准', () => update(executor, { id: a.id, op: 'approve', payload: {} }));
    update(approver, { id: a.id, op: 'approve', payload: {} }, true);
    ok('只檢查不會寫入', st(a.id) === '待主管審核');
    ok('核准', update(approver, { id: a.id, op: 'approve', payload: {} }).item.status === '已核准');
    const self = { name: '自測', role: 'reviewer' }, pick = at => update(self, { id: a.id, op: 'meet', payload: { at: at } });
    let d0 = addDays(nowLocal().slice(0, 10), 1); while (!workday(d0)) d0 = addDays(d0, 1);
    const d1 = addDays(d0, 6);
    expectErr('排程前不能選面談', () => pick(d0 + 'T14:00'));
    const planned = update(executor, { id: a.id, op: 'plan', payload: { owner: executor.name, start: d0, end: d1 } }).item;
    ok('排程', planned.status === '排程中');
    expectErr('別人不能選面談', () => update({ name: '自測別人', role: 'reviewer' }, { id: a.id, op: 'meet', payload: { at: d0 + 'T14:00' } }));
    expectErr('排程期間外不能選', () => pick(addDays(d1, 7) + 'T14:00'));
    expectErr('不是卡片上的時段不能選', () => pick(d0 + 'T13:00'));
    let free = '';                                       // 正式資料可能已有別張單的面談，挑一個空的
    meetDays(planned).some(d => MEET_SLOTS.some(t => { if ((meetsByDay(a.id)[d] || []).indexOf(t) < 0) { free = d + 'T' + t; return true; } return false; }));
    ok('申請人在排程期間內選面談', !!free && pick(free).item.meet.at === free);
    ok('查進度看得到面談', track({ id: a.id, name: '自測' }).item.meet.at === free);
    ok('申請人說都不行', update(self, { id: a.id, op: 'meetNo', payload: {} }).item.meet.no === true);
    ok('重新排程後請申請人重選', update(executor, { id: a.id, op: 'plan', payload: { owner: executor.name, start: d0, end: d1 } }).item.meet === null);
    ['進行中', '待驗收', '已結案'].forEach(s => ok('狀態 ' + s, update(executor, { id: a.id, op: 'status', payload: { status: s } }).item.status === s));
    ok('查進度看到結案', st(a.id) === '已結案');
    const b = sub('【自測】退回');
    made.push(b.id);
    ok('單號遞增', b.id !== a.id);
    expectErr('退回要原因', () => update(approver, { id: b.id, op: 'reject', payload: {} }));
    ok('退回', update(approver, { id: b.id, op: 'reject', payload: { note: '自測' } }).item.status === '退回');
    expectErr('退回後不能執行', () => update(executor, { id: b.id, op: 'status', payload: { status: '進行中' } }));
    const again = { editId: b.id, data: { summary: { dept: '別的部門', name: '別人', title: '【自測】退回後重送' }, fields: [{ id: 'now', label: '現況與問題', value: '補上資料' }] } };
    expectErr('別人不能修改重送', () => resubmitAs('自測別人', again));
    ok('申請人取回原本內容', draftAs('自測', b.id).item.id === b.id);
    const rs = resubmitAs('自測', again), rb = track({ id: b.id, name: '自測' }).item;
    ok('修改後重送：同單號、回到退回那一關、部門申請人不變', rs.ok && rs.id === b.id && rb.status === '待主管審核' && rb.title === '【自測】退回後重送' && rb.dept === '自測' && rb.name === '自測');
    expectErr('不是退回狀態不能再重送', () => resubmitAs('自測', again));
    ok('再退回一次', update(approver, { id: b.id, op: 'reject', payload: { note: '自測' } }).item.status === '退回');
    ok('留言', update(approver, { id: b.id, op: 'comment', payload: { note: '自測留言' } }).ok);
    ok('清單有這兩張', readAll().filter(x => made.indexOf(x.id) >= 0).length === 2);
    // 多關審核：找一個部門主管不是黃淑芬的部門（例：財務部 → 劉怡伶 → 黃淑芬）
    const dd = orgData().find(d => d.manager && d.manager !== approver.name);
    if (dd) {
      const c = submit({ prefix: 'DD', data: { summary: { dept: dd.name, name: '自測', manager: dd.manager, type: '自測', pri: '一般', title: '【自測】多關', due: '' }, fields: [] } });
      made.push(c.id);
      const cr = readAll().find(x => x.id === c.id);
      ok('關卡：部門主管 → ' + approver.name, JSON.stringify(cr.chain) === JSON.stringify([dd.manager, approver.name]));
      expectErr('還沒輪到的人不能核准', () => update({ name: '自測別人', role: 'reviewer' }, { id: c.id, op: 'approve', payload: {} }));
      ok('第一關核准後還在待審核', update({ name: dd.manager, role: 'reviewer' }, { id: c.id, op: 'approve', payload: {} }).item.stage === 1);
      ok('最後一關核准', update(approver, { id: c.id, op: 'approve', payload: {} }).item.status === '已核准');
    } else console.log('（組織圖沒有部門主管不是 ' + approver.name + ' 的部門，跳過多關審核）');
    // 附件：拿上傳金鑰 → 存到雲端硬碟 → 內容對、沒有分享
    const u = submit({ prefix: 'DD', data: { summary: { dept: '自測', name: '自測', manager: '自測', type: '自測', pri: '一般', title: '【自測】附件', due: '' }, fields: [], upload: 1 } });
    made.push(u.id);
    ok('附件：拿到上傳金鑰', !!u.upKey);
    expectErr('附件：金鑰不對被擋', () => attach({ id: u.id, key: 'x', name: '自測.txt', data: Utilities.base64Encode('自測') }));
    ok('附件：上傳', attach({ id: u.id, key: u.upKey, name: '自測.txt', type: 'text/plain', data: Utilities.base64Encode('自測附件', Utilities.Charset.UTF_8) }).count === 1);
    const f = DriveApp.getFileById(readAll().find(x => x.id === u.id).files[0].id);
    ok('附件：雲端硬碟檔案內容正確', f.getBlob().getDataAsString() === '自測附件');
    ok('附件：沒有分享（只有數位發展部打得開）', f.getSharingAccess() === DriveApp.Access.PRIVATE);
    ok('附件：查進度只給數量', track({ id: u.id, name: '自測' }).item.files === 1);
  } catch (e) {
    fails.push('例外：' + (e.message || e));
  } finally {
    const sh = sheet();                                   // 只刪這次建立、申請人是「自測」的列
    made.slice().reverse().forEach(id => {
      const r = findRow(sh, id); if (!r || sh.getRange(r, 5).getValue() !== '自測') return;
      try { const it = filesRoot().getFoldersByName(id); while (it.hasNext()) it.next().setTrashed(true); } catch (e) { }   // 附件資料夾丟垃圾桶
      sh.deleteRow(r);
    });
    Object.keys(seq0).forEach(k => P.setProperty(k, seq0[k]));                         // 單號計數還原，不吃掉正式單號
    Object.keys(P.getProperties()).forEach(k => { if (/^seq:/.test(k) && !(k in seq0)) P.deleteProperty(k); });
    QUIET = false;
  }
  ok('測試資料已刪除', made.every(id => !findRow(sheet(), id)));
  console.log(fails.length ? '失敗：' + fails.join('、') : '全部通過');
  if (fails.length) throw new Error('自測失敗：' + fails.join('、'));
}
