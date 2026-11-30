/**
 * 數位發展部 需求申請單 後端（Google Apps Script）
 * 資料存在這份試算表的「需求」工作表。設定方式見 admin.html「需求統整」頁的說明。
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
const COLS = ['單號', '送出時間', '狀態', '部門', '申請人', '部門主管', '需求類型', '優先等級', '需求標題', '期望完成日', '負責人', '排程開始', '排程結束', '更新時間', '資料'];
const FLOW = ['待主管審核', '已核准', '排程中', '進行中', '待驗收', '已結案', '退回'];
const EXEC_STATUS = ['排程中', '進行中', '待驗收', '已結案'];

function doGet() { return out({ ok: true, service: 'dd-requests' }); }

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return out({ ok: false, error: '格式錯誤' }); }
  try {
    if (req.action === 'submit') return out(submit(req));
    const me = auth(req.pin);
    if (req.action === 'login') return out({ ok: true, name: me.name, role: me.role });
    if (req.action === 'list') return out({ ok: true, items: readAll(), me: { name: me.name, role: me.role } });
    if (req.action === 'update') return out(update(me, req));
    return out({ ok: false, error: '未知的動作' });
  } catch (err) {
    return out({ ok: false, error: String(err.message || err) });
  }
}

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
  const d = req.data || {};
  const s = d.summary || {};
  if (!s.title || !s.name || !s.dept) throw new Error('缺少必填資料');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = sheet();
    const now = new Date();
    const tz = Session.getScriptTimeZone() || 'Asia/Taipei';
    const prefix = String(req.prefix || 'DD').replace(/[^A-Za-z0-9]/g, '').slice(0, 6) || 'DD';
    const ym = Utilities.formatDate(now, tz, 'yyMM');
    const ids = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(r => String(r[0])) : [];
    const head = prefix + ym + '-';
    const n = ids.filter(x => x.indexOf(head) === 0).length + 1;
    const id = head + String(n).padStart(3, '0');
    const rec = {
      id: id, created: now.toISOString(), updated: now.toISOString(), status: '待主管審核',
      summary: clip(s), fields: (d.fields || []).slice(0, 80).map(f => ({ id: String(f.id).slice(0, 40), label: String(f.label).slice(0, 120), value: clipVal(f.value), long: !!f.long })),
      review: null, plan: null, log: [{ at: now.toISOString(), by: s.name, action: '送出申請' }]
    };
    sh.appendRow(row(rec));
    mail(NOTIFY.approver, '【待審核】' + id + ' ' + s.title, s.dept + ' ' + s.name + ' 提出需求：' + s.title + '\n優先等級：' + (s.pri || '') + '\n請到後台審核。');
    return { ok: true, id: id };
  } finally { lock.releaseLock(); }
}

/* ---------- 更新（主管、數位發展部） ---------- */
function update(me, req) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = sheet();
    const r = findRow(sh, req.id);
    if (!r) throw new Error('找不到這張單');
    const rec = JSON.parse(sh.getRange(r, COLS.length).getValue());
    const p = req.payload || {};
    const now = new Date().toISOString();
    const note = String(p.note || '').slice(0, 2000);
    const log = (action) => rec.log.push({ at: now, by: me.name, action: action, note: note || undefined });

    switch (req.op) {
      case 'approve':
        if (me.role !== 'approver') throw new Error('只有主管可以核准');
        if (rec.status !== '待主管審核') throw new Error('這張單不是待審核狀態');
        rec.status = '已核准'; rec.review = { by: me.name, at: now, result: '核准', note: note };
        if (p.pri) rec.summary.pri = String(p.pri).slice(0, 20);
        log('核准' + (p.pri ? '（優先等級：' + rec.summary.pri + '）' : ''));
        mail(NOTIFY.executor, '【已核准】' + rec.id + ' ' + rec.summary.title, me.name + ' 已核准，請排程。' + (note ? '\n備註：' + note : ''));
        break;
      case 'reject':
        if (me.role !== 'approver') throw new Error('只有主管可以退回');
        if (rec.status !== '待主管審核') throw new Error('這張單不是待審核狀態');
        if (!note) throw new Error('請填寫退回原因');
        rec.status = '退回'; rec.review = { by: me.name, at: now, result: '退回', note: note };
        log('退回');
        break;
      case 'plan':
        if (me.role !== 'executor') throw new Error('只有數位發展部可以排程');
        if (['待主管審核', '退回'].indexOf(rec.status) >= 0) throw new Error('主管核准後才能排程');
        rec.plan = { owner: String(p.owner || me.name).slice(0, 40), hours: String(p.hours || '').slice(0, 20), start: String(p.start || '').slice(0, 10), end: String(p.end || '').slice(0, 10) };
        if (rec.status === '已核准') rec.status = '排程中';
        log('排程 ' + (rec.plan.start || '?') + '～' + (rec.plan.end || '?') + '，負責人 ' + rec.plan.owner);
        break;
      case 'status':
        if (me.role !== 'executor') throw new Error('只有數位發展部可以改進度');
        if (['待主管審核', '退回'].indexOf(rec.status) >= 0) throw new Error('主管核准後才能執行');
        if (EXEC_STATUS.indexOf(p.status) < 0) throw new Error('狀態不正確');
        rec.status = p.status; log('狀態改為「' + p.status + '」');
        break;
      case 'comment':
        if (!note) throw new Error('請輸入內容');
        log('留言');
        break;
      default: throw new Error('未知的操作');
    }
    rec.updated = now;
    sh.getRange(r, 1, 1, COLS.length).setValues([row(rec)]);
    return { ok: true, item: rec };
  } finally { lock.releaseLock(); }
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
function mail(to, subject, body) { if (!to) return; try { MailApp.sendEmail(to, subject, body); } catch (e) { } }
