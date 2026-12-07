/**
 * 數位發展部 需求申請單 後端（Google Apps Script）
 * 資料存在這份試算表的「需求」工作表。設定方式見 admin.html「需求統整」頁的說明。
 * LINE 機器人在 Line.gs；LINE 的金鑰放「專案設定 → 指令碼屬性」的 LINE_TOKEN。
 *
 * ▼▼▼ 只需要改這一段 ▼▼▼
 */
const USERS = [
  // role：approver＝主管（審核）、executor＝數位發展部（排程執行）
  { name: '黃淑芬', role: 'approver', pin: '請改成主管的密碼' },
  { name: '謝道昇', role: 'executor', pin: '請改成你的密碼' },
];
// 有新申請、核准時寄通知信；不需要就留空字串
const NOTIFY = { approver: '', executor: '' };
/* ▲▲▲ 只需要改這一段 ▲▲▲ */

const SHEET = '需求';
let QUIET = false;   // selfTest 執行時設 true：不寄信、不推 LINE
const COLS = ['單號', '送出時間', '狀態', '部門', '申請人', '部門主管', '需求類型', '優先等級', '需求標題', '期望完成日', '負責人', '排程開始', '排程結束', '更新時間', '資料'];
const FLOW = ['待主管審核', '已核准', '排程中', '進行中', '待驗收', '已結案', '退回'];
const EXEC_STATUS = ['排程中', '進行中', '待驗收', '已結案'];

function doGet() { return out({ ok: true, service: 'dd-requests' }); }

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return out({ ok: false, error: '格式錯誤' }); }
  if (Array.isArray(req.events)) { if (typeof lineWebhook === 'function') lineWebhook(req); return out({ ok: true }); }
  try {
    if (req.action === 'submit') return out(submit(req));
    if (req.action === 'track') return out(track(req));
    if (req.action === 'schedule') return out(schedule(req));
    if (req.action === 'planMark') return out(planMark(req));
    if (req.action === 'attach') return out(attach(req));
    if (req.action === 'draft') return out(draft(req));
    if (req.action === 'meetCal') return out(meetCal(req));
    if (req.action === 'meetBusy') return out(meetBusy(req));
    if (['whoami', 'bindLine', 'unbindLine', 'staffLogin', 'staffLogout', 'lineAct', 'pcLogin', 'pcLogout', 'pcCode'].indexOf(req.action) >= 0 && typeof webBind === 'function') return out(webBind(req));
    const me = auth(req.pin);
    if (req.action === 'login') return out({ ok: true, name: me.name, role: me.role });
    if (req.action === 'list') return out({ ok: true, items: readAll().map(x => { delete x.upload; return x; }), me: { name: me.name, role: me.role } });
    if (req.action === 'update') { req.src = { via: 'pin' }; return out(update(me, req)); }   // 來源由後端填，不看前端送來的
    if ((req.action === 'bindCodes' || req.action === 'bindCode') && typeof bindCodeList === 'function') {   // 主管綁定碼：只有數位發展部能看、能產生
      if (me.role !== 'executor') throw new Error('只有數位發展部可以產生綁定碼');
      if (req.action === 'bindCode') bindCodeFor(req.name);
      return out({ ok: true, items: bindCodeList() });
    }
    return out({ ok: false, error: '未知的動作' });
  } catch (err) {
    return out({ ok: false, error: String(err.message || err), needLogin: err.needLogin || undefined, needCode: err.needCode || undefined });
  }
}
/* 網頁上的身分：從 LINE 打開帶 idToken；電腦登入過帶 session（Line.gs sessionUid）。via＝liff／pc（LINE 掃碼）／pcode（綁定碼），沒有身分是空字串 */
function webId(req) {
  const u = req && req.idToken && typeof lineIdTokenUser === 'function' ? lineIdTokenUser(req.idToken) : '';
  if (u) return { uid: u, via: 'liff' };
  const s = req && req.session && typeof sessionUid === 'function' ? sessionUid(req.session) : '';
  return { uid: s, via: !s ? '' : /^pin:/.test(s) ? 'pcode' : 'pc' };
}
function webUid(req) { return webId(req).uid; }

