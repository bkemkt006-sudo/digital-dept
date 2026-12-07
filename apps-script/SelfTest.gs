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
    const self = { name: '自測', role: 'reviewer' }, meetAt = at => update(executor, { id: a.id, op: 'meet', payload: { at: at } });
    let d0 = addDays(nowLocal().slice(0, 10), 1); while (!workday(d0)) d0 = addDays(d0, 1);
    const d1 = addDays(d0, 6);
    const planned = update(executor, { id: a.id, op: 'plan', payload: { owner: executor.name, start: d0, end: d1 } }).item;
    ok('排程', planned.status === '排程中');
    expectErr('申請人不能自己約面談', () => update(self, { id: a.id, op: 'meet', payload: { at: d0 + 'T14:00' } }));
    expectErr('不是固定時段不能約', () => meetAt(d0 + 'T13:00'));
    expectErr('還沒約面談，申請人不能回覆', () => update(self, { id: a.id, op: 'meetOk', payload: {} }));
    const frees = [];                                    // 正式資料可能已有別張單的面談、標了有事，挑空的時段
    { const map = meetSlotMap(a.id); meetCalDays().forEach(d => MEET_SLOTS.forEach(t => { if (map.state(d + 'T' + t) === 'free') frees.push(d + 'T' + t); })); }
    ok('面談日曆有空的時段', frees.length >= 2);
    ok('數位發展部約面談 → 待申請人確認', meetAt(frees[0]).item.meet.ok === false);
    ok('查進度看得到面談（待確認）', (m => m.at === frees[0] && m.ok === false)(track({ id: a.id, name: '自測' }).item.meet));
    expectErr('別人不能回覆面談時間', () => update({ name: '自測別人', role: 'reviewer' }, { id: a.id, op: 'meetOk', payload: {} }));
    ok('申請人說這個時間不行 → 待重選', (m => m.no === true && m.was === frees[0])(update(self, { id: a.id, op: 'meetNo', payload: {} }).item.meet));
    ok('數位發展部再選一個', meetAt(frees[1]).item.meet.at === frees[1]);
    expectErr('舊卡片（時間對不上）不能確認', () => update(self, { id: a.id, op: 'meetOk', payload: { at: frees[0] } }));
    ok('申請人說可以 → 約好', update(self, { id: a.id, op: 'meetOk', payload: { at: frees[1] } }).item.meet.ok === true);
    ok('面談日曆上這個時段變成不可約', meetCal({}).days.some(x => x.d === frees[1].slice(0, 10) && x.s[MEET_SLOTS.indexOf(frees[1].slice(11))].st === 'x'));
    ok('重新排程不動面談', update(executor, { id: a.id, op: 'plan', payload: { owner: executor.name, start: d0, end: d1 } }).item.meet.at === frees[1]);
    expectErr('申請人不能自己設免面談', () => update(self, { id: a.id, op: 'meetSkip', payload: {} }));
    ok('免面談 → 約好的時間作廢', (m => m.skip === true && m.was === frees[1])(update(executor, { id: a.id, op: 'meetSkip', payload: {} }).item.meet));
    ok('免面談後時段放回面談日曆、查進度看得到免面談', meetCal({}).days.some(x => x.d === frees[1].slice(0, 10) && x.s[MEET_SLOTS.indexOf(frees[1].slice(11))].st === 'free') && track({ id: a.id, name: '自測' }).item.meet.skip === true);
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

/**
 * 手機 LINE 實測「退回 → 修改後重送」用，不需要主管帳號。
 * 在編輯器選 testReturn 按「執行」：建一張申請人是數位發展部（你）的測試單並退回，退回卡只推到你的 LINE。
 * 這張單的審核關卡和部門主管都只放你自己，所以建立、退回、重送、之後你自己再核准或退回，都不會通知主管，也不寄信。
 * 測完執行 testReturnClean 刪掉（單號不回收，舊卡片才不會按到新單）。
 */
const TEST_RETURN_KEY = 'test:return', TEST_RETURN_TITLE = '【測試】修改後重送，可刪';
function testReturn() {
  const ex = USERS.find(u => u.role === 'executor'), ap = USERS.find(u => u.role === 'approver');
  if (!bindRows().some(b => b.name === ex.name)) throw new Error('先用手機 LINE 圖文選單「綁定通知」綁定「' + ex.name + '」，再執行一次');
  if (!lineToken()) throw new Error('指令碼屬性沒有 LINE_TOKEN，推不出退回卡');
  testReturnClean();
  const F = (id, label, value, long) => ({ id: id, label: label, value: value, long: !!long });
  let id;
  QUIET = true;                                          // 建立時不通知、不寄信
  try {
    id = submitAs(ex.name, { prefix: 'DD', data: {       // 申請人是數位發展部（送單要驗本人）：這裡直接當作本人
      summary: { dept: '數位發展部', name: ex.name, manager: ex.name, type: '其他', pri: '一般', title: TEST_RETURN_TITLE, due: '' },
      fields: [F('dept', '申請部門', '數位發展部'), F('name', '申請人', ex.name), F('manager', '部門主管', ex.name), F('type', '需求類型', '其他'), F('title', '需求標題', TEST_RETURN_TITLE),
        F('now', '現況與問題', '這是測試單：打開修改頁時，這段文字要已經帶好。', true), F('want', '期望結果', '改幾個字再按「修改後重送」。', true), F('pri', '優先等級', '一般'), F('ok', '確認', '已確認')] } }).id;
    const sh = sheet(), r = findRow(sh, id), rec = JSON.parse(sh.getRange(r, COLS.length).getValue());
    rec.chain = [ex.name]; rec.stage = 0; rec.test = true;   // 關卡只有你自己：重送後不會推給主管；test＝testReturnClean 只刪有這個記號的
    sh.getRange(r, 1, 1, COLS.length).setValues([row(rec)]);
  } finally { QUIET = false; }
  PropertiesService.getScriptProperties().setProperty(TEST_RETURN_KEY, id);
  update(ap, { id: id, op: 'reject', payload: { note: '測試退回：請補資料' } });   // 推退回卡（有「修改後重送」）給你
  console.log('已建立並退回 ' + id + '。到手機 LINE 看退回通知，按「修改後重送」。測完執行 testReturnClean。');
}
function testReturnClean() {
  const P = PropertiesService.getScriptProperties(), id = P.getProperty(TEST_RETURN_KEY);
  if (!id) return;
  const sh = sheet(), r = findRow(sh, id);
  let mine = false; try { mine = !!r && JSON.parse(sh.getRange(r, COLS.length).getValue()).test === true; } catch (e) { }
  if (mine) {                                            // 只刪 testReturn 建的那一張（重送時改了標題也認得）
    try { const it = filesRoot().getFoldersByName(id); while (it.hasNext()) it.next().setTrashed(true); } catch (e) { }
    sh.deleteRow(r);
    console.log('已刪除測試單 ' + id);
  }
  P.deleteProperty(TEST_RETURN_KEY);
}
