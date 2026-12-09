// 後端全流程測試：node tests/e2e.js（用 gas.js 模擬 Apps Script，不碰正式試算表、不發 LINE）
const { createEnv } = require('./gas.js');
const repo = process.argv[2] || require('path').join(__dirname, '..');
let pass = 0; const fails = [], notes = [];
const ok = (name, cond, extra) => { if (cond) pass++; else fails.push(name + (extra ? ' → ' + extra : '')); console.log((cond ? '  ✓ ' : '  ✗ ') + name + (!cond && extra ? ' → ' + extra : '')); };
const sec = t => console.log('\n■ ' + t);

/* Flex 結構檢查（LINE 會拒收的常見原因） */
function lint(msg, where) {
  const bad = [];
  const walk = (o, p) => {
    if (o === undefined) return bad.push(p + ' undefined');
    if (o === null || typeof o !== 'object') return;
    if (Array.isArray(o)) return o.forEach((x, i) => walk(x, p + '[' + i + ']'));
    if (o.type === 'text' && !o.contents && (typeof o.text !== 'string' || !o.text.length)) bad.push(p + ' 空的 text');
    if (o.type === 'postback') { if (!o.data || o.data.length > 300) bad.push(p + ' postback data'); if (o.displayText && o.displayText.length > 300) bad.push(p + ' displayText 太長'); }
    if ((o.type === 'postback' || o.type === 'message' || o.type === 'uri' || o.type === 'datetimepicker') && 'label' in o && (!o.label || o.label.length > 40)) bad.push(p + ' label「' + o.label + '」');
    if (o.type === 'uri' && (!/^https:\/\//.test(o.uri || '') || o.uri.length > 1000)) bad.push(p + ' uri');
    if (o.type === 'datetimepicker' && o.initial < o.min) bad.push(p + ' initial<min');
    if (o.type === 'carousel') { if (o.contents.length > 12 || !o.contents.length) bad.push(p + ' carousel 張數 ' + o.contents.length); if (new Set(o.contents.map(b => b.size)).size > 1) bad.push(p + ' carousel 大小不一'); }
    if (o.type === 'bubble' && o.footer && !(o.footer.contents || []).length) bad.push(p + ' footer 沒有內容');
    if (o.type === 'box' && o.layout !== undefined && !Array.isArray(o.contents)) bad.push(p + ' box 沒有 contents');
    Object.keys(o).forEach(k => walk(o[k], p + '.' + k));
  };
  walk(msg, where);
  if (msg.type === 'flex' && (!msg.altText || msg.altText.length > 400)) bad.push(where + ' altText');
  if (msg.quickReply) { if (msg.quickReply.items.length > 13) bad.push(where + ' quickReply>13'); msg.quickReply.items.forEach(i => { if ((i.action.label || '').length > 20) bad.push(where + ' quickReply label 太長'); }); }
  const size = Buffer.byteLength(JSON.stringify(msg));
  if (size > 30000) bad.push(where + ' 訊息大小 ' + size + ' bytes');
  return bad;
}
function lintAll(e, tag) {
  const bad = [];
  e.state.replies.forEach((r, i) => { if (r.messages.length > 5) bad.push('reply>5'); r.messages.forEach((m, j) => bad.push(...lint(m, tag + ' reply' + i + '.' + j))); });
  e.state.pushes.forEach((r, i) => r.messages.forEach((m, j) => bad.push(...lint(m, tag + ' push' + i + '.' + j))));
  return bad;
}
const form = t => ({ fields: [{ id: 'now', label: '現況與問題', value: '現在用紙本，常漏單', long: true }, { id: 'want', label: '期望結果', value: '改成線上', long: true }], summary: t });
const pushTo = (e, uid) => e.state.pushes.filter(p => p.to === uid);
const lastReply = e => e.state.replies[e.state.replies.length - 1];
const alt = m => m.altText || m.text || '';
const slotOf = (cal, at) => (cal.days.find(x => x.d === at.slice(0, 10)) || { s: [] }).s[cal.slots.indexOf(at.slice(11))] || {};   // 面談日曆上某個時段
// 綁定：主管要綁定碼（數位發展部在後台產生），同仁直接綁
const bindLine = (e, u, name) => { let code = ''; try { code = e.run('guarded(' + JSON.stringify(name) + ') ? bindCodeFor(' + JSON.stringify(name) + ') : ""'); } catch (x) { } return e.post({ action: 'bindLine', idToken: u.tok, name: name, code: code }); };
const freeOf = cal => { const out = []; cal.days.forEach(x => x.s.forEach((v, k) => { if (v.st === 'free') out.push(x.d + 'T' + cal.slots[k]); })); return out; };

/* 1. 內建 selfTest */
sec('1. 內建 selfTest（repo 自帶的後端自測）');
{
  const e = createEnv(repo);
  let err = '';
  try { e.run('selfTest()'); } catch (x) { err = x.message; }
  const lines = e.state.logs.filter(l => /^[✓✗]/.test(l));
  ok('selfTest 全部通過（' + lines.filter(l => /^✓/.test(l)).length + '/' + lines.length + ' 項）', !err && lines.every(l => /^✓/.test(l)), err || lines.filter(l => /^✗/.test(l)).join('；'));
  ok('selfTest 沒有留下測試資料', (e.state.sheets['需求'].rows.length === 1));
  ok('selfTest 期間沒有推播、寄信', !e.state.pushes.length && !e.state.mails.length);
}

/* 2. LINE 全流程：影音設計部 邱昱華 → 高苗琳 → 黃淑芬 → 謝道昇排程 → 面談 → 結案 */
sec('2. LINE 全流程（三關審核 → 排程 → 面談 → 結案）');
const e = createEnv(repo);
const A = e.user('邱昱華', '邱昱華'), B = e.user('高苗琳', '苗琳 Miao'), C = e.user('黃淑芬', '淑芬'), D = e.user('謝道昇', '道昇'), Z = e.user('路人', 'nobody');
{
  const w = e.post({ action: 'whoami', idToken: A.tok });
  ok('綁定頁 whoami：從 LINE 名字猜到本人', w.ok && w.guess === '邱昱華', JSON.stringify(w));
  ok('綁定 邱昱華（同仁，無權限）', bindLine(e, A, '邱昱華').role === '');
  const wb = e.post({ action: 'whoami', idToken: B.tok });
  ok('whoami：「苗琳 Miao」猜到 高苗琳', wb.guess === '高苗琳', JSON.stringify(wb));
  ok('綁定 高苗琳＝審核權限（reviewer）', bindLine(e, B, '高苗琳').role === 'reviewer');
  ok('綁定 黃淑芬＝approver', bindLine(e, C, '黃淑芬').role === 'approver');
  ok('綁定 謝道昇＝executor', bindLine(e, D, '謝道昇').role === 'executor');
  ok('不在名單的名字不能綁', bindLine(e, Z, '不存在的人').ok === false);
  ok('沒有 LINE 身分不能綁', e.post({ action: 'bindLine', idToken: 'fake', name: '邱昱華' }).ok === false);
  ok('已綁定再 whoami 直接回名字', e.post({ action: 'whoami', idToken: A.tok }).name === '邱昱華');

  const s = e.post({ action: 'submit', prefix: 'DD', idToken: A.tok, data: form({ dept: '影音設計部', name: '邱昱華', manager: '高苗琳', type: '系統規劃與建置', pri: '一般', title: '請購單改線上', due: '2026-12-31' }) });
  const id = s.id;
  ok('送出成功、有單號 ' + id, s.ok && /^DD\d{4}-\d{3}$/.test(id));
  ok('關卡＝高苗琳 → 黃淑芬', JSON.stringify(e.rec(id).chain) === '["高苗琳","黃淑芬"]', JSON.stringify(e.rec(id).chain));
  ok('送出只推給第一關（高苗琳）', e.state.pushes.length === 1 && e.state.pushes[0].to === B.uid);
  const c1 = e.state.pushes[0].messages[0];
  ok('第一關審核卡有 核准／退回／看詳細・審核', /核准/.test(JSON.stringify(c1)) && /退回/.test(JSON.stringify(c1)) && /看詳細・審核/.test(JSON.stringify(c1)));
  ok('審核卡看得到現況與問題', /常漏單/.test(JSON.stringify(c1)));

  e.pb(A.uid, 'a=approve&id=' + id);
  ok('申請人自己不能核准', e.rec(id).stage === 0 && /等 高苗琳 審核|等.*審核/.test(JSON.stringify(lastReply(e))), alt(lastReply(e).messages[0]));
  e.pb(D.uid, 'a=approve&id=' + id);
  ok('數位發展部不能核准', e.rec(id).stage === 0);
  e.pb(C.uid.replace(/.$/, '0'), 'a=approve&id=' + id);
  ok('沒綁定的 LINE 按核准無效', e.rec(id).stage === 0);
  e.pb(B.uid, 'a=approve&id=' + id, null, true);
  ok('偽造的 webhook（回覆權杖無效）核准不會寫入', e.rec(id).stage === 0 && e.rec(id).status === '待主管審核');

  let n0 = e.state.pushes.length;
  e.pb(B.uid, 'a=approve&id=' + id);
  ok('高苗琳核准 → 進第二關', e.rec(id).stage === 1 && e.rec(id).status === '待主管審核');
  ok('只推給黃淑芬（不吵申請人）', e.state.pushes.length === n0 + 1 && e.state.pushes[n0].to === C.uid);
  ok('黃淑芬的審核卡並排排程表（carousel 2 張）', e.state.pushes[n0].messages[0].contents.type === 'carousel' && e.state.pushes[n0].messages[0].contents.contents.length === 2);
  e.pb(B.uid, 'a=approve&id=' + id);
  ok('高苗琳重按舊卡片不會多核准一關', e.rec(id).stage === 1);

  // 看詳細頁（track，LINE 身分）
  const tC = e.post({ action: 'track', id: id, idToken: C.tok });
  ok('看詳細頁：輪到黃淑芬 canReview、有完整內容與排程表', tC.ok && tC.item.canReview === true && tC.item.fields.length === 2 && !!tC.item.schedule, JSON.stringify(tC).slice(0, 200));
  const tA = e.post({ action: 'track', id: id, idToken: A.tok });
  ok('看詳細頁：申請人看得到但不能審', tA.ok && tA.item.canReview === false);
  ok('看詳細頁：無關的人看不到', e.post({ action: 'track', id: id, idToken: Z.tok }).ok === false);
  ok('姓名查進度：只給公開欄位（沒有 fields）', (() => { const r = e.post({ action: 'track', id: id, name: '邱昱華' }); return r.ok && !r.item.fields && !r.item.schedule; })());

  n0 = e.state.pushes.length;
  const la = e.post({ action: 'lineAct', idToken: C.tok, id: id, op: 'approve', note: 'OK' });
  ok('黃淑芬在看詳細頁核准 → 已核准', la.ok && e.rec(id).status === '已核准', JSON.stringify(la).slice(0, 200));
  const got = e.state.pushes.slice(n0).map(p => p.to);
  ok('全部核准：推給申請人、部門主管（高苗琳）、數位發展部', got.length === 3 && got.includes(A.uid) && got.includes(B.uid) && got.includes(D.uid), got.length + ' 則');
  ok('數位發展部的卡有「排程」鈕', /"label":"排程"/.test(JSON.stringify(pushTo(e, D.uid).pop())));

  // 排程
  e.pb(C.uid, 'a=plan&id=' + id);
  ok('主管不能排程', !e.rec(id).plan);
  e.pb(D.uid, 'a=plan&id=' + id);
  ok('排程 1/2 卡', /排程設定・1\/2/.test(JSON.stringify(lastReply(e))));
  const sch = e.post({ action: 'schedule' });
  const d0 = sch.earliest, d1 = e.run('addDays("' + d0 + '", 6)');
  e.pb(D.uid, 'a=pstart&id=' + id, { date: d0 });
  e.pb(D.uid, 'a=pend&id=' + id, { date: e.run('addDays("' + d0 + '", -1)') });
  ok('結束日早於開始日被擋', !e.rec(id).plan);
  e.pb(D.uid, 'a=plan&id=' + id); e.pb(D.uid, 'a=pstart&id=' + id, { date: d0 });
  n0 = e.state.pushes.length;
  e.pb(D.uid, 'a=pend&id=' + id, { date: d1 });
  ok('排程完成 → 排程中 ' + d0 + '～' + d1, e.rec(id).status === '排程中' && e.rec(id).plan.start === d0 && e.rec(id).plan.end === d1);
  ok('排程完接著回「選面談日期」卡給數位發展部，還不推申請人', e.state.pushes.length === n0 && lastReply(e).messages.length === 2 && /選面談・1\/2/.test(JSON.stringify(lastReply(e).messages[1])), e.state.pushes.length - n0 + ' 則推播');
  const sch2 = e.post({ action: 'schedule' });
  ok('排程空檔：最快可開始往後推到排程結束後', sch2.earliest > d1 && sch2.busy.length > 0, sch2.earliest);

  // 面談：數位發展部選 → 申請人確認；不行就回到數位發展部再選
  const cal = e.post({ action: 'meetCal' }), frees = freeOf(cal);
  ok('面談日曆：四週平日、每天六個時段、一般人不能編輯', cal.ok && cal.edit === false && cal.days.length === 20 && cal.days.every(x => x.s.length === 6 && e.run('workday("' + x.d + '")')));
  const at1 = frees.filter(a => a.slice(0, 10) > d1 && a.slice(11) === '14:00')[0], dOut = at1.slice(0, 10);   // 故意挑排程期間外的日子
  e.pb(A.uid, 'a=xday&id=' + id + '&d=' + dOut);
  ok('申請人不能自己選面談時間', /由數位發展部選/.test(JSON.stringify(lastReply(e))));
  e.pb(D.uid, 'a=xday&id=' + id + '&d=' + dOut);
  ok('選面談 2/2 時段卡', /選面談・2\/2/.test(JSON.stringify(lastReply(e))));
  e.pb(D.uid, 'a=xtime&id=' + id + '&at=' + dOut + 'T13:00');
  ok('不是固定時段被擋', !e.rec(id).meet);
  n0 = e.state.pushes.length;
  e.pb(D.uid, 'a=xtime&id=' + id + '&at=' + at1);
  ok('數位發展部選好（排程期間外的平日也可以）→ 待申請人確認', (e.rec(id).meet || {}).at === at1 && e.rec(id).meet.ok === false, JSON.stringify(e.rec(id).meet));
  { const p = e.state.pushes.slice(n0), j = JSON.stringify(p[0] || '');
    ok('只推一張「面談・請確認」給申請人：有排程期間、可以／這個時間不行', p.length === 1 && p[0].to === A.uid && /面談・請確認/.test(j) && /"label":"可以"/.test(j) && /"label":"這個時間不行"/.test(j) && /已排程/.test(j)); }
  { const tk = e.post({ action: 'track', id: id, idToken: A.tok }).item;
    ok('看詳細頁：申請人看到待確認、可以回覆', tk.meet.at === at1 && tk.meet.ok === false && tk.meetAct === 'ask');
    ok('看詳細頁：別人不能回覆面談', !e.post({ action: 'track', id: id, idToken: B.tok }).item.meetAct && !e.post({ action: 'track', id: id, idToken: D.tok }).item.meetAct); }
  e.pb(B.uid, 'a=cok&id=' + id + '&at=' + at1);
  ok('別人不能代申請人回覆', e.rec(id).meet.ok === false);
  e.pb(A.uid, 'a=cok&id=' + id + '&at=' + dOut + 'T15:00');
  ok('舊卡片（時間對不上）不會確認', e.rec(id).meet.ok === false && /已經改成/.test(JSON.stringify(lastReply(e))));
  e.pb(A.uid, 'a=mno&id=' + id);
  ok('更舊的卡片（申請人自己選面談）只回說明、不動單子', e.rec(id).meet.at === at1 && /數位發展部先選時間/.test(JSON.stringify(lastReply(e))));
  n0 = e.state.pushes.length;
  e.pb(A.uid, 'a=cno&id=' + id + '&at=' + at1);
  { const p = e.state.pushes.slice(n0), j = JSON.stringify(p[0] || '');
    ok('申請人按「這個時間不行」→ 回到數位發展部：紅色卡有「再選面談時間」', e.rec(id).meet.no === true && e.rec(id).meet.was === at1 && p.length === 1 && p[0].to === D.uid && /面談時間不行/.test(j) && /再選面談時間/.test(j)); }
  e.text(D.uid, '待辦');
  ok('數位發展部待辦卡：面談「時間不行，待重選」、有「選面談時間」鈕', /時間不行，待重選/.test(JSON.stringify(lastReply(e))) && /"label":"選面談時間"/.test(JSON.stringify(lastReply(e))));
  e.pb(D.uid, 'a=xpick&id=' + id);
  ok('再選：日期卡寫上次哪個時間申請人不行', /申請人不行/.test(JSON.stringify(lastReply(e))));
  const at2 = frees.filter(a => a.slice(0, 10) === dOut && a.slice(11) === '10:00')[0];
  n0 = e.state.pushes.length;
  e.pb(D.uid, 'a=xtime&id=' + id + '&at=' + at2);
  ok('再選一個時間 → 又推給申請人確認', e.rec(id).meet.at === at2 && e.rec(id).meet.ok === false && e.state.pushes.length === n0 + 1 && e.state.pushes[n0].to === A.uid);
  e.text(A.uid, '查進度');
  ok('申請人查進度卡：面談待確認、有 可以／這個時間不行', /（待確認）/.test(JSON.stringify(lastReply(e))) && /a=cok&id=/.test(JSON.stringify(lastReply(e))));
  n0 = e.state.pushes.length;
  e.pb(A.uid, 'a=cok&id=' + id + '&at=' + at2);
  ok('申請人按「可以」→ 約好、推「面談約好了」給數位發展部', e.rec(id).meet.ok === true && e.state.pushes.length === n0 + 1 && e.state.pushes[n0].to === D.uid && /面談約好了/.test(JSON.stringify(e.state.pushes[n0])));
  e.pb(A.uid, 'a=cok&id=' + id + '&at=' + at2);
  ok('重按「可以」不會再推一次', e.state.pushes.length === n0 + 1 && /已經確認過/.test(JSON.stringify(lastReply(e))));
  { const pub = slotOf(e.post({ action: 'meetCal', idToken: A.tok }), at2), mine = slotOf(e.post({ action: 'meetCal', idToken: D.tok }), at2);
    ok('面談日曆：這個時段大家只看到不可約；數位發展部看到哪張單、誰、已確認', pub.st === 'x' && !pub.id && mine.st === 'meet' && mine.id === id && mine.ok === true && !!mine.who, JSON.stringify([pub, mine])); }
  ok('確認過了、時間還沒到：申請人還能說要改', e.post({ action: 'track', id: id, idToken: A.tok }).item.meetAct === 'change');

  // 進度
  e.pb(D.uid, 'a=status&s=待驗收&id=' + id);
  ok('跳關（排程中直接待驗收）被擋成舊卡片', e.rec(id).status === '排程中');
  n0 = e.state.pushes.length;
  ['進行中', '待驗收', '已結案'].forEach(s2 => e.pb(D.uid, 'a=status&s=' + s2 + '&id=' + id));
  ok('進行中 → 待驗收 → 已結案', e.rec(id).status === '已結案');
  const st = e.state.pushes.slice(n0).map(p => p.to);
  ok('進度推播：申請人 3 則＋結案通知部門主管 1 則', st.filter(u => u === A.uid).length === 3 && st.filter(u => u === B.uid).length === 1 && st.length === 4, st.length + ' 則');
  e.pb(D.uid, 'a=plan&id=' + id);
  ok('已結案不能再排程（舊卡片）', /已經是「已結案」/.test(JSON.stringify(lastReply(e))));
  e.pb(D.uid, 'a=status&s=進行中&id=' + id);
  ok('已結案不能被舊卡片改回進行中', e.rec(id).status === '已結案');
  const total = e.state.pushes.length;
  notes.push('一張三關的單從送出到結案，含一次「面談時間不行→重選」，實際推播 ' + total + ' 則（面談一次就可以的話少 2 則）');
  ok('整張單推播數 = 13（面談一次就可以＝11，跟改之前一樣）', total === 13, total + ' 則');
  ok('紀錄完整（送出、核准×2、排程、約面談、不行、再約、可以、狀態×3）', e.rec(id).log.length === 11, e.rec(id).log.map(l => l.action).join(' / '));
}

/* 3. 退回 → 修改後重送 */
sec('3. 退回 → 修改後重送');
{
  const p0 = e.state.pushes.length;
  const s = e.post({ action: 'submit', prefix: 'DD', idToken: A.tok, data: form({ dept: '影音設計部', name: '邱昱華', manager: '高苗琳', type: '其他', pri: '高', title: '第二張', due: '' }) });
  const id = s.id;
  ok('第二張單號遞增', /-002$/.test(id), id);
  e.pb(B.uid, 'a=approve&id=' + id);
  e.pb(C.uid, 'a=reject&id=' + id);
  ok('黃淑芬按退回 → 回退回原因卡', /選擇退回原因/.test(JSON.stringify(lastReply(e))));
  e.text(C.uid, '查進度');
  ok('等退回原因時按查進度不會被當原因', e.rec(id).status === '待主管審核');
  e.pb(C.uid, 'a=reject&id=' + id);
  let n0 = e.state.pushes.length;
  e.text(C.uid, '資料不足');
  ok('選原因後退回、記退在第 2 關', e.rec(id).status === '退回' && e.rec(id).rejectAt === 1 && e.rec(id).review.note === '資料不足');
  const toA = e.state.pushes.slice(n0).filter(p => p.to === A.uid);
  ok('退回推給申請人，卡片有「修改後重送」', toA.length === 1 && /修改後重送/.test(JSON.stringify(toA[0])) && /\?edit=/.test(JSON.stringify(toA[0])));
  ok('退回也通知部門主管（高苗琳）', e.state.pushes.slice(n0).some(p => p.to === B.uid));
  ok('別人取不到草稿', e.post({ action: 'draft', idToken: B.tok, id: id }).ok === false);
  ok('沒有 LINE 身分取不到草稿', e.post({ action: 'draft', id: id }).ok === false);
  const dr = e.post({ action: 'draft', idToken: A.tok, id: id });
  ok('申請人取回原內容', dr.ok && dr.item.summary.title === '第二張' && dr.item.review.note === '資料不足');
  n0 = e.state.pushes.length;
  const rs = e.post({ action: 'submit', editId: id, idToken: A.tok, data: form({ dept: '數位發展部', name: '謝道昇', manager: 'X', type: '其他', pri: '高', title: '第二張（補資料）' }) });
  const r = e.rec(id);
  ok('重送：同單號、回到第 2 關、部門／申請人不能被改', rs.ok && rs.id === id && r.stage === 1 && r.status === '待主管審核' && r.summary.name === '邱昱華' && r.summary.dept === '影音設計部' && r.summary.title === '第二張（補資料）', JSON.stringify(rs));
  ok('重送只推給退回的那一關（黃淑芬），卡片寫上次退回原因', e.state.pushes.length === n0 + 1 && e.state.pushes[n0].to === C.uid && /上次退回/.test(JSON.stringify(e.state.pushes[n0])));
  ok('重送後不能再重送', e.post({ action: 'submit', editId: id, idToken: A.tok, data: form({ title: 'x' }) }).ok === false);
  e.pb(C.uid, 'a=approve&id=' + id);
  ok('重送後核准 → 已核准', e.rec(id).status === '已核准');
  // 後台排程、約面談；申請人在看詳細頁回覆；重新排程不動面談
  e.pb(D.uid, 'a=plan&id=' + id);
  const d0 = e.post({ action: 'schedule' }).earliest, d1 = e.run('addDays("' + d0 + '", 4)');
  e.pb(D.uid, 'a=pstart&id=' + id, { date: d0 }); e.pb(D.uid, 'a=pend&id=' + id, { date: d1 });
  const calx = e.post({ action: 'meetCal', pin: 'exec-pin-1' }), fr = freeOf(calx);
  ok('後台 PIN（數位發展部）看面談日曆：可以編輯', calx.ok && calx.edit === true);
  n0 = e.state.pushes.length;
  const mu = e.post({ action: 'update', pin: 'exec-pin-1', id: id, op: 'meet', payload: { at: fr[0] } });
  ok('後台約面談 → 待確認、推請確認卡給申請人', mu.ok && mu.item.meet.ok === false && e.state.pushes.length === n0 + 1 && e.state.pushes[n0].to === A.uid, JSON.stringify(mu).slice(0, 200));
  ok('後台約同一個時間被擋', e.post({ action: 'update', pin: 'exec-pin-1', id: id, op: 'meet', payload: { at: fr[0] } }).ok === false);
  ok('別人不能在看詳細頁代答', e.post({ action: 'lineAct', idToken: B.tok, id: id, op: 'meetOk', at: fr[0] }).ok === false && e.rec(id).meet.ok === false);
  n0 = e.state.pushes.length;
  const no = e.post({ action: 'lineAct', idToken: A.tok, id: id, op: 'meetNo', at: fr[0] });
  ok('申請人在看詳細頁按「這個時間不行」→ 推給數位發展部', no.ok && e.rec(id).meet.no === true && e.state.pushes.length === n0 + 1 && e.state.pushes[n0].to === D.uid, JSON.stringify(no));
  ok('看詳細頁的操作不回傳整張單', !no.item);
  n0 = e.state.pushes.length;
  let up = e.post({ action: 'update', pin: 'exec-pin-1', id: id, op: 'plan', payload: { owner: '謝道昇', start: d0, end: e.run('addDays("' + d1 + '", 7)') } });
  ok('重新排程：還沒有面談時間就不推申請人、面談狀態不動', up.ok && e.rec(id).meet.no === true && e.state.pushes.length === n0, e.state.pushes.length - n0 + ' 則');
  e.post({ action: 'update', pin: 'exec-pin-1', id: id, op: 'meet', payload: { at: fr[1] } });
  const yes = e.post({ action: 'lineAct', idToken: A.tok, id: id, op: 'meetOk', at: fr[1] });
  ok('再約一個 → 申請人在看詳細頁按「可以」', yes.ok && e.rec(id).meet.ok === true && e.rec(id).meet.at === fr[1], JSON.stringify(yes));
  n0 = e.state.pushes.length;
  up = e.post({ action: 'update', pin: 'exec-pin-1', id: id, op: 'plan', payload: { owner: '謝道昇', start: d0, end: e.run('addDays("' + d1 + '", 9)') } });
  ok('約好後重新排程：面談不變，推一則排程通知給申請人', up.ok && e.rec(id).meet.at === fr[1] && e.rec(id).meet.ok === true && e.state.pushes.length === n0 + 1 && e.state.pushes[n0].to === A.uid && /面談/.test(alt(e.state.pushes[n0].messages[0])));
  notes.push('退回重送這張單到目前推播 ' + (e.state.pushes.length - p0) + ' 則');
}

/* 4. 特殊身分的關卡 */
sec('4. 關卡計算（各種身分）');
{
  const chain = (dept, name) => JSON.stringify(e.run('chainFor(' + JSON.stringify({ dept, name }) + ')'));
  ok('財務部 葉雅菁 → 劉怡伶 → 黃淑芬', chain('財務部', '葉雅菁') === '["劉怡伶","黃淑芬"]', chain('財務部', '葉雅菁'));
  ok('財務部主管 劉怡伶 自己提 → 黃淑芬', chain('財務部', '劉怡伶') === '["黃淑芬"]');
  ok('品牌行銷部 葉士豪 → 黃沛瑜 → 黃淑芬', chain('品牌行銷部', '葉士豪') === '["黃沛瑜","黃淑芬"]', chain('品牌行銷部', '葉士豪'));
  ok('品牌行銷部 林建宏 → 林軒竹 → 黃淑芬', chain('品牌行銷部', '林建宏') === '["林軒竹","黃淑芬"]');
  ok('品牌行銷部 黃沛瑜（副理本人）→ 黃淑芬', chain('品牌行銷部', '黃沛瑜') === '["黃淑芬"]');
  ok('影音設計部 高苗琳 → 黃淑芬', chain('影音設計部', '高苗琳') === '["黃淑芬"]');
  ok('數位發展部 謝道昇 → 黃淑芬', chain('數位發展部', '謝道昇') === '["黃淑芬"]');
  ok('黃淑芬 自己提 → 不用審', chain('營業管理部', '黃淑芬') === '[]');
  ok('廠務管理部 邱曉菁 → 曾品荃 → 黃淑芬', chain('廠務管理部', '邱曉菁') === '["曾品荃","黃淑芬"]');
  ok('名單沒有的人（其他自行輸入）→ 部門主管 → 黃淑芬', chain('倉儲物流部', '新來的') === '["吳慶財","黃淑芬"]');
  const n0 = e.state.pushes.length;
  const s = e.post({ action: 'submit', prefix: 'DD', idToken: C.tok, data: form({ dept: '營業管理部', name: '黃淑芬', manager: '黃淑芬', type: '其他', pri: '一般', title: '主管自己提' }) });
  ok('黃淑芬自己提：直接已核准、推給數位發展部排程', e.rec(s.id).status === '已核准' && e.state.pushes.length === n0 + 1 && e.state.pushes[n0].to === D.uid);
  // 組織圖每個人都算得出關卡、最後一關都是黃淑芬
  const org = e.run('orgData()'); let bad = [];
  org.forEach(d => d.members.forEach(m => { const c = e.run('chainFor(' + JSON.stringify({ dept: d.name, name: m }) + ')'); if (m !== '黃淑芬' && (c[c.length - 1] !== '黃淑芬' || c.indexOf(m) >= 0)) bad.push(d.name + ' ' + m); }));
  ok('組織圖 ' + org.length + ' 部門所有人的關卡最後都是黃淑芬、不含本人', !bad.length, bad.join('、'));
  const all = e.run('orgNames()');
  const seats = org.reduce((n, d) => n + d.members.length, 0);   // 黃淑芬掛 6 個部門、曾品荃 2 個：60 個位置＝54 個人
  ok('組織圖 60 個位置、54 個人', seats === 60 && all.length === 54, seats + ' 個位置／' + all.length + ' 人');
}

/* 5. 聊天室指令與卡片格式 */
sec('5. 聊天室指令、卡片格式');
{
  const before = e.state.replies.length;
  ['查進度', '待辦', '說明', '排程空檔', '選單', '隨便打', '綁定', '進度', '待辦審核', '使用說明'].forEach(t => [A, B, C, D, Z].forEach(u => e.text(u.uid, t)));
  ok('每個指令每種身分都有回覆（50 則）', e.state.replies.length === before + 50, String(e.state.replies.length - before));
  e.hook(Z.uid, { type: 'follow' });
  ok('加好友回選單卡', /選單/.test(alt(lastReply(e).messages[0])));
  e.text(Z.uid, '待辦');
  ok('沒綁定按待辦 → 還沒綁定卡', /還沒綁定/.test(alt(lastReply(e).messages[0])));
  e.text(D.uid, '排程空檔');
  { const m = lastReply(e).messages[0], j = JSON.stringify(m);
    ok('排程空檔：排程日曆、面談日曆兩張分開；數位發展部的面談日曆有「編輯」', m.contents.type === 'carousel' && m.contents.contents.length === 2 && /排程空檔/.test(j) && /面談日曆/.test(j) && /編輯（標有事）/.test(j) && /meet\.html\?edit=1/.test(j));
    ok('排程空檔：數位發展部的排程日曆有「編輯（標可不可以接）」', /編輯（標可不可以接）/.test(JSON.stringify(m.contents.contents[0])) && /schedule\.html\?edit=1/.test(j)); }
  e.text(A.uid, '排程空檔');
  ok('排程空檔：同仁的兩張日曆都沒有「編輯」，排程日曆是「填需求單」', !/編輯/.test(JSON.stringify(lastReply(e))) && /看每個時段/.test(JSON.stringify(lastReply(e))) && /填需求單/.test(JSON.stringify(lastReply(e).messages[0].contents.contents[0])));
  e.text(D.uid, '待辦');
  ok('數位發展部待辦：列出待排程／進行中', /待排程、進行中/.test(JSON.stringify(lastReply(e).messages.map(alt))));
  const idx = e.state.sheets['需求'].rows[1][0];
  e.text(Z.uid, idx);
  ok('無關的人打單號查不到', /查不到/.test(alt(lastReply(e).messages[0])));
  e.hook('Ugroup', { type: 'message', message: { type: 'text', text: '查進度' }, source: { type: 'group', groupId: 'G1', userId: A.uid } });
  // 長標題、空欄位的單
  const long = e.post({ action: 'submit', prefix: 'DD', idToken: A.tok, data: { summary: { dept: '影音設計部', name: '邱昱華', manager: '高苗琳', type: '其他', pri: '一般', title: '很長的標題'.repeat(60), due: '' }, fields: [{ id: 'now', label: '現況與問題', value: '長文'.repeat(2000), long: true }, { id: 'want', label: '期望結果', value: '' }] } });
  ok('長標題（300 字）、長內容（4000 字）送出成功', long.ok);
  [A, B, C, D].forEach(u => { e.text(u.uid, '查進度'); e.text(u.uid, '待辦'); });
  const bad = lintAll(e, 'main');
  ok('所有回覆、推播（' + e.state.replies.length + ' 則回覆／' + e.state.pushes.length + ' 則推播）的卡片結構正確', !bad.length, bad.slice(0, 8).join('；'));
  const real = e.state.errors.filter(x => !/Invalid reply token|LIFF 驗證 400/.test(x));   // 這兩種是上面故意用假權杖測出來的
  ok('執行期間沒有 LINE 錯誤紀錄', !real.length, real.slice(0, 3).join('；'));
}

/* 6. 網頁後台（PIN） */
sec('6. 網頁後台（PIN 登入、清單、更新）');
{
  ok('錯的 PIN 被擋', e.post({ action: 'login', pin: 'x' }).ok === false);
  ok('主管 PIN 登入', e.post({ action: 'login', pin: 'boss-pin-1' }).role === 'approver');
  const l = e.post({ action: 'list', pin: 'exec-pin-1' }), id0 = l.items.filter(x => x.status === '排程中')[0].id;
  ok('清單有全部的單、不含上傳金鑰', l.ok && l.items.length === e.state.sheets['需求'].rows.length - 1 && l.items.every(x => !x.upload));
  const s = e.post({ action: 'submit', prefix: 'DD', data: form({ dept: '財務部', name: '葉雅菁', manager: '劉怡伶', type: '其他', pri: '一般', title: '後台代審' }) });
  const ap = e.post({ action: 'update', pin: 'boss-pin-1', id: s.id, op: 'approve', payload: { note: '', pri: '高' } });
  ok('黃淑芬代審一次核准到底、可改優先等級', ap.ok && ap.item.status === '已核准' && ap.item.summary.pri === '高' && /代 劉怡伶/.test(ap.item.log[1].action), JSON.stringify(ap).slice(0, 200));
  ok('數位發展部 PIN 不能核准', e.post({ action: 'update', pin: 'exec-pin-1', id: s.id, op: 'approve', payload: {} }).ok === false);
  { const upd = at => e.post({ action: 'update', pin: 'exec-pin-1', id: s.id, op: 'meet', payload: { at: at } });
    const mine = e.post({ action: 'meetCal', pin: 'exec-pin-1' }), boss = e.post({ action: 'meetCal', pin: 'boss-pin-1' }), fr = freeOf(mine);
    let taken = ''; mine.days.forEach(x => x.s.forEach((v, k) => { if (v.st === 'meet' && !v.past) taken = x.d + 'T' + mine.slots[k]; }));
    ok('主管 PIN 看面談日曆：不能編輯、看不到是哪張單', boss.edit === false && boss.days.every(x => x.s.every(v => !v.id)) && slotOf(boss, taken).st === 'x', taken);
    ok('後台約面談：不是固定時段被擋', upd(fr[0].slice(0, 10) + 'T13:00').ok === false);
    ok('後台約面談：週末被擋', upd('2027-01-09T14:00').ok === false);
    ok('後台約面談：別張單約走的時段被擋', /別張單/.test(upd(taken).error || ''));
    const b1 = e.post({ action: 'meetBusy', pin: 'exec-pin-1', set: [fr[0], fr[1], 'x', '2027-01-09T14:00'] });
    ok('標有事：自己看到「有事」、大家看到不可約', b1.ok && slotOf(b1, fr[0]).st === 'busy' && slotOf(b1, fr[1]).st === 'busy' && slotOf(e.post({ action: 'meetCal' }), fr[0]).st === 'x', JSON.stringify(b1).slice(0, 120));
    ok('標有事：亂填的、週末的不會存進去', e.run('busyList().length') === 2);
    ok('標了有事的時段不能約面談', /有事/.test(upd(fr[0]).error || ''));
    ok('已經約了面談的時段不能標有事', e.post({ action: 'meetBusy', pin: 'exec-pin-1', set: [taken] }).ok === false);
    ok('主管、同仁、沒身分的人都不能編輯面談日曆', e.post({ action: 'meetBusy', pin: 'boss-pin-1', set: [fr[2]] }).ok === false && e.post({ action: 'meetBusy', idToken: A.tok, set: [fr[2]] }).ok === false && e.post({ action: 'meetBusy', set: [fr[2]] }).ok === false && e.run('busyList().length') === 2);
    const b2 = e.post({ action: 'meetBusy', idToken: D.tok, clear: [fr[0]] });
    ok('從 LINE 打開（數位發展部身分）取消標記', b2.ok && b2.edit === true && slotOf(b2, fr[0]).st === 'free' && slotOf(b2, fr[1]).st === 'busy');
    ok('取消標記後可以約面談', upd(fr[0]).ok === true && e.rec(s.id).meet.at === fr[0]);
    e.text(D.uid, '排程空檔');
    const pick = JSON.stringify(e.run('meetTimeCard(' + JSON.stringify(e.rec(id0)) + ', "' + fr[1].slice(0, 10) + '")'));
    ok('選時段卡：有事、已約的時段變灰', / 有事/.test(pick) && (fr[0].slice(0, 10) !== fr[1].slice(0, 10) || / 已約/.test(pick)));
    ok('取消面談', upd('').ok === true && e.rec(s.id).meet === null);
    ok('沒有面談不能再取消', upd('').ok === false);
    e.post({ action: 'meetBusy', pin: 'exec-pin-1', clear: [fr[1]] }); }
  ok('未知動作', e.post({ action: 'nope', pin: 'exec-pin-1' }).error === '未知的動作');
  ok('壞掉的 JSON', JSON.parse(e.sandbox.doPost({ postData: { contents: '{' } }).text).error === '格式錯誤');
}

/* 7. 附件 */
sec('7. 附件上傳');
{
  const s = e.post({ action: 'submit', prefix: 'DD', data: Object.assign(form({ dept: '財務部', name: '葉雅菁', manager: '劉怡伶', type: '其他', pri: '一般', title: '附件單' }), { upload: 2 }) });
  const b64 = Buffer.from('hello').toString('base64');
  ok('拿到上傳金鑰', !!s.upKey);
  ok('錯金鑰被擋', e.post({ action: 'attach', id: s.id, key: 'x', name: 'a.png', data: b64 }).ok === false);
  ok('不支援的副檔名被擋（.exe）', e.post({ action: 'attach', id: s.id, key: s.upKey, name: 'a.exe', data: b64 }).ok === false);
  ok('空檔被擋', e.post({ action: 'attach', id: s.id, key: s.upKey, name: 'a.png', data: '' }).ok === false);
  let cnt = 0; for (let i = 0; i < 5; i++) cnt = e.post({ action: 'attach', id: s.id, key: s.upKey, name: 'f' + i + '.png', type: 'image/png', data: b64 }).count;
  ok('上傳 5 個', cnt === 5);
  ok('第 6 個被擋', e.post({ action: 'attach', id: s.id, key: s.upKey, name: 'f6.png', data: b64 }).ok === false);
  ok('查進度只給數量', e.post({ action: 'track', id: s.id, name: '葉雅菁' }).item.files === 5);
  ok('紀錄不含檔名', e.rec(s.id).log.every(l => !/f\d\.png/.test(l.action)));
}

/* 8. 已知風險的實測（確認目前行為） */
sec('8. 風險實測（確認目前的實際行為，✓＝行為如描述）');
{
  const f = createEnv(repo);
  f.text('U' + 'a'.repeat(32), '綁定 黃淑芬', true); f.text('U' + 'b'.repeat(32), '綁定 黃淑芬', true);
  const rows = f.state.sheets['LINE綁定'].rows.length - 1;
  const real = f.user('黃淑芬', '淑芬');
  const r = bindLine(f, real, '黃淑芬');
  ok('【已補】偽造的 webhook 綁不了黃淑芬（主管要綁定碼，寫入 ' + rows + ' 列），真的黃淑芬用綁定碼綁得上', rows === 0 && r.ok === true && r.role === 'approver', JSON.stringify(r));
  const g = createEnv(repo);
  for (let i = 0; i < 30; i++) g.post({ action: 'track', id: 'DD9999-001', name: 'x' });
  const s = g.post({ action: 'submit', prefix: 'DD', data: form({ dept: '財務部', name: '葉雅菁', manager: '劉怡伶', type: '其他', pri: '一般', title: 't' }) });
  ok('【風險】任何人亂查 30 次 → 全公司姓名查進度鎖 10 分鐘', g.post({ action: 'track', id: s.id, name: '葉雅菁' }).ok === false);
  const h = createEnv(repo); const m = h.user('劉怡伶');
  bindLine(h, m, '劉怡伶');
  for (let i = 0; i < 5; i++) h.post({ action: 'submit', prefix: 'DD', data: form({ dept: '財務部', name: '亂填的人' + i, manager: '劉怡伶', type: '其他', pri: '一般', title: '垃圾單' + i }) });
  ok('【風險】不用登入就能送單，每張都會推播給主管（5 張垃圾單＝' + h.state.pushes.length + ' 則額度）', h.state.pushes.length === 5);
}

/* 9. 跨月、時間邊界 */
sec('9. 時間邊界');
{
  const t = createEnv(repo, { fakeDate: true });
  t.state.now = '2026-12-31T15:59:00Z';   // 台灣 12/31 23:59
  const a = t.post({ action: 'submit', prefix: 'DD', data: form({ dept: '財務部', name: '葉雅菁', manager: '劉怡伶', type: '其他', pri: '一般', title: 'a' }) });
  t.state.now = '2026-12-31T16:01:00Z';   // 台灣 1/1 00:01
  const b = t.post({ action: 'submit', prefix: 'DD', data: form({ dept: '財務部', name: '葉雅菁', manager: '劉怡伶', type: '其他', pri: '一般', title: 'b' }) });
  ok('跨年單號：' + a.id + ' → ' + b.id, a.id === 'DD2612-001' && b.id === 'DD2701-001');
  t.state.now = '2026-12-04T09:00:00Z';   // 週五 17:00（台灣）
  const s = t.post({ action: 'schedule' });
  ok('週五下班後最快可開始＝下週一 ' + s.earliest, s.earliest === '2026-12-07');
  t.post({ action: 'update', pin: 'boss-pin-1', id: a.id, op: 'approve', payload: {} });
  t.post({ action: 'update', pin: 'exec-pin-1', id: a.id, op: 'plan', payload: { start: '2026-12-04', end: '2026-12-04' } });
  const c9 = t.post({ action: 'meetCal' }), dayOf = d => c9.days.find(x => x.d === d);
  ok('週五下班後：面談日曆今天的時段都算已過、下週一都可約', dayOf('2026-12-04').s.every(v => v.st === 'past') && dayOf('2026-12-07').s.every(v => v.st === 'free'));
  ok('今天已過的時段不能約面談', t.post({ action: 'update', pin: 'exec-pin-1', id: a.id, op: 'meet', payload: { at: '2026-12-04T16:00' } }).ok === false);
  let card = JSON.stringify(t.run('meetPickCard(' + JSON.stringify(t.rec(a.id)) + ')'));
  ok('選面談日期卡：今天不能點、下週一能點', !/d=2026-12-04/.test(card) && /d=2026-12-07/.test(card));
  t.post({ action: 'meetBusy', pin: 'exec-pin-1', set: freeOf(c9) });
  card = JSON.stringify(t.run('meetPickCard(' + JSON.stringify(t.rec(a.id)) + ')'));
  ok('四週全部標有事 → 選面談卡沒有能點的日子、提示去面談日曆取消', !/a=xday/.test(card) && /沒有可約的時段/.test(card));
  { const bad = lint(JSON.parse(card), 'meetPick-empty').concat(lint(t.run('scheduleMsg(null)'), 'sched-full'));
    ok('沒有可約時段時，選面談卡、面談日曆卡結構正確', !bad.length, bad.join('；')); }
  ok('面談日曆卡寫「這四週都約滿了」', /這四週都約滿了/.test(JSON.stringify(t.run('scheduleMsg(null)'))));
  t.state.now = '2026-12-05T02:00:00Z';   // 週六
  ok('週末看面談日曆：從下週一開始', t.post({ action: 'meetCal' }).days[0].d === '2026-12-07');
  t.state.now = '2027-02-01T02:00:00Z';
  ok('過期的「有事」自動丟掉', t.run('busyList().length') === 0);
  t.state.now = '2026-12-04T09:00:00Z';
  const x = t.post({ action: 'update', pin: 'exec-pin-1', id: b.id, op: 'plan', payload: {} });
  ok('未核准排程被擋', x.ok === false);
  t.post({ action: 'update', pin: 'boss-pin-1', id: b.id, op: 'approve', payload: {} });
  const y = t.post({ action: 'update', pin: 'exec-pin-1', id: b.id, op: 'plan', payload: { start: '', end: '' } });
  notes.push('後台排程不填日期：' + (y.ok ? '後端照收（start／end 空字串、狀態變排程中）' : '被擋：' + y.error));
  const z = t.post({ action: 'update', pin: 'exec-pin-1', id: b.id, op: 'plan', payload: { start: '2026-12-20', end: '2026-12-10' } });
  notes.push('後台排程結束日早於開始日：' + (z.ok ? '後端照收' : '被擋：' + z.error));
}

/* 10. testReturn：沒有主管帳號也能在手機實測「退回 → 修改後重送」 */
sec('10. testReturn（自己測退回重送，不吵主管）');
{
  const t = createEnv(repo, { notify: true });
  const D2 = t.user('謝道昇'), C2 = t.user('黃淑芬');
  let err = ''; try { t.run('testReturn()'); } catch (x) { err = x.message; }
  ok('還沒綁定時擋下並提示先綁定', /綁定/.test(err), err);
  bindLine(t, D2, '謝道昇'); bindLine(t, C2, '黃淑芬');
  t.run('testReturn()');
  const id = t.state.props['test:return'], r0 = t.rec(id);
  ok('建立測試單 ' + id + '：退回狀態、關卡只有自己', r0.status === '退回' && JSON.stringify(r0.chain) === '["謝道昇"]' && r0.test === true);
  ok('只推 1 則退回卡給謝道昇，有「修改後重送」連結', t.state.pushes.length === 1 && t.state.pushes[0].to === D2.uid && /修改後重送/.test(JSON.stringify(t.state.pushes[0])) && JSON.stringify(t.state.pushes[0]).indexOf('?edit=' + id) > 0);
  ok('沒有推給黃淑芬、沒有寄信', !pushTo(t, C2.uid).length && !t.state.mails.length, t.state.mails.length + ' 封信');
  ok('退回卡結構正確', !lintAll(t, 'testReturn').length, lintAll(t, 'testReturn').join('；'));
  const dr = t.post({ action: 'draft', idToken: D2.tok, id: id });
  ok('手機打開修改頁取得原內容（標題、現況、類型、優先）', dr.ok && ['title', 'now', 'type', 'pri'].every(k => dr.item.fields.some(f => f.id === k && f.value)), JSON.stringify(dr).slice(0, 200));
  const rs = t.post({ action: 'submit', editId: id, idToken: D2.tok, data: form({ dept: '數位發展部', name: '謝道昇', manager: '黃淑芬', type: '其他', pri: '一般', title: '改過的標題' }) });
  ok('重送成功、回到待審核，沒有多推任何人', rs.ok && t.rec(id).status === '待主管審核' && t.state.pushes.length === 1 && !t.state.mails.length, JSON.stringify(rs));
  t.pb(D2.uid, 'a=reject&id=' + id); t.text(D2.uid, '資料不足');
  ok('自己在 LINE 再退回一次也可以（一樣不吵主管）', t.rec(id).status === '退回' && !pushTo(t, C2.uid).length, t.rec(id).status + '／推給主管 ' + pushTo(t, C2.uid).length + ' 則');
  t.post({ action: 'submit', editId: id, idToken: D2.tok, data: form({ title: '再改一次' }) }); t.pb(D2.uid, 'a=approve&id=' + id);
  const toBoss = t.state.mails.filter(m => m.to === 'a@test').length;   // 核准時寄給數位發展部（自己）的「已核准」信不算
  ok('自己核准到已核准，主管一樣沒收到任何推播或信', t.rec(id).status === '已核准' && !pushTo(t, C2.uid).length && !toBoss, t.rec(id).status + '／推給主管 ' + pushTo(t, C2.uid).length + ' 則／給主管的信 ' + toBoss);
  t.run('testReturn()');
  const id2 = t.state.props['test:return'];
  ok('再執行一次：舊的刪掉、開新的一張，單號不回收', id2 !== id && !t.rec(id) && !!t.rec(id2), id + ' → ' + id2);
  t.run('testReturnClean()');
  ok('testReturnClean 刪乾淨', !t.rec(id2) && !('test:return' in t.state.props) && t.state.sheets['需求'].rows.length === 1);
  const real = t.post({ action: 'submit', prefix: 'DD', data: form({ dept: '財務部', name: '葉雅菁', manager: '劉怡伶', type: '其他', pri: '一般', title: '真的單' }) });
  t.state.props['test:return'] = real.id; t.run('testReturnClean()');
  ok('testReturnClean 不會刪到真的單', !!t.rec(real.id));
}

/* 11. 排程日曆：每天空檔／可接小案／滿，數位發展部自己標 */
sec('11. 排程日曆（空檔／可接小案／滿）');
{
  const t = createEnv(repo, { fakeDate: true });
  t.state.now = '2026-12-07T02:00:00Z';   // 週一 10:00（台灣）
  const D3 = t.user('謝道昇'), A3 = t.user('邱昱華');
  bindLine(t, D3, '謝道昇'); bindLine(t, A3, '邱昱華');
  const st = (s, d) => (s.days.find(x => x.d === d) || {}).st;
  const s0 = t.post({ action: 'schedule' });
  ok('沒有排程：最快可開始、小案最快都是明天，今天算已過', s0.earliest === '2026-12-08' && s0.small === '2026-12-08' && st(s0, '2026-12-07') === 'past' && st(s0, '2026-12-08') === 'free', JSON.stringify(s0).slice(0, 160));
  ok('排程日曆 8 週（40 個平日），大家看的版本不能編輯', s0.days.length === 40 && s0.days[0].d === '2026-12-07' && s0.edit === false);
  const a = t.post({ action: 'submit', prefix: 'DD', data: form({ dept: '財務部', name: '葉雅菁', manager: '劉怡伶', type: '其他', pri: '一般', title: '大案' }) });
  t.post({ action: 'update', pin: 'boss-pin-1', id: a.id, op: 'approve', payload: {} });
  t.post({ action: 'update', pin: 'exec-pin-1', id: a.id, op: 'plan', payload: { start: '2026-12-08', end: '2026-12-14' } });
  const s1 = t.post({ action: 'schedule' }), m1 = t.post({ action: 'schedule', pin: 'exec-pin-1' });
  ok('排了 12/08～12/14：這幾個平日預設是滿，最快可開始 12/15', ['2026-12-08', '2026-12-11', '2026-12-14'].every(d => st(s1, d) === 'full') && s1.earliest === '2026-12-15' && s1.small === '2026-12-15', JSON.stringify([s1.earliest, s1.small]));
  ok('數位發展部看得到排到哪張單、可以編輯；大家看不到單號', m1.edit === true && JSON.stringify(m1.days.find(x => x.d === '2026-12-09').ids) === JSON.stringify([a.id]) && s1.days.every(x => !x.ids));
  const p1 = t.post({ action: 'planMark', pin: 'exec-pin-1', set: { '2026-12-10': 'small', '2026-12-15': 'full', '2026-12-16': 'small', '2026-12-12': 'small', '2026-12-07': 'small', 'x': 'full', '2026-12-17': 'bogus' } });
  ok('標記：12/10 可接小案、12/15 滿、12/16 可接小案 → 最快可開始 12/17、小案最快 12/10', p1.ok && st(p1, '2026-12-10') === 'small' && st(p1, '2026-12-15') === 'full' && st(p1, '2026-12-16') === 'small' && p1.earliest === '2026-12-17' && p1.small === '2026-12-10', JSON.stringify([p1.error, p1.earliest, p1.small]));
  ok('週末、今天、亂填的日子和狀態都不存', Object.keys(JSON.parse(t.state.props.planMarks)).join() === '2026-12-10,2026-12-15,2026-12-16', t.state.props.planMarks);
  ok('大家看到的跟數位發展部標的一樣', st(t.post({ action: 'schedule' }), '2026-12-10') === 'small' && st(t.post({ action: 'schedule' }), '2026-12-15') === 'full');
  const p2 = t.post({ action: 'planMark', idToken: D3.tok, set: { '2026-12-10': 'full', '2026-12-15': 'free' } });
  ok('從 LINE（數位發展部身分）改回預設：標記拿掉，之後跟著排程走', p2.ok && p2.edit === true && st(p2, '2026-12-10') === 'full' && st(p2, '2026-12-15') === 'free' && Object.keys(JSON.parse(t.state.props.planMarks)).join() === '2026-12-16' && p2.earliest === '2026-12-15' && p2.small === '2026-12-15');
  ok('主管、同仁、沒身分的人都不能編輯排程日曆', t.post({ action: 'planMark', pin: 'boss-pin-1', set: { '2026-12-18': 'full' } }).ok === false && t.post({ action: 'planMark', idToken: A3.tok, set: { '2026-12-18': 'full' } }).ok === false && t.post({ action: 'planMark', set: { '2026-12-18': 'full' } }).ok === false && t.post({ action: 'schedule', idToken: A3.tok }).edit === false);
  t.post({ action: 'planMark', pin: 'exec-pin-1', set: { '2026-12-11': 'small' } });
  t.post({ action: 'update', pin: 'exec-pin-1', id: a.id, op: 'status', payload: { status: '已結案' } });
  const s3 = t.post({ action: 'schedule' });
  ok('案子結案後：沒標的日子變回空檔，標了可接小案的照舊', st(s3, '2026-12-09') === 'free' && st(s3, '2026-12-11') === 'small' && s3.earliest === '2026-12-08', JSON.stringify([st(s3, '2026-12-09'), st(s3, '2026-12-11'), s3.earliest]));
  { const all = {}; s3.days.forEach(x => { if (x.st !== 'past') all[x.d] = 'full'; });
    const s4 = t.post({ action: 'planMark', pin: 'exec-pin-1', set: all });
    ok('8 週全部標滿：最快可開始往後找到第一個空檔', s4.ok && s4.earliest > s4.days[39].d && s4.small === s4.earliest, s4.earliest); }
  t.text(D3.uid, '排程空檔');
  { const m = t.state.replies[t.state.replies.length - 1].messages[0], j = JSON.stringify(m.contents.contents[0]);
    t.post({ action: 'planMark', pin: 'exec-pin-1', set: { '2026-12-08': 'small' } });
    t.text(A3.uid, '排程空檔');
    const m2 = t.state.replies[t.state.replies.length - 1].messages[0], j2 = JSON.stringify(m2.contents.contents[0]);
    ok('LINE 排程卡：全滿時灰色、沒有「小案最快」；有可接小案的日子時出現「小案最快」和黃色', /#E5E7EB/.test(j) && !/小案最快/.test(j) && /小案最快/.test(j2) && /#FEF3C7/.test(j2) && /小案最快 12\/08/.test(m2.altText), m2.altText);
    const bad = lint(m, 'sched-exec').concat(lint(m2, 'sched-staff'));
    ok('排程卡結構正確', !bad.length, bad.join('；')); }
  t.state.now = '2027-04-01T02:00:00Z';
  ok('過期的標記自動丟掉', t.run('Object.keys(planMarks()).length') === 0);
}

/* 12. 主管身分：綁定碼、電腦掃碼登入、送單要本人、紀錄記來源 */
sec('12. 主管身分（綁定碼、電腦掃碼登入、送單要本人、紀錄來源）');
{
  const t = createEnv(repo);
  const A = t.user('邱昱華'), B = t.user('高苗琳'), X = t.user('路人甲', '路人甲'), C = t.user('黃淑芬'), D = t.user('謝道昇'), M = t.user('劉怡伶');
  const binds = () => (t.state.sheets['LINE綁定'] || { rows: [[]] }).rows.slice(1).map(r => r[0]);
  const codeOf = (items, n) => (items.find(x => x.name === n) || {});
  const sub = (extra, sum) => t.post(Object.assign({ action: 'submit', prefix: 'DD', data: form(Object.assign({ type: '其他', pri: '一般', title: '身分測試' }, sum)) }, extra));
  t.run("tab('外號', ['外號', '姓名']).appendRow(['總經理', '王大明'])");

  // 綁定碼
  let r = t.post({ action: 'bindLine', idToken: X.tok, name: '高苗琳' });
  ok('主管沒帶綁定碼：綁不上、回 needCode（綁定頁出現輸入格）', r.ok === false && r.needCode === true && !binds().length, JSON.stringify(r));
  ok('黃淑芬、謝道昇、不在組織圖的總經理也都要綁定碼', ['黃淑芬', '謝道昇', '王大明'].every(n => t.post({ action: 'bindLine', idToken: X.tok, name: n }).needCode === true) && !binds().length);
  ok('同仁不用綁定碼，直接綁', t.post({ action: 'bindLine', idToken: A.tok, name: '邱昱華' }).ok === true && binds().join() === '邱昱華');
  ok('主管 PIN 不能產生綁定碼（只有數位發展部）', t.post({ action: 'bindCode', pin: 'boss-pin-1', name: '高苗琳' }).ok === false);
  ok('沒 PIN 不能看綁定碼', t.post({ action: 'bindCodes' }).ok === false && t.post({ action: 'bindCodes', pin: 'x' }).ok === false);
  ok('同仁的名字不能產生綁定碼', t.post({ action: 'bindCode', pin: 'exec-pin-1', name: '邱昱華' }).ok === false);
  r = t.post({ action: 'bindCode', pin: 'exec-pin-1', name: '高苗琳' });
  const code = codeOf(r.items, '高苗琳').code;
  ok('數位發展部產生綁定碼：六位數、清單有黃淑芬／謝道昇／各主管／總經理', r.ok && /^[1-9]\d{5}$/.test(code) && ['黃淑芬', '謝道昇', '高苗琳', '劉怡伶', '黃沛瑜', '林軒竹', '王大明'].every(n => r.items.some(x => x.name === n)) && !r.items.some(x => x.name === '邱昱華'), JSON.stringify(r.items.map(x => x.name)));
  r = t.post({ action: 'bindLine', idToken: X.tok, name: '高苗琳', code: code === '999999' ? '111111' : '999999' });
  ok('綁定碼不對：綁不上', r.ok === false && r.needCode === true && binds().indexOf('高苗琳') < 0, r.error);
  ok('拿高苗琳的綁定碼綁不了黃淑芬', t.post({ action: 'bindLine', idToken: X.tok, name: '黃淑芬', code: code }).ok === false && binds().indexOf('黃淑芬') < 0);
  r = t.post({ action: 'bindLine', idToken: B.tok, name: '高苗琳', code: ' ' + code.slice(0, 3) + ' ' + code.slice(3) });
  ok('綁定碼正確（中間有空白也行）：綁上、有審核權限', r.ok && r.role === 'reviewer' && binds().indexOf('高苗琳') >= 0, JSON.stringify(r));
  r = t.post({ action: 'bindCodes', pin: 'exec-pin-1' });
  ok('綁上後綁定碼還在（到期前可以重複用）：清單顯示已綁 1 支', codeOf(r.items, '高苗琳').bound === 1 && codeOf(r.items, '高苗琳').code === code);
  { const B2 = t.user('高苗琳二號', '苗琳工作機'), r2 = t.post({ action: 'bindLine', idToken: B2.tok, name: '高苗琳', code: code });
    ok('同一個人的第二支 LINE 用同一組綁定碼綁得上', r2.ok && binds().filter(n => n === '高苗琳').length === 2, JSON.stringify(r2));
    ok('拿這組碼還是綁不了別人的名字', t.post({ action: 'bindLine', idToken: X.tok, name: '黃淑芬', code: code }).ok === false);
    t.post({ action: 'bindCode', pin: 'exec-pin-1', name: '高苗琳' });
    ok('重新產生後舊的那組作廢', t.post({ action: 'bindLine', idToken: X.tok, name: '高苗琳', code: code }).ok === false && binds().filter(n => n === '高苗琳').length === 2);
    { const c9 = codeOf(t.post({ action: 'bindCodes', pin: 'exec-pin-1' }).items, '高苗琳').code, more = [3, 4, 5].map(k => t.user('高苗琳' + k + '號', '苗琳' + k));
      ok('不設上限：同一個人綁到第 5 支 LINE 也可以', more.every(u => t.post({ action: 'bindLine', idToken: u.tok, name: '高苗琳', code: c9 }).ok) && binds().filter(n => n === '高苗琳').length === 5);
      more.forEach(u => t.post({ action: 'unbindLine', idToken: u.tok })); }
    t.post({ action: 'unbindLine', idToken: B2.tok }); }
  ok('已經綁好的人重開綁定頁不用再輸入', t.post({ action: 'bindLine', idToken: B.tok, name: '高苗琳' }).already === true);
  { const c1 = codeOf(t.post({ action: 'bindCode', pin: 'exec-pin-1', name: '黃淑芬' }).items, '黃淑芬').code;
    const c2 = codeOf(t.post({ action: 'bindCode', pin: 'exec-pin-1', name: '黃淑芬' }).items, '黃淑芬').code;
    const rows = t.state.sheets['綁定碼'].rows.filter(x => x[0] === '黃淑芬');
    ok('重新產生會蓋掉舊的（只留一組）', rows.length === 1 && String(rows[0][1]) === c2);
    if (c1 !== c2) ok('舊的綁定碼失效', t.post({ action: 'bindLine', idToken: X.tok, name: '黃淑芬', code: c1 }).ok === false); else pass++;
    t.state.sheets['綁定碼'].rows.find(x => x[0] === '黃淑芬')[3] = '2020/01/01 00:00';
    ok('綁定碼不會過期（到期時間欄寫多早都照樣能用）', t.post({ action: 'bindLine', idToken: C.tok, name: '黃淑芬', code: c2 }).ok === true && binds().indexOf('黃淑芬') >= 0);
    ok('新產生的綁定碼到期時間欄寫「不會過期」', t.run('bindCodeFor("黃淑芬"), codeRows().length') > 0 && t.state.sheets['綁定碼'].rows.find(x => x[0] === '黃淑芬')[3] === '不會過期');
    const c3 = codeOf(t.post({ action: 'bindCode', pin: 'exec-pin-1', name: '黃淑芬' }).items, '黃淑芬').code;
    ok('試算表把到期時間轉成日期格式也認得', (t.state.sheets['綁定碼'].rows.find(x => x[0] === '黃淑芬')[3] = new Date(Date.now() + 864e5), t.post({ action: 'bindLine', idToken: C.tok, name: '黃淑芬', code: c3 }).role === 'approver')); }
  { const cd = codeOf(t.post({ action: 'bindCode', pin: 'exec-pin-1', name: '謝道昇' }).items, '謝道昇').code, wrong = cd === '123456' ? '654321' : '123456';
    for (let i = 0; i < 5; i++) t.post({ action: 'bindLine', idToken: X.tok, name: '謝道昇', code: wrong });
    r = t.post({ action: 'bindLine', idToken: D.tok, name: '謝道昇', code: cd });
    ok('同一個名字錯 5 次：鎖 10 分鐘，連對的也不行', r.ok === false && /太多次/.test(r.error), r.error);
    const cm = codeOf(t.post({ action: 'bindCode', pin: 'exec-pin-1', name: '劉怡伶' }).items, '劉怡伶').code;
    ok('只鎖那個名字，別人照常綁', t.post({ action: 'bindLine', idToken: M.tok, name: '劉怡伶', code: cm }).ok === true);
    Object.keys(t.state.cache).forEach(k => { if (/^cfail:/.test(k)) delete t.state.cache[k]; });
    ok('鎖解開後用對的綁定碼綁上', t.post({ action: 'bindLine', idToken: D.tok, name: '謝道昇', code: cd }).role === 'executor'); }
  { const n = binds().length; t.text(X.uid, '綁定 曾品荃');
    ok('聊天室傳「綁定 主管名字」不會綁，回覆叫他到綁定頁輸入綁定碼', binds().length === n && /綁定碼/.test(JSON.stringify(lastReply(t)))); }

  // 送單：主管的名字要本人
  r = sub({}, { dept: '營業管理部', name: '黃淑芬', manager: '黃淑芬' });
  ok('電腦沒登入、申請人選黃淑芬：擋下（原本會免審直接已核准）', r.ok === false && r.needLogin === true && /綁定碼/.test(r.error), JSON.stringify(r));
  ok('電腦沒登入、申請人選部門主管：擋下（原本會跳過部門主管那關）', sub({}, { dept: '財務部', name: '劉怡伶', manager: '劉怡伶' }).needLogin === true);
  r = sub({ idToken: X.tok }, { dept: '影音設計部', name: '高苗琳', manager: '黃淑芬' });
  ok('LINE 沒綁定的人填主管名字：擋下、也不會被自動綁成主管', r.ok === false && r.needLogin === true && /綁定/.test(r.error) && binds().filter(n => n === '高苗琳').length === 1, JSON.stringify(r));
  ok('同仁用自己的 LINE 填主管名字：擋下', sub({ idToken: A.tok }, { dept: '影音設計部', name: '高苗琳', manager: '黃淑芬' }).needLogin === true);
  ok('沒有任何單被偷送進來', !t.state.sheets['需求'] || t.state.sheets['需求'].rows.length <= 1);
  r = sub({}, { dept: '財務部', name: '葉雅菁', manager: '劉怡伶' });
  ok('同仁電腦送單不用登入，紀錄記「電腦（沒驗身分）」', r.ok && t.rec(r.id).log[0].via === 'web' && !t.rec(r.id).log[0].uid && JSON.stringify(t.rec(r.id).chain) === '["劉怡伶","黃淑芬"]');
  r = sub({ idToken: C.tok }, { dept: '營業管理部', name: '黃淑芬', manager: '黃淑芬' });
  ok('黃淑芬本人從 LINE 送：照舊不用審，紀錄記手機網頁＋她的 LINE', r.ok && t.rec(r.id).status === '已核准' && t.rec(r.id).log[0].via === 'liff' && t.rec(r.id).log[0].uid === C.uid);

  // 電腦掃碼登入
  ok('沒綁定的 LINE 掃碼：不發金鑰', t.post({ action: 'pcLogin', idToken: X.tok }).ok === false);
  ok('沒有 LINE 身分不能登入電腦', t.post({ action: 'pcLogin' }).ok === false && t.post({ action: 'pcLogin', idToken: 'fake' }).ok === false);
  r = t.post({ action: 'pcLogin', idToken: B.tok, ua: '=cmd Mozilla/5.0 測試瀏覽器' });
  const key = r.session;
  ok('高苗琳掃碼登入：拿到金鑰、90 天', r.ok && r.name === '高苗琳' && key.length >= 40 && r.days === 90, JSON.stringify(r));
  { const row = t.state.sheets['電腦登入'].rows[1];
    ok('試算表只存金鑰的雜湊（看得到試算表也冒用不了）、瀏覽器欄不會變公式', row.join('|').indexOf(key) < 0 && /^s[0-9a-f]{64}$/.test(row[2]) && row[0] === '高苗琳' && row[1] === B.uid && !/^[=+\-@]/.test(row[5]), row.join('|')); }
  r = t.post({ action: 'whoami', session: key });
  ok('之後只帶金鑰就知道是誰（不用再掃）', r.ok && r.name === '高苗琳' && r.role === 'reviewer');
  ok('亂編的金鑰沒用', t.post({ action: 'whoami', session: 'x'.repeat(72) }).ok === false && sub({ session: 'x'.repeat(72) }, { dept: '影音設計部', name: '高苗琳', manager: '黃淑芬' }).needLogin === true);
  r = sub({ session: key }, { dept: '影音設計部', name: '高苗琳', manager: '黃淑芬' });
  ok('登入過的電腦：高苗琳送自己的單，跳過自己那關，紀錄記電腦登入＋她的 LINE', r.ok && JSON.stringify(t.rec(r.id).chain) === '["黃淑芬"]' && t.rec(r.id).log[0].via === 'pc' && t.rec(r.id).log[0].uid === B.uid, JSON.stringify(r));
  ok('登入成高苗琳的電腦不能用黃淑芬的名字送', sub({ session: key }, { dept: '營業管理部', name: '黃淑芬', manager: '黃淑芬' }).needLogin === true);
  ok('金鑰不能拿來綁定、解除綁定（要當場用 LINE 登入）', t.post({ action: 'bindLine', session: key, name: '邱昱華' }).ok === false && t.post({ action: 'unbindLine', session: key }).ok === false && binds().indexOf('高苗琳') >= 0);

  // 電腦輸入綁定碼登入（2026-12-07 起申請單用這個，不用 LINE 掃碼）
  { const cq = codeOf(t.post({ action: 'bindCode', pin: 'exec-pin-1', name: '劉怡伶' }).items, '劉怡伶').code, bad = cq === '123456' ? '654321' : '123456';
    const pinRows = () => t.state.sheets['電腦登入'].rows.filter(x => x[1] === 'pin:劉怡伶');
    r = t.post({ action: 'pcCode', name: '劉怡伶', code: bad });
    ok('電腦輸入錯的綁定碼：登不進去、不發金鑰', r.ok === false && !r.session && !pinRows().length, JSON.stringify(r));
    Object.keys(t.state.cache).forEach(k => { if (/^cfail:/.test(k)) delete t.state.cache[k]; });
    ok('同仁的名字不用（也不能）用綁定碼登入', t.post({ action: 'pcCode', name: '邱昱華', code: cq }).ok === false);
    ok('拿劉怡伶的碼登不了黃淑芬', t.post({ action: 'pcCode', name: '黃淑芬', code: cq }).ok === false);
    Object.keys(t.state.cache).forEach(k => { if (/^cfail:/.test(k)) delete t.state.cache[k]; });
    r = t.post({ action: 'pcCode', name: '劉怡伶', code: cq, ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/140.0' });
    const pk = r.session, row = pinRows()[0] || [];
    ok('電腦輸入對的綁定碼：拿到金鑰，試算表記 pin:姓名、只存雜湊、不會過期', r.ok && r.name === '劉怡伶' && pk.length >= 40 && row.join('|').indexOf(pk) < 0 && /^2\d{3}\//.test(row[4]) && +String(row[4]).slice(0, 4) > 2100, JSON.stringify(row));
    r = t.post({ action: 'whoami', session: pk });
    ok('之後只帶金鑰就知道是誰', r.ok && r.name === '劉怡伶' && r.role === 'reviewer');
    r = sub({ session: pk }, { dept: '財務部', name: '劉怡伶', manager: '劉怡伶' });
    ok('綁定碼登入的電腦：劉怡伶送自己的單，跳過自己那關，紀錄記「電腦（綁定碼登入）」', r.ok && JSON.stringify(t.rec(r.id).chain) === '["黃淑芬"]' && t.rec(r.id).log[0].via === 'pcode', JSON.stringify(r));
    ok('登入成劉怡伶的電腦不能用黃淑芬的名字送', sub({ session: pk }, { dept: '營業管理部', name: '黃淑芬', manager: '黃淑芬' }).needLogin === true);
    ok('綁定碼登入的金鑰不能綁定、解除綁定', t.post({ action: 'bindLine', session: pk, name: '邱昱華' }).ok === false && t.post({ action: 'unbindLine', session: pk }).ok === false);
    const cq2 = codeOf(t.post({ action: 'bindCode', pin: 'exec-pin-1', name: '劉怡伶' }).items, '劉怡伶').code;
    ok('重新產生綁定碼：已登入的電腦不受影響', t.post({ action: 'whoami', session: pk }).name === '劉怡伶');
    if (cq2 !== cq) ok('重新產生後舊的碼登不進新電腦', t.post({ action: 'pcCode', name: '劉怡伶', code: cq }).ok === false); else pass++;
    Object.keys(t.state.cache).forEach(k => { if (/^cfail:/.test(k)) delete t.state.cache[k]; });
    { const me = t.post({ action: 'bindCodes', pin: 'exec-pin-1' }).items.find(x => x.name === '劉怡伶') || {}, pc = (me.pcs || [])[0] || {};
      ok('後台面板：列出綁定碼登入的電腦、不寫到期、不露出金鑰', pc.pin === true && pc.until === '' && pc.ua === 'Chrome・Windows' && JSON.stringify(me).indexOf(pk) < 0, JSON.stringify(me.pcs)); }
    ok('不是你？登出：金鑰失效', t.post({ action: 'pcLogout', session: pk }).removed === 1 && t.post({ action: 'whoami', session: pk }).ok === false);
    { const cy = codeOf(t.post({ action: 'bindCode', pin: 'exec-pin-1', name: '黃沛瑜' }).items, '黃沛瑜').code, ry = t.post({ action: 'pcCode', name: '黃沛瑜', code: cy });
      ok('沒綁過手機的主管也能直接在電腦用綁定碼登入、送單', binds().indexOf('黃沛瑜') < 0 && ry.ok && t.post({ action: 'whoami', session: ry.session }).name === '黃沛瑜' &&
        sub({ session: ry.session }, { dept: '品牌行銷部', name: '黃沛瑜', manager: '葉士豪' }).ok === true, JSON.stringify(ry));
      ok('之後再用同一組碼綁手機也可以', bindLine(t, t.user('沛瑜手機', '沛瑜'), '黃沛瑜').ok === true); }
    { const cz = codeOf(t.post({ action: 'bindCode', pin: 'exec-pin-1', name: '林軒竹' }).items, '林軒竹').code, rz = t.post({ action: 'pcCode', code: cz });
      ok('電腦綁定頁只打綁定碼：自動認出是林軒竹', rz.ok && rz.name === '林軒竹' && t.post({ action: 'whoami', session: rz.session }).name === '林軒竹', JSON.stringify(rz));
      const all = t.state.sheets['綁定碼'].rows.slice(1).map(x => String(x[1]));
      ok('每個人的綁定碼都不重複', all.length === new Set(all).size);
      const bad = ['000000', '000001'].find(x => all.indexOf(x) < 0);
      ok('只打錯的數字：認不出、不發金鑰', t.post({ action: 'pcCode', code: bad }).ok === false);
      for (let i = 0; i < 20; i++) t.post({ action: 'pcCode', code: bad });
      ok('只打數字錯 20 次：全部先停 10 分鐘', /太多次/.test(t.post({ action: 'pcCode', code: cz }).error || ''));
      Object.keys(t.state.cache).forEach(k => { if (/^cfail:/.test(k)) delete t.state.cache[k]; }); } }

  // 電腦上審核、紀錄來源
  const tk =sub({ idToken: A.tok }, { dept: '影音設計部', name: '邱昱華', manager: '高苗琳' });
  r = t.post({ action: 'track', session: key, id: tk.id });
  ok('登入過的電腦開查進度：看得到完整內容、輪到她審', r.ok && r.item.canReview === true && Array.isArray(r.item.fields));
  ok('沒帶單號：自動帶她要處理的單', (t.post({ action: 'track', session: key }).item || {}).id === tk.id);
  r = t.post({ action: 'lineAct', session: key, id: tk.id, op: 'approve' });
  { const l = t.rec(tk.id).log.slice(-1)[0];
    ok('電腦上核准：紀錄記「電腦登入」和按的那支 LINE', r.ok && t.rec(tk.id).stage === 1 && l.by === '高苗琳' && l.via === 'pc' && l.uid === B.uid, JSON.stringify(l)); }
  t.pb(C.uid, 'a=approve&id=' + tk.id);
  { const l = t.rec(tk.id).log.slice(-1)[0];
    ok('LINE 卡片上核准：紀錄記「LINE 卡片」和按的那支 LINE', t.rec(tk.id).status === '已核准' && l.by === '黃淑芬' && l.via === 'line' && l.uid === C.uid, JSON.stringify(l)); }
  t.post({ action: 'update', pin: 'exec-pin-1', id: tk.id, op: 'plan', payload: { owner: '謝道昇', start: '2099-01-05', end: '2099-01-09' }, src: { via: 'line', uid: 'U' + 'f'.repeat(32) } });
  { const l = t.rec(tk.id).log.slice(-1)[0];
    ok('後台 PIN 操作：記「後台 PIN」，前端自己塞的來源不採用', /^排程/.test(l.action) && l.via === 'pin' && !l.uid, JSON.stringify(l)); }
  { const tk2 = sub({ idToken: A.tok }, { dept: '影音設計部', name: '邱昱華', manager: '高苗琳' });
    r = t.post({ action: 'lineAct', idToken: B.tok, id: tk2.id, op: 'approve' });
    ok('手機網頁（看詳細頁）核准：記「手機網頁」', r.ok && t.rec(tk2.id).log.slice(-1)[0].via === 'liff' && t.rec(tk2.id).log.slice(-1)[0].uid === B.uid); }
  r = t.post({ action: 'track', id: tk.id, name: '邱昱華' });
  ok('查進度頁不會露出 LINE ID 和來源', r.ok && JSON.stringify(r).indexOf(B.uid) < 0 && JSON.stringify(r).indexOf(C.uid) < 0 && !r.item.log.some(l => 'via' in l || 'uid' in l));

  // 登出、過期、解除綁定、上限
  ok('登出這台電腦：金鑰失效', t.post({ action: 'pcLogout', session: key }).removed === 1 && t.post({ action: 'whoami', session: key }).ok === false && sub({ session: key }, { dept: '影音設計部', name: '高苗琳', manager: '黃淑芬' }).needLogin === true);
  { const k2 = t.post({ action: 'pcLogin', idToken: B.tok }).session;
    t.state.sheets['電腦登入'].rows.find(x => x[1] === B.uid)[4] = '2020/01/01 00:00';
    ok('過期的金鑰失效', t.post({ action: 'whoami', session: k2 }).ok === false);
    for (let i = 0; i < 7; i++) t.post({ action: 'pcLogin', idToken: B.tok });
    ok('同一支 LINE 最多記 5 台電腦，過期的自動清掉', t.state.sheets['電腦登入'].rows.filter(x => x[1] === B.uid).length === 5);
    const k3 = t.post({ action: 'pcLogin', idToken: M.tok }).session, k4 = t.post({ action: 'pcLogin', idToken: B.tok }).session;
    t.post({ action: 'unbindLine', idToken: B.tok });
    ok('解除綁定：那支 LINE 登入過的電腦全部登出，別人的不受影響', t.post({ action: 'whoami', session: k4 }).ok === false && !t.state.sheets['電腦登入'].rows.some(x => x[1] === B.uid) && t.post({ action: 'whoami', session: k3 }).name === '劉怡伶');
    r = t.post({ action: 'bindLine', idToken: B.tok, name: '高苗琳' });
    ok('解除後要重綁：又要輸入綁定碼', r.ok === false && r.needCode === true);
    t.state.sheets['LINE綁定'].rows = t.state.sheets['LINE綁定'].rows.filter(x => x[1] !== M.uid);
    ok('數位發展部在試算表刪掉綁定列：那台電腦的金鑰跟著失效', t.post({ action: 'whoami', session: k3 }).ok === false); }
  { t.run("bindTab().appendRow(['曾品荃', 'U" + '9'.repeat(32) + "', '', ''])");
    ok('上線前就綁好的主管不用重綁：照樣有審核身分', t.run("actorOf(viewerOf('U" + '9'.repeat(32) + "')).name") === '曾品荃'); }
  const bad = lintAll(t, 'guard');
  ok('這一段的 LINE 訊息結構正確', !bad.length, bad.slice(0, 3).join('；'));
}

/* 13. 免面談：已經談過的單，數位發展部按一下就不用約，直接把排程通知推給申請人 */
sec('13. 免面談');
{
  const t = createEnv(repo);
  const A = t.user('邱昱華'), D = t.user('謝道昇');
  bindLine(t, A, '邱昱華'); bindLine(t, D, '謝道昇');
  const ex = (op, payload) => t.post({ action: 'update', pin: 'exec-pin-1', id: id, op: op, payload: payload || {} });
  const acts = () => t.run('actionsFor(' + JSON.stringify(t.rec(id)) + ', { who: "謝道昇", me: USERS.find(u => u.role === "executor") })').map(a => a.label).join('、');
  const s = t.post({ action: 'submit', prefix: 'DD', idToken: A.tok, data: form({ dept: '影音設計部', name: '邱昱華', manager: '高苗琳', type: '其他', pri: '一般', title: '已經談過的單' }) }), id = s.id;
  ok('還沒核准不能免面談', ex('meetSkip').ok === false && !t.rec(id).meet);
  for (let i = 0; i < 3 && t.rec(id).status === '待主管審核'; i++) t.post({ action: 'update', pin: 'boss-pin-1', id: id, op: 'approve', payload: {} });
  const d0 = t.post({ action: 'schedule' }).earliest, d1 = t.run('addDays("' + d0 + '", 4)');
  t.pb(D.uid, 'a=plan&id=' + id); t.pb(D.uid, 'a=pstart&id=' + id, { date: d0 });
  let n0 = t.state.pushes.length;
  t.pb(D.uid, 'a=pend&id=' + id, { date: d1 });
  ok('排程完的「選面談日期」卡有「免面談」鈕，還沒推申請人', t.rec(id).status === '排程中' && /a=xskip&id=/.test(JSON.stringify(lastReply(t))) && t.state.pushes.length === n0, t.rec(id).status);
  ok('數位發展部的卡：選面談時間、免面談排最前面', acts() === '選面談時間、免面談、開始進行、重新排程、直接結案', acts());
  t.pb(A.uid, 'a=xskip&id=' + id);
  ok('申請人不能自己按免面談', !t.rec(id).meet && t.state.pushes.length === n0);
  ok('主管 PIN 不能設免面談', t.post({ action: 'update', pin: 'boss-pin-1', id: id, op: 'meetSkip', payload: {} }).ok === false && !t.rec(id).meet);
  t.pb(D.uid, 'a=xskip&id=' + id);
  { const p = t.state.pushes.slice(n0), a = p[0] ? alt(p[0].messages[0]) : '';
    ok('數位發展部按免面談 → 記成免面談、留紀錄', t.rec(id).meet.skip === true && t.rec(id).meet.by === '謝道昇' && t.rec(id).log.slice(-1)[0].action === '免面談' && /免面談/.test(JSON.stringify(lastReply(t))), JSON.stringify(t.rec(id).meet));
    ok('只推一則給申請人：排程期間＋免面談，卡片沒有按鈕', p.length === 1 && p[0].to === A.uid && /已排程/.test(a) && /免面談/.test(a) && !/"type":"postback"/.test(JSON.stringify(p[0])), a); }
  n0 = t.state.pushes.length;
  t.pb(D.uid, 'a=xskip&id=' + id);
  ok('已經免面談再按一次：不動、不再推', t.state.pushes.length === n0 && ex('meetSkip').ok === false);
  { const tk = t.post({ action: 'track', id: id, idToken: A.tok }).item, card = JSON.stringify(t.run('cardFor(' + JSON.stringify(t.rec(id)) + ', { who: "邱昱華", me: null })'));
    ok('看詳細頁、查進度卡：面談顯示免面談，不再是「待選時間」', tk.meet.skip === true && !tk.meetAct && /免面談/.test(card) && !/待數位發展部選時間/.test(card)); }
  ok('免面談後的卡：沒有免面談鈕，「選面談時間」排到最後', acts() === '開始進行、重新排程、選面談時間、直接結案', acts());
  ok('免面談後不能「取消面談」', ex('meet', { at: '' }).ok === false);
  n0 = t.state.pushes.length;
  { const up = ex('plan', { owner: '謝道昇', start: d0, end: t.run('addDays("' + d1 + '", 3)') });
    ok('免面談後重新排程：推一則排程通知（寫免面談）、不用再選面談', up.ok && t.rec(id).meet.skip === true && t.state.pushes.length === n0 + 1 && t.state.pushes[n0].to === A.uid && /免面談/.test(alt(t.state.pushes[n0].messages[0]))); }
  // 反悔：免面談後還是可以再約；約了待確認的時間再按免面談 → 時間作廢、時段放回面談日曆
  const fr = freeOf(t.post({ action: 'meetCal', pin: 'exec-pin-1' }));
  ok('免面談後還是可以再約面談', ex('meet', { at: fr[0] }).ok === true && t.rec(id).meet.at === fr[0] && !t.rec(id).meet.skip);
  ok('待確認時的卡還有免面談鈕', acts() === '開始進行、重新排程、改面談時間、免面談、直接結案', acts());
  n0 = t.state.pushes.length;
  { const r = ex('meetSkip'), a = t.state.pushes[n0] ? alt(t.state.pushes[n0].messages[0]) : '';
    ok('已約時間再免面談：時間作廢、時段放回日曆、告訴申請人原本的取消', r.ok && t.rec(id).meet.skip === true && t.rec(id).meet.was === fr[0] && slotOf(t.post({ action: 'meetCal', pin: 'exec-pin-1' }), fr[0]).st === 'free' && t.state.pushes.length === n0 + 1 && /取消/.test(a), a); }
  t.pb(A.uid, 'a=cok&id=' + id + '&at=' + fr[0]);
  ok('申請人按舊卡片的「可以」：不會約回去', t.rec(id).meet.skip === true && /沒有要確認的面談時間/.test(JSON.stringify(lastReply(t))));
  ex('meet', { at: fr[1] }); t.post({ action: 'lineAct', idToken: A.tok, id: id, op: 'meetOk', at: fr[1] });
  ok('面談約好後，卡上不放免面談鈕（要免面談從「改面談時間」進去）', t.rec(id).meet.ok === true && acts() === '開始進行、重新排程、改面談時間、直接結案' && /a=xskip/.test(JSON.stringify(t.run('meetPickCard(' + JSON.stringify(t.rec(id)) + ')'))), acts());
  ['進行中', '待驗收', '已結案'].forEach(x => ex('status', { status: x }));
  ok('已結案不能免面談', t.rec(id).status === '已結案' && ex('meetSkip').ok === false);
  const bad = lintAll(t, 'skip').concat(lint(t.run('meetPickCard(' + JSON.stringify(Object.assign({}, t.rec(id), { status: '排程中', meet: null })) + ')'), 'meetPick-skip'));
  ok('這一段的 LINE 訊息結構正確', !bad.length, bad.slice(0, 3).join('；'));
}

/* 14. LINE 直接結案：數位發展部在已核准／排程中／進行中一按就結案（不用確認）；卡片帶著當時的狀態，狀態變了就當舊卡片 */
sec('14. LINE 直接結案');
{
  const t = createEnv(repo);
  const A = t.user('邱昱華'), B = t.user('高苗琳'), C = t.user('黃淑芬'), D = t.user('謝道昇');
  [[A, '邱昱華'], [B, '高苗琳'], [C, '黃淑芬'], [D, '謝道昇']].forEach(x => bindLine(t, x[0], x[1]));
  const mk = title => { const s = t.post({ action: 'submit', prefix: 'DD', idToken: A.tok, data: form({ dept: '影音設計部', name: '邱昱華', manager: '高苗琳', type: '其他', pri: '一般', title: title }) });
    for (let i = 0; i < 3 && t.rec(s.id).status === '待主管審核'; i++) t.post({ action: 'update', pin: 'boss-pin-1', id: s.id, op: 'approve', payload: {} });
    return s.id; };
  const btns = id => t.run('actionsFor(' + JSON.stringify(t.rec(id)) + ', { who: "謝道昇", me: USERS.find(u => u.role === "executor") })');
  const acts = id => btns(id).map(a => a.label).join('、'), closeData = id => (btns(id).find(a => a.label === '直接結案') || {}).data || '';
  const reply = () => JSON.stringify(lastReply(t));
  const id = mk('當場做完的小事');
  ok('已核准的卡：排程、直接結案（按鈕帶著當時的狀態）', t.rec(id).status === '已核准' && acts(id) === '排程、直接結案' && closeData(id) === 'a=close&id=' + id + '&from=已核准', closeData(id));
  t.pb(A.uid, closeData(id));
  ok('申請人不能結案', t.rec(id).status === '已核准');
  t.pb(C.uid, closeData(id));
  ok('主管不能結案', t.rec(id).status === '已核准' && /只有數位發展部可以結案/.test(reply()), reply().slice(0, 200));
  let n0 = t.state.pushes.length;
  t.pb(D.uid, 'a=close&id=' + id + '&from=排程中');
  ok('卡片上的狀態對不上（舊卡片）：不結案、不推播', t.rec(id).status === '已核准' && t.state.pushes.length === n0 && /卡片是舊的/.test(reply()));
  t.pb(D.uid, closeData(id));
  { const p = t.state.pushes.slice(n0), last = t.rec(id).log.slice(-1)[0];
    ok('按「直接結案」一按就結：已結案，紀錄來源是 LINE，沒有確認卡', t.rec(id).status === '已結案' && /已結案/.test(last.action) && last.via === 'line' && !/closeok/.test(reply()), JSON.stringify(last));
    ok('結案通知申請人和部門主管各一則', p.length === 2 && p.some(x => x.to === A.uid) && p.some(x => x.to === B.uid) && p.every(x => /已結案/.test(alt(x.messages[0]))), p.map(x => x.to).join(',')); }
  n0 = t.state.pushes.length;
  t.pb(D.uid, 'a=close&id=' + id + '&from=已核准');
  ok('已結案再按：回「卡片是舊的」、不再推', t.state.pushes.length === n0 && /卡片是舊的/.test(reply()));
  // 排程中拿到的卡，之後改成進行中就不能用；進行中可以直接結案；待驗收用原本的「結案」
  const id2 = mk('做到一半取消的單'), d0 = t.post({ action: 'schedule' }).earliest;
  t.post({ action: 'update', pin: 'exec-pin-1', id: id2, op: 'plan', payload: { owner: '謝道昇', start: d0, end: t.run('addDays("' + d0 + '", 3)') } });
  const old = closeData(id2);
  ok('排程中的卡有直接結案，帶著排程中', /直接結案$/.test(acts(id2)) && /from=排程中/.test(old), old);
  t.pb(D.uid, 'a=status&s=進行中&id=' + id2);
  t.pb(D.uid, old);
  ok('之後改成進行中，排程中的舊卡不能結案', t.rec(id2).status === '進行中' && /卡片是舊的/.test(reply()));
  const mid = closeData(id2);
  ok('進行中的卡有直接結案，帶著進行中', /直接結案$/.test(acts(id2)) && /from=進行中/.test(mid), acts(id2));
  t.pb(D.uid, 'a=status&s=待驗收&id=' + id2);
  ok('待驗收的卡是原本的「結案」，沒有直接結案', /、結案$/.test(acts(id2)) && !/直接結案/.test(acts(id2)), acts(id2));
  t.pb(D.uid, mid);
  ok('待驗收按舊卡的「直接結案」：回「卡片是舊的」', t.rec(id2).status === '待驗收' && /卡片是舊的/.test(reply()));
  const id3 = mk('進行中結案'); t.post({ action: 'update', pin: 'exec-pin-1', id: id3, op: 'status', payload: { status: '進行中' } });
  t.pb(D.uid, closeData(id3));
  ok('進行中直接結案', t.rec(id3).status === '已結案');
  const id4 = mk('第 34 版的舊按鈕');
  t.pb(D.uid, 'a=closeok&id=' + id4 + '&from=排程中');
  ok('第 34 版確認卡的「確定結案」：狀態對不上不結', t.rec(id4).status === '已核准');
  t.pb(D.uid, 'a=close&id=' + id4);
  ok('第 34 版卡片上的「直接結案」（沒帶狀態）：一樣一按就結', t.rec(id4).status === '已結案');
  const bad = lintAll(t, 'close');
  ok('這一段的 LINE 訊息結構正確', !bad.length, bad.slice(0, 3).join('；'));
}

/* 15. 後台主管綁定碼面板：列出每個人綁了哪幾支 LINE、登入了哪幾台電腦（只顯示，不給 LINE ID 和金鑰） */
sec('15. 綁定碼面板的裝置明細');
{
  const t = createEnv(repo);
  const B = t.user('高苗琳', '苗琳 Miao'), B2 = t.user('高苗琳二號', '苗琳工作機'), A = t.user('邱昱華', '昱華');
  bindLine(t, B, '高苗琳'); bindLine(t, A, '邱昱華');
  const code = (t.post({ action: 'bindCodes', pin: 'exec-pin-1' }).items.find(x => x.name === '高苗琳') || {}).code || t.run('bindCodeFor("高苗琳")');
  t.post({ action: 'bindLine', idToken: B2.tok, name: '高苗琳', code: code });
  const key = t.post({ action: 'pcLogin', idToken: B.tok, ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36' }).session;
  const r = t.post({ action: 'bindCodes', pin: 'exec-pin-1' }), me = r.items.find(x => x.name === '高苗琳') || {}, raw = JSON.stringify(r);
  ok('列出綁了哪幾支 LINE：顯示名稱、綁定時間', r.ok && me.bound === 2 && (me.lines || []).length === 2 && me.lines.some(x => x.display === '苗琳 Miao') && me.lines.some(x => x.display === '苗琳工作機') && me.lines.every(x => /^\d{4}\/\d{2}\/\d{2} /.test(x.at)), JSON.stringify(me.lines));
  ok('列出登入了哪幾台電腦：瀏覽器、登入時間、到期', !!key && (me.pcs || []).length === 1 && !!me.pcs[0].ua && /^\d{4}\//.test(me.pcs[0].at) && me.pcs[0].until > me.pcs[0].at, JSON.stringify(me.pcs));
  ok('明細不含 LINE ID、金鑰', raw.indexOf(B.uid) < 0 && raw.indexOf(B2.uid) < 0 && raw.indexOf(key) < 0 && raw.indexOf(t.run('sessHash(' + JSON.stringify(key) + ')')) < 0);
  ok('沒綁、沒登入的人是空的；同仁不在名單上', (r.items.find(x => x.name === '黃淑芬') || {}).lines.length === 0 && (r.items.find(x => x.name === '黃淑芬') || {}).pcs.length === 0 && !r.items.some(x => x.name === '邱昱華'));
  ok('瀏覽器字串縮短', t.run('uaShort("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36")') === 'Chrome・Windows' && t.run('uaShort("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15")') === 'Safari・Mac' && t.run('uaShort("")') === '不明的瀏覽器');
  t.post({ action: 'pcLogout', session: key }); t.post({ action: 'unbindLine', idToken: B2.tok });
  { const m2 = t.post({ action: 'bindCodes', pin: 'exec-pin-1' }).items.find(x => x.name === '高苗琳');
    ok('登出電腦、解除一支 LINE 後明細跟著少', m2.pcs.length === 0 && m2.lines.length === 1 && m2.lines[0].display === '苗琳 Miao', JSON.stringify(m2)); }
  ok('主管 PIN、沒 PIN 看不到明細', t.post({ action: 'bindCodes', pin: 'boss-pin-1' }).ok === false && t.post({ action: 'bindCodes' }).ok === false);
}

console.log('\n════ 通過 ' + pass + '，失敗 ' + fails.length + ' ════');
fails.forEach(f => console.log('  ✗ ' + f));
console.log('\n備註：'); notes.forEach(n => console.log('  · ' + n));
process.exit(fails.length ? 1 : 0);