function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function sheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET);
  if (!sh) {
    sh = ss.insertSheet(SHEET);
    sh.getRange(1, 1, 1, COLS.length).setValues([COLS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

/* ---------- 登入 ---------- */
function auth(pin) {
  const cache = CacheService.getScriptCache();
  const fails = +(cache.get('fails') || 0);
  if (fails >= 10) throw new Error('嘗試太多次，請 10 分鐘後再試');
  const u = USERS.find(x => x.pin && x.pin === String(pin || ''));
  if (!u) { cache.put('fails', String(fails + 1), 600); throw new Error('PIN 碼不正確'); }
  if (/^請改成/.test(u.pin)) throw new Error('請先在 Apps Script 修改預設密碼');
  return u;
}

/* ---------- 送出申請（任何人） ---------- */
function submit(req) {
  if (req.editId) return resubmit(req);                  // 退回後修改重送
  const wid = webId(req);                                // 從 LINE（LIFF）送出，或電腦掃碼登入過：驗證身分
  return submitAs(wid.uid && typeof nameOf === 'function' ? nameOf(wid.uid) : '', req, wid);
}
/* who＝驗證過的身分（綁定的名字），沒驗證是空字串。申請人是主管（Line.gs guarded）時一定要是本人：
   關卡遇到本人會跳過，不驗的話冒主管的名字送單就能少審一關 */
function submitAs(who, req, wid) {
  const d = req.data || {};
  const s = d.summary || {};
  if (!s.title || !s.name || !s.dept) throw new Error('缺少必填資料');
  wid = wid || {};
  if (who !== String(s.name).trim() && typeof guarded === 'function' && guarded(s.name)) {
    const e = new Error('用「' + s.name + '」送單要確認是本人：' + (wid.via === 'liff' ? '請先在 LINE 圖文選單「綁定通知」綁定自己' : '請在這台電腦輸入數位發展部給的綁定碼'));
    e.needLogin = true; throw e;
  }
  // 這個 LINE 還沒綁人就自動綁到申請人（綁滿、或申請人要綁定碼就略過，不擋送出）
  const uid = wid.via === 'liff' ? wid.uid : '';
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  let rec;
  try {
    const sh = sheet();
    const now = new Date();
    const tz = Session.getScriptTimeZone() || 'Asia/Taipei';
    const prefix = String(req.prefix || 'DD').replace(/[^A-Za-z0-9]/g, '').slice(0, 6) || 'DD';
    const ym = Utilities.formatDate(now, tz, 'yyMM');
    const ids = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(r => String(r[0])) : [];
    const head = prefix + ym + '-';
    const P = PropertiesService.getScriptProperties(), seqKey = 'seq:' + head;   // 記住這個月發過的最大號：整批刪掉也不會重複用到舊單號
    const n = Math.max(ids.filter(x => x.indexOf(head) === 0).reduce((m, x) => Math.max(m, +x.slice(head.length) || 0), 0), +(P.getProperty(seqKey) || 0)) + 1;
    const id = head + String(n).padStart(3, '0');
    P.setProperty(seqKey, String(n));
    const chain = chainFor(s);
    rec = {
      id: id, created: now.toISOString(), updated: now.toISOString(), status: chain.length ? '待主管審核' : '已核准', chain: chain, stage: 0,
      summary: clip(s), fields: clipFields(d.fields),
      review: null, plan: null, log: [{ at: now.toISOString(), by: s.name, action: '送出申請', via: wid.via || 'web', uid: wid.uid || undefined }]   // via＝從哪裡送的；uid＝送的那支 LINE
    };
    if (+d.upload > 0) rec.upload = { key: Utilities.getUuid(), until: now.getTime() + 2 * 3600e3 };   // 有附件：給這次送出用的上傳金鑰（2 小時內有效）
    sh.appendRow(row(rec));
  } finally { lock.releaseLock(); }
  if (rec.status === '已核准') mail(NOTIFY.executor, '【待排程】' + rec.id + ' ' + s.title, s.dept + ' ' + s.name + ' 提出需求：' + s.title + '\n不用審核，請排程。');
  else if (rec.chain[0] === approverName()) mail(NOTIFY.approver, '【待審核】' + rec.id + ' ' + s.title, s.dept + ' ' + s.name + ' 提出需求：' + s.title + '\n優先等級：' + (s.pri || '') + '\n請到後台審核。');
  let bound = false;
  if (uid && typeof bindPerson === 'function') {
    try { const who = nameOf(uid); if (!who) { bindPerson(uid, s.name, lineDisplayName(uid)); bound = true; } else bound = who === s.name; } catch (e) { }
  }
  if (typeof lineNotify === 'function') lineNotify(rec, 'submit', s.name);
  return { ok: true, id: rec.id, bound: bound, upKey: rec.upload ? rec.upload.key : undefined };
}

function clipFields(list) { return (list || []).slice(0, 80).map(f => ({ id: String(f.id).slice(0, 40), label: String(f.label).slice(0, 120), value: clipVal(f.value), long: !!f.long })); }

/* ---------- 退回後修改重送 ----------
   申請人從 LINE 退回通知按「修改後重送」→ 申請單帶入原本的內容（draft）→ 改好送出（submit 帶 editId）。
   同一個單號；部門、申請人、主管不能改；回到當初退回的那一關（前面核准過的不用再審），推 LINE 給那個人 */
function lineWho(req) { const uid = webUid(req); return uid ? nameOf(uid) : ''; }
function editable(id, who) {
  if (!who) throw new Error('請從 LINE 的退回通知按「修改後重送」');
  const sh = sheet(), r = findRow(sh, normId(id));
  if (!r) throw new Error('找不到這張單');
  const rec = JSON.parse(sh.getRange(r, COLS.length).getValue());
  if ((rec.summary || {}).name !== who) throw new Error('只有申請人本人可以修改');
  if (rec.status !== '退回') throw new Error('這張單不是退回狀態，不能修改');
  return { sh: sh, r: r, rec: rec };
}
function draft(req) { return draftAs(lineWho(req), req.id); }
function draftAs(who, id) {
  const rec = editable(id, who).rec, rv = rec.review || {};
  return { ok: true, item: { id: rec.id, summary: rec.summary || {}, fields: (rec.fields || []).map(f => ({ id: f.id, value: f.value })),
    files: (rec.files || []).map(x => ({ name: x.name, size: x.size })), review: { by: typeof callName === 'function' ? callName(rv.by || '') : rv.by || '', note: rv.note || '' } } };
}
function resubmit(req) { return resubmitAs(lineWho(req), req, webId(req)); }
function resubmitAs(who, req, wid) {
  const d = req.data || {}, s = d.summary || {};
  if (!s.title) throw new Error('缺少必填資料');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  let rec;
  try {
    const e = editable(req.editId, who), now = new Date().toISOString();
    rec = e.rec;
    const old = rec.summary || {}, c = chainOf(rec), rv = rec.review || {};
    rec.summary = Object.assign(clip(s), { dept: old.dept, name: old.name, manager: old.manager });   // 部門、申請人、主管不能改
    const keep = { dept: old.dept, name: old.name, manager: old.manager };   // 申請單的部門、申請人、主管欄位也照原本的單
    rec.fields = clipFields(d.fields).map(f => f.id in keep ? Object.assign(f, { value: keep[f.id] }) : f);
    rec.lastReject = { by: rv.by || '', note: rv.note || '' };                                         // 給下一個審的人看上次為什麼退
    rec.stage = Math.max(0, Math.min(+rec.rejectAt || 0, c.length - 1));                                // 回到退回的那一關
    rec.status = c.length ? '待主管審核' : '已核准'; rec.review = null; rec.rejectAt = null;
    rec.log.push({ at: now, by: old.name, action: '修改後重送', via: (wid || {}).via || undefined, uid: (wid || {}).uid || undefined });
    rec.updated = now;
    if (+d.upload > 0) rec.upload = { key: Utilities.getUuid(), until: Date.now() + 2 * 3600e3 };
    e.sh.getRange(e.r, 1, 1, COLS.length).setValues([row(rec)]);
  } finally { lock.releaseLock(); }
  if (typeof lineNotify === 'function') lineNotify(rec, 'resubmit', (rec.summary || {}).name);
  return { ok: true, id: rec.id, bound: true, resubmit: true, next: reviewerOf(rec), upKey: rec.upload ? rec.upload.key : undefined };
}

/* ---------- 附件：送出後一個一個傳上來，存到 BKE 帳號雲端硬碟「數位發展部需求附件／單號」，只有數位發展部（帳號本人）打得開 ---------- */
const MAX_FILE = 10 * 1024 * 1024, MAX_FILES = 5;
const FILE_EXT = /\.(png|jpe?g|gif|webp|heic|heif|bmp|pdf|docx?|xlsx?|csv|pptx?|txt|zip)$/i;
function attach(req) {
  const name = String(req.name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 120);
  if (!FILE_EXT.test(name)) throw new Error('不支援這種檔案：' + name);
  const bytes = Utilities.base64Decode(String(req.data || ''));
  if (!bytes.length) throw new Error('檔案是空的：' + name);
  if (bytes.length > MAX_FILE) throw new Error('檔案超過 10MB：' + name);
  const sh = sheet(), keyOk = rec => { const u = rec.upload || {}; return !!u.key && u.key === String(req.key || '') && Date.now() < u.until; };
  let r = findRow(sh, req.id);
  if (!r) throw new Error('找不到這張單');
  let rec = JSON.parse(sh.getRange(r, COLS.length).getValue());
  if (!keyOk(rec)) throw new Error('上傳時間已過，附件請直接交給數位發展部');
  if ((rec.files || []).length >= MAX_FILES) throw new Error('附件最多 ' + MAX_FILES + ' 個');
  const folder = filesFolder(rec.id);
  const file = folder.createFile(Utilities.newBlob(bytes, String(req.type || 'application/octet-stream').slice(0, 100), name));
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    r = findRow(sh, req.id);
    rec = JSON.parse(sh.getRange(r, COLS.length).getValue());
    if ((rec.files || []).length >= MAX_FILES) { file.setTrashed(true); throw new Error('附件最多 ' + MAX_FILES + ' 個'); }
    const now = new Date().toISOString();
    rec.files = (rec.files || []).concat([{ id: file.getId(), name: name, size: bytes.length, url: file.getUrl() }]);
    rec.filesUrl = folder.getUrl();
    rec.log.push({ at: now, by: (rec.summary || {}).name || '', action: '上傳附件' });
    rec.updated = now;
    sh.getRange(r, 1, 1, COLS.length).setValues([row(rec)]);
  } finally { lock.releaseLock(); }
  return { ok: true, name: name, size: bytes.length, count: rec.files.length };
}
function filesRoot() {
  const p = PropertiesService.getScriptProperties(), id = p.getProperty('FILES_ROOT');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { } }
  const root = DriveApp.createFolder('數位發展部需求附件');
  p.setProperty('FILES_ROOT', root.getId());
  return root;
}
function filesFolder(id) { const root = filesRoot(), it = root.getFoldersByName(id); return it.hasNext() ? it.next() : root.createFolder(id); }
/* 在編輯器執行一次：授權存取雲端硬碟、建立附件資料夾 */
function driveSetup() { console.log('附件資料夾：' + filesRoot().getUrl()); }

/* ---------- 查進度（任何人：單號＋申請人姓名；從 LINE 打開時，綁定這張單的人或主管／數位發展部免填姓名） ---------- */
function track(req) {
  const cache = CacheService.getScriptCache();
  const fails = +(cache.get('tfails') || 0);
  if (fails >= 30) throw new Error('查詢太多次，請 10 分鐘後再試');
  const name = half(req.name).trim();
  let id = normId(req.id), others = null;
  const wuid = req.idToken || req.session ? webUid(req) : '';   // 從 LINE 打開，或電腦掃碼登入過
  if (!id && (req.idToken || req.session) && typeof nameOf === 'function') {   // 沒帶單號：自動帶這個人最新一張還在跑的單（一個部門通常同時只有一張）
    const u = wuid, who = u ? nameOf(u) : '';
    const rel = who ? readAll().filter(x => { const s = x.summary || {}; return s.name === who || s.manager === who || chainOf(x).indexOf(who) >= 0; }) : [];
    const open = rel.filter(x => ['已結案', '退回'].indexOf(x.status) < 0), list = open.length ? open : rel;
    if (!list.length) throw new Error(who ? '目前沒有你的申請單' : '請先在 LINE 圖文選單「綁定通知」綁定自己');
    id = list[0].id;
    if (list.length > 1) others = list.slice(0, 6).map(x => ({ id: x.id, title: (x.summary || {}).title || '', status: x.status }));
  }
  const sh = sheet(), r = id ? findRow(sh, id) : 0;
  const rec = r ? JSON.parse(sh.getRange(r, COLS.length).getValue()) : null;
  const uid = rec ? wuid : '';
  const byLine = uid && typeof canSee === 'function' && canSee(rec, staffOf(uid), nameOf(uid));
  if (!rec || (!byLine && (!name || half((rec.summary || {}).name).trim() !== name))) {
    cache.put('tfails', String(fails + 1), 600);
    throw new Error('查不到，請確認單號和申請人姓名');
  }
  const item = publicView(rec);
  if (byLine) {                                          // 從 LINE 打開（申請人、部門主管、審核關卡、主管、數位發展部）：看得到完整內容和排程
    const me = staffOf(uid), who = nameOf(uid), exec = !!(me && me.role === 'executor');
    item.type = (rec.summary || {}).type || '';
    item.fields = (rec.fields || []).filter(f => exec || f.id !== 'files').map(f => ({ id: f.id, label: f.label, value: f.value, long: !!f.long }));   // 附件檔名只給數位發展部
    item.canReview = !!who && reviewerOf(rec) === who;
    item.canEdit = !!who && rec.status === '退回' && (rec.summary || {}).name === who;   // 申請人本人：修改後重送
    { const m = rec.meet || {}, live = ['待主管審核', '退回', '已結案'].indexOf(rec.status) < 0;   // 申請人本人：ask＝面談時間等他確認、change＝確認過了還能說要改
      item.meetAct = !exec && !!who && who === (rec.summary || {}).name && live && m.at && m.at > nowLocal() ? (m.ok === false ? 'ask' : 'change') : ''; }
    item.schedule = schedule();
    if (exec && rec.files) { item.fileList = rec.files.map(x => ({ name: x.name, size: x.size, url: x.url })); item.filesUrl = rec.filesUrl || ''; }
  }
  if (others) item.others = others;                      // 同時有好幾張在跑：給清單切換
  return { ok: true, item: item };
}
/* ---------- 排程空檔（任何人，只給日期和每天能不能接，不給標題） ----------
   只算週一到週五，每天三種：free＝空檔（可以開始新案子）、small＝可接小案、full＝滿（不接）。
   預設照排程：「排程中／進行中」排到的日子是滿，其他是空檔；數位發展部在排程日曆點過的日子以他標的為準（存指令碼屬性 planMarks，過去的日子自動丟掉）。
   最快可開始＝明天起第一個空檔；小案最快＝明天起第一個空檔或可接小案 */
const PLAN_KEY = 'planMarks', PLAN_ST = ['free', 'small', 'full'], SCHED_WEEKS = 8;
function planMarks() {
  let o = {};
  try { o = JSON.parse(PropertiesService.getScriptProperties().getProperty(PLAN_KEY) || '{}'); } catch (e) { }
  const today = nowLocal().slice(0, 10), out = {};
  Object.keys(o && typeof o === 'object' ? o : {}).forEach(d => { if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d > today && PLAN_ST.indexOf(o[d]) >= 0) out[d] = o[d]; });
  return out;
}
/* 排到的平日：{ 'YYYY-MM-DD': [單號…] }，last＝最晚結束日 */
function planDays(items, today) {
  const planned = {};
  let last = today;
  items.filter(x => ['排程中', '進行中'].indexOf(x.status) >= 0 && x.plan && x.plan.start && x.plan.end).forEach(x => {
    if (x.plan.end > last) last = x.plan.end;
    for (let d = x.plan.start > today ? x.plan.start : today, n = 0; d <= x.plan.end && n < 400; d = addDays(d, 1), n++) if (workday(d)) (planned[d] = planned[d] || []).push(x.id);
  });
  return { planned: planned, last: last };
}
function schedule(req) {
  const today = nowLocal().slice(0, 10), items = readAll(), marks = planMarks(), p = planDays(items, today);
  const st = d => d <= today ? 'past' : marks[d] || (p.planned[d] ? 'full' : 'free');
  const first = ok => { for (let d = addDays(today, 1), n = 0; n < 2000; d = addDays(d, 1), n++) if (workday(d) && ok(st(d))) return d; return ''; };
  const me = req ? meetViewer(req) : null, exec = !!(me && me.role === 'executor'), horizon = addDays(today, 42);
  return { ok: true, today: today, earliest: first(s => s === 'free'), small: first(s => s === 'free' || s === 'small'), lastEnd: p.last > today ? p.last : '',
    busy: Object.keys(p.planned).filter(d => d <= horizon).sort(),          // 舊網頁用（排到的日子）
    days: meetCalDays(SCHED_WEEKS).map(d => { const o = { d: d, st: st(d) }; if (exec && p.planned[d]) o.ids = p.planned[d]; return o; }),
    queue: items.filter(x => x.status === '待主管審核' || x.status === '已核准').length, edit: exec };
}
/* 數位發展部編輯排程日曆：set＝{ 'YYYY-MM-DD': 'free'／'small'／'full' }；跟照排程算的預設一樣就不存（之後跟著排程走） */
function planMark(req) {
  const me = meetViewer(req);
  if (!me || me.role !== 'executor') throw new Error('只有數位發展部可以編輯排程日曆');
  const set = req.set && typeof req.set === 'object' && !Array.isArray(req.set) ? req.set : {};
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const today = nowLocal().slice(0, 10), marks = planMarks(), p = planDays(readAll(), today);
    Object.keys(set).slice(0, 200).forEach(d => {
      const s = String(set[d]);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d <= today || !workday(d) || PLAN_ST.indexOf(s) < 0) return;
      if (s === (p.planned[d] ? 'full' : 'free')) delete marks[d]; else marks[d] = s;
    });
    const keep = {};
    Object.keys(marks).sort().slice(0, 300).forEach(d => { keep[d] = marks[d]; });
    PropertiesService.getScriptProperties().setProperty(PLAN_KEY, JSON.stringify(keep));
  } finally { lock.releaseLock(); }
  return schedule(req);
}
/* 面談時間顯示：2026-12-04T14:00 → 12/04（四）14:00 */
function meetText(at) { const s = String(at || ''), p = s.slice(0, 10).split('-'); return p[1] + '/' + p[2] + '（' + '日一二三四五六'.charAt(new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay()) + '）' + s.slice(11, 16); }
function addDays(s, n) { const p = s.split('-'); const d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n)); return d.toISOString().slice(0, 10); }
function workday(s) { const p = s.split('-'), w = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay(); return w !== 0 && w !== 6; }
function nowLocal() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Taipei', "yyyy-MM-dd'T'HH:mm"); }

/* ---------- 面談（一律當面；已經談過的由數位發展部按「免面談」） ----------
   排程後數位發展部接著選面談時間（週一到週五、下面這幾個時段，今天起都可以，不限排程期間）→ 申請人確認「可以」或「這個時間不行」→ 不行就回到數位發展部再選。
   rec.meet：{ at, by, ok:false }＝待申請人確認、{ at, by, ok:true }＝約好了（舊單沒有 ok 也算約好）、{ at:'', no:true, was }＝申請人說不行，待數位發展部重選、{ skip:true, by, was }＝免面談。
   面談有自己的日曆（跟排程日曆分開、不占排程空檔）：別張單約走的、數位發展部標「有事」的時段不能選 */
const MEET_SLOTS = ['09:00', '10:00', '11:00', '14:00', '15:00', '16:00'], MEET_WEEKS = 4, BUSY_KEY = 'meetBusy';
/* 數位發展部標「有事」的時段：['YYYY-MM-DDTHH:mm', …]，存指令碼屬性；過去的日子自動丟掉 */
function busyList() {
  let a = [];
  try { a = JSON.parse(PropertiesService.getScriptProperties().getProperty(BUSY_KEY) || '[]'); } catch (e) { }
  const today = nowLocal().slice(0, 10);
  return (Array.isArray(a) ? a : []).filter(x => typeof x === 'string' && x.slice(0, 10) >= today);
}
/* 每個時段的狀態：past＝已過、meet＝別張單約了（待確認的也算）、busy＝標了有事、free＝可約；exceptId＝正在選的那張單不算 */
function meetSlotMap(exceptId) {
  const now = nowLocal(), busy = {}, met = {};
  busyList().forEach(a => { busy[a] = 1; });
  readAll().forEach(x => { const m = x.meet; if (x.id !== exceptId && m && m.at && ['已結案', '退回'].indexOf(x.status) < 0) met[m.at] = x; });
  return { now: now, met: met, busy: busy, state: at => at <= now ? 'past' : met[at] ? 'meet' : busy[at] ? 'busy' : 'free' };
}
/* 面談日曆（weeks 給了就是排程日曆）的日子：這週一起 MEET_WEEKS 週的週一到週五（週末看的話從下週一起） */
function meetCalDays(weeks) {
  let d = nowLocal().slice(0, 10);
  while (!workday(d)) d = addDays(d, 1);
  const p = d.split('-'), mon = addDays(d, -((new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay() + 6) % 7)), out = [];
  for (let i = 0; i < (weeks || MEET_WEEKS) * 7; i++) { const x = addDays(mon, i); if (workday(x)) out.push(x); }
  return out;
}
/* 看面談日曆的人：後台的 PIN 或 LINE 身分；都沒有就是一般同仁（只看得到可約／不可約） */
function meetViewer(req) {
  if (req.pin) { try { return auth(req.pin); } catch (e) { } }
  const uid = webUid(req);
  return uid && typeof staffOf === 'function' ? staffOf(uid) : null;
}
/* 面談日曆（任何人）：每天每個時段 free／x（不可約）／past；數位發展部另外看得到 meet（哪張單、誰、確認了沒）和 busy（自己標的有事），edit＝可以編輯 */
function meetCal(req) {
  const me = meetViewer(req), exec = !!(me && me.role === 'executor'), map = meetSlotMap(''), nick = n => typeof callName === 'function' ? callName(n) : n;
  return { ok: true, edit: exec, today: map.now.slice(0, 10), slots: MEET_SLOTS, days: meetCalDays().map(d => ({ d: d, s: MEET_SLOTS.map(t => {
    const at = d + 'T' + t, st = map.state(at), x = map.met[at];
    if (!exec) return { st: st === 'free' || st === 'past' ? st : 'x' };
    if (x) return { st: 'meet', past: at <= map.now, id: x.id, who: nick((x.summary || {}).name), title: (x.summary || {}).title || '', ok: x.meet.ok !== false };
    return { st: st };
  }) })) };
}
/* 數位發展部編輯面談日曆：set＝標有事的時段、clear＝取消標記；已經約了面談的時段不能標（先改那張單的面談時間） */
function meetBusy(req) {
  const me = meetViewer(req);
  if (!me || me.role !== 'executor') throw new Error('只有數位發展部可以編輯面談日曆');
  const good = a => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(a) && MEET_SLOTS.indexOf(a.slice(11)) >= 0 && workday(a.slice(0, 10));
  const set = (Array.isArray(req.set) ? req.set : []).map(String).filter(good).slice(0, 200), clear = {};
  (Array.isArray(req.clear) ? req.clear : []).forEach(a => { clear[String(a)] = 1; });
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const map = meetSlotMap(''), hit = set.find(a => map.met[a]), all = {};
    if (hit) throw new Error(meetText(hit) + ' 已經約了面談，要標有事請先改那張單的面談時間');
    busyList().forEach(a => { if (!clear[a]) all[a] = 1; });
    set.forEach(a => { if (a > map.now) all[a] = 1; });
    PropertiesService.getScriptProperties().setProperty(BUSY_KEY, JSON.stringify(Object.keys(all).sort().slice(0, 400)));
  } finally { lock.releaseLock(); }
  return meetCal(req);
}

function publicView(rec) {
  const s = rec.summary || {}, rv = rec.review, p = rec.plan, chain = chainOf(rec), log = (rec.log || []).map(l => ({ at: l.at, by: l.by, action: /^上傳附件 /.test(l.action) ? '上傳附件' : l.action }));   // 舊紀錄的附件檔名不給
  const call = {};                                       // 本名 → 外號（畫面上盡量寫外號）
  if (typeof callName === 'function') chain.concat([s.name, p && p.owner], log.map(l => l.by)).forEach(n => { if (n && !call[n]) call[n] = callName(n); });
  return {
    id: rec.id, status: rec.status, created: rec.created, updated: rec.updated,
    title: s.title || '', dept: s.dept || '', name: s.name || '', pri: s.pri || '', due: s.due || '',
    chain: chain, stage: +rec.stage || 0, rejectAt: rec.rejectAt != null ? rec.rejectAt : null, call: call,
    review: rv ? { result: rv.result, at: rv.at, note: rv.result === '退回' ? rv.note : '' } : null,
    plan: p ? { owner: p.owner, start: p.start, end: p.end } : null,
    meet: rec.meet && rec.meet.skip ? { at: '', no: false, ok: false, skip: true }
      : rec.meet && (rec.meet.at || rec.meet.no) ? { at: rec.meet.at || '', no: !!rec.meet.no, ok: !!rec.meet.at && rec.meet.ok !== false } : null,   // ok＝申請人確認了；no＝申請人說這個時間不行，待重選；skip＝免面談
    files: (rec.files || []).length,                     // 附件只給數量，檔案只有數位發展部打得開
    lastReject: rec.status === '待主管審核' && rec.lastReject && rec.lastReject.note ? { by: rec.lastReject.by || '', note: rec.lastReject.note } : null,   // 修改後重送：上次為什麼退
    log: log
  };
}

/* ---------- 審核關卡 ----------
   送出時依組織圖算好存在單子上：例外第一關（form.json 部門的 bosses，例：邱昱華→高苗琳、品牌行銷部→副理）
   → 部門主管（組織圖綠藍色那排）→ 黃淑芬（USERS 的 approver）。本人就是那一關的跳過，所以主管自己提＝往上一層；黃淑芬自己提＝不用審 */
function approverName() { return (USERS.find(u => u.role === 'approver') || {}).name || ''; }
function chainFor(s) {
  const d = typeof orgDept === 'function' ? orgDept(s.dept) : null, me = String(s.name || '').trim(), out = [];
  const add = n => { n = String(n || '').trim(); if (n && n !== me && out.indexOf(n) < 0) out.push(n); };
  if (d) { add((d.bosses || {})[me]); add(d.manager); }
  add(approverName());
  return out;
}
/* 舊單沒有 chain：當作只有黃淑芬一關 */
function chainOf(rec) { return Array.isArray(rec.chain) ? rec.chain : [approverName()].filter(Boolean); }
/* 現在輪到誰審（不是待審核就是空字串） */
function reviewerOf(rec) { return rec.status === '待主管審核' ? chainOf(rec)[+rec.stage || 0] || '' : ''; }

/* ---------- 更新（主管、數位發展部）；dry＝只檢查不寫入 ---------- */
function update(me, req, dry) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  const fx = [];
  let rec;
  try {
    const sh = sheet();
    const r = findRow(sh, req.id);
    if (!r) throw new Error('找不到這張單');
    rec = JSON.parse(sh.getRange(r, COLS.length).getValue());
    const p = req.payload || {};
    const now = new Date().toISOString();
    const note = String(p.note || '').slice(0, 2000);
    const src = req.src || {};                             // 來源（呼叫的地方填）：via＝line（LINE 卡片）／liff（手機網頁）／pc（電腦掃碼登入）／pcode（電腦綁定碼登入）／pin（後台），uid＝按的那支 LINE
    const log = (action) => rec.log.push({ at: now, by: me.name, action: action, note: note || undefined, via: src.via || undefined, uid: src.uid || undefined });

    switch (req.op) {
      case 'approve': {
        // 輪到的那一關才能審；黃淑芬（approver）任何一關都能直接核准到底（主管還沒綁 LINE 時代審）
        if (rec.status !== '待主管審核') throw new Error('這張單不是待審核狀態');
        const c = chainOf(rec), k = +rec.stage || 0, who = c[k] || '';
        if (me.name !== who && me.role !== 'approver') throw new Error(me.role === 'executor' ? '只有主管可以核准' : '這張單現在等 ' + who + ' 審核');
        if (p.pri) rec.summary.pri = String(p.pri).slice(0, 20);
        const extra = (me.name !== who ? '（代 ' + who + '）' : '') + (p.pri ? '（優先等級：' + rec.summary.pri + '）' : '');
        if (me.name === who && k + 1 < c.length) { rec.stage = k + 1; log('核准' + extra); break; }   // 還有下一關
        rec.stage = c.length; rec.status = '已核准'; rec.review = { by: me.name, at: now, result: '核准', note: note };
        log('核准' + extra);
        fx.push(() => mail(NOTIFY.executor, '【已核准】' + rec.id + ' ' + rec.summary.title, me.name + ' 已核准，請排程。' + (note ? '\n備註：' + note : '')));
        break;
      }
      case 'reject': {
        if (rec.status !== '待主管審核') throw new Error('這張單不是待審核狀態');
        const who = chainOf(rec)[+rec.stage || 0] || '';
        if (me.name !== who && me.role !== 'approver') throw new Error(me.role === 'executor' ? '只有主管可以退回' : '這張單現在等 ' + who + ' 審核');
        if (!note) throw new Error('請填寫退回原因');
        rec.status = '退回'; rec.rejectAt = +rec.stage || 0; rec.review = { by: me.name, at: now, result: '退回', note: note };
        log('退回' + (me.name !== who ? '（代 ' + who + '）' : ''));
        break;
      }
      case 'plan':
        if (me.role !== 'executor') throw new Error('只有數位發展部可以排程');
        if (['待主管審核', '退回'].indexOf(rec.status) >= 0) throw new Error('主管核准後才能排程');
        if (rec.status === '已結案') throw new Error('已結案的單不能再排程');
        rec.plan = { owner: String(p.owner || me.name).slice(0, 40), hours: String(p.hours || '').slice(0, 20), start: String(p.start || '').slice(0, 10), end: String(p.end || '').slice(0, 10) };
        if (rec.status === '已核准') rec.status = '排程中';   // 面談不綁排程期間：重新排程不動已經約的面談
        log('排程 ' + (rec.plan.start || '?') + '～' + (rec.plan.end || '?') + '，負責人 ' + rec.plan.owner);
        break;
      case 'status':
        if (me.role !== 'executor') throw new Error('只有數位發展部可以改進度');
        if (['待主管審核', '退回'].indexOf(rec.status) >= 0) throw new Error('主管核准後才能執行');
        if (EXEC_STATUS.indexOf(p.status) < 0) throw new Error('狀態不正確');
        rec.status = p.status; log('狀態改為「' + p.status + '」');
        break;
      /* 面談：數位發展部選時間（at＝YYYY-MM-DDTHH:mm，空字串＝取消）→ 申請人 meetOk＝可以、meetNo＝這個時間不行（回到數位發展部再選）。
         申請人就是數位發展部自己的單不用確認 */
      case 'meet': {
        if (me.role !== 'executor') throw new Error('面談時間由數位發展部選，選好會請申請人確認');
        if (['待主管審核', '退回', '已結案'].indexOf(rec.status) >= 0) throw new Error('主管核准後、結案前才能約面談');
        const at = String(p.at || '').slice(0, 16), old = rec.meet || {};
        if (!at) { if (!old.at && !old.no) throw new Error('這張單還沒有約面談'); rec.meet = null; log('取消面談'); break; }
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(at)) throw new Error('面談時間格式不對');
        if (!workday(at.slice(0, 10)) || MEET_SLOTS.indexOf(at.slice(11)) < 0) throw new Error('面談請選週一到週五的固定時段（' + MEET_SLOTS.join('、') + '）');
        if (at === old.at) throw new Error('面談已經是這個時間');
        const st = meetSlotMap(rec.id).state(at);
        if (st === 'past') throw new Error('這個時間已經過了');
        if (st === 'meet') throw new Error('這個時段別張單已經約了面談，請換一個');
        if (st === 'busy') throw new Error('這個時段你標了有事，請換一個，或先到面談日曆取消標記');
        const self = me.name === (rec.summary || {}).name;
        rec.meet = { at: at, by: me.name, ok: self };
        log('約面談 ' + meetText(at) + (self ? '' : '，待申請人確認'));
        break;
      }
      case 'meetOk': case 'meetNo': {
        const m = rec.meet || {};
        if (me.name !== (rec.summary || {}).name) throw new Error('只有申請人可以回覆面談時間');
        if (!m.at || ['待主管審核', '退回', '已結案'].indexOf(rec.status) >= 0) throw new Error('目前沒有要確認的面談時間');
        if (p.at && String(p.at) !== m.at) throw new Error('面談時間已經改成 ' + meetText(m.at) + '，請看最新的通知');   // 舊卡片上的按鈕
        if (m.at <= nowLocal()) throw new Error('這個面談時間已經過了');
        if (req.op === 'meetOk') {
          if (m.ok !== false) throw new Error('這個面談時間已經確認過了');
          m.ok = true; log('面談時間可以 ' + meetText(m.at));
        } else { rec.meet = { at: '', no: true, was: m.at }; log('面談時間不行 ' + meetText(m.at)); }
        break;
      }
      /* 免面談：已經談過、不用另外約。約好或待確認的時間作廢（時段放回面談日曆）；之後還是可以再約（meet） */
      case 'meetSkip': {
        if (me.role !== 'executor') throw new Error('只有數位發展部可以設免面談');
        if (['待主管審核', '退回', '已結案'].indexOf(rec.status) >= 0) throw new Error('主管核准後、結案前才能設免面談');
        const old = rec.meet || {};
        if (old.skip) throw new Error('這張單已經是免面談');
        rec.meet = { skip: true, by: me.name, was: old.at || '' };
        log('免面談' + (old.at ? '（原本 ' + meetText(old.at) + ' 取消）' : ''));
        break;
      }
      case 'comment':
        if (!note) throw new Error('請輸入內容');
        log('留言');
        break;
      default: throw new Error('未知的操作');
    }
    if (dry) return { ok: true, item: rec };
    rec.updated = now;
    sh.getRange(r, 1, 1, COLS.length).setValues([row(rec)]);
  } finally { lock.releaseLock(); }
  fx.forEach(f => f());
  if (typeof lineNotify === 'function') lineNotify(rec, req.op, me.name);
  return { ok: true, item: rec };
}

/* ---------- 工具 ---------- */
function readAll() {
  const sh = sheet();
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, COLS.length, sh.getLastRow() - 1, 1).getValues()
    .map(r => { try { return JSON.parse(r[0]); } catch (e) { return null; } }).filter(Boolean).reverse();
}
function findRow(sh, id) {
  if (sh.getLastRow() < 2) return 0;
  const ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return 0;
}
function row(r) {
  const s = r.summary || {}, p = r.plan || {};
  const tz = Session.getScriptTimeZone() || 'Asia/Taipei';
  const t = x => x ? Utilities.formatDate(new Date(x), tz, 'yyyy/MM/dd HH:mm') : '';
  return [r.id, t(r.created), r.status, s.dept || '', s.name || '', s.manager || '', s.type || '', s.pri || '', s.title || '', s.due || '', p.owner || '', p.start || '', p.end || '', t(r.updated), JSON.stringify(r)];
}
function clip(o) { const r = {}; Object.keys(o || {}).slice(0, 20).forEach(k => r[k] = clipVal(o[k])); return r; }
function clipVal(v) { if (Array.isArray(v)) return v.slice(0, 30).map(x => String(x).slice(0, 200)); if (typeof v === 'boolean') return v; return String(v == null ? '' : v).slice(0, 5000); }
function half(s) { return String(s == null ? '' : s).replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/　/g, ' '); }
function normId(s) { return half(s).trim().toUpperCase(); }
function mail(to, subject, body) { if (!to || QUIET) return; try { MailApp.sendEmail(to, subject, body); } catch (e) { } }
