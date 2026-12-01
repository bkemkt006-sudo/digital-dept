/**
 * 數位發展部 LINE 機器人（跟 Code.gs 放在同一個 Apps Script 專案）
 * 設定：「專案設定 → 指令碼屬性」新增 LINE_TOKEN＝Messaging API 的 Channel access token。
 * LINE Developers 的 Webhook URL 填這個專案的網頁應用程式網址（…/exec）。
 *
 * 同仁：傳「綁定 姓名或外號」綁定自己（每人最多 2 個 LINE，記在試算表「LINE綁定」分頁，刪列＝解除）；
 *       自己的申請每個狀態都通知，部門主管收部屬申請的核准、退回、結案。「查進度」看自己（和部屬）的申請。
 * 主管／數位發展部：不用 PIN，LINE 綁定的名字在 Code.gs 的 USERS 名單上，就能在 LINE 核准、退回、排程、改進度（電腦上的網頁管理頁仍用 PIN）。
 */
const LINE_API = 'https://api.line.me/v2/bot/';
const ACTIVE = ['已核准', '排程中', '進行中', '待驗收'];

/* ---------- LINE API ---------- */
function lineToken() { return PropertiesService.getScriptProperties().getProperty('LINE_TOKEN') || ''; }
function lineCall(path, payload) {
  const token = lineToken();
  if (!token) return false;
  try {
    const r = UrlFetchApp.fetch(LINE_API + path, {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + token }, payload: JSON.stringify(payload)
    });
    if (r.getResponseCode() === 200) return true;
    console.error('LINE ' + path + ' ' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 300));
    return false;
  } catch (e) { console.error('LINE ' + path + ' ' + (e.message || e)); return false; }
}
/* LIFF：驗證申請單送來的 LINE ID token，回傳 userId；驗不過回空字串。
   LINE Login 頻道的 Channel ID 放指令碼屬性 LINE_LOGIN_CHANNEL_ID */
function lineIdTokenUser(idToken) {
  const cid = PropertiesService.getScriptProperties().getProperty('LINE_LOGIN_CHANNEL_ID'), tok = String(idToken || '');
  if (!cid || !tok) return '';
  const hit = CacheService.getScriptCache().get(tokKey(tok));
  if (hit) return hit;
  try { const q = verifyReq(tok, cid); return verifiedSub(UrlFetchApp.fetch(q.url, q), tok); } catch (e) { console.error('LIFF 驗證 ' + (e.message || e)); return ''; }
}
function verifyReq(tok, cid) { return { url: 'https://api.line.me/oauth2/v2.1/verify', method: 'post', payload: { id_token: tok, client_id: cid }, muteHttpExceptions: true }; }
function tokKey(tok) { return 'tok:' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, tok)); }
/* 驗證通過就記到 token 過期（最多 10 分鐘）：同一次打開綁定頁，後面按綁定不用再驗一次 */
function verifiedSub(r, tok) {
  if (r.getResponseCode() !== 200) { console.error('LIFF 驗證 ' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 200)); return ''; }
  const j = JSON.parse(r.getContentText()), sub = /^U[0-9a-f]{32}$/.test(j.sub || '') ? j.sub : '';
  const ttl = Math.min(600, Math.floor((j.exp || 0) - Date.now() / 1000));
  if (sub && ttl > 30) CacheService.getScriptCache().put(tokKey(tok), sub, ttl);
  return sub;
}
/* 綁定頁一打開用：驗證身分和抓 LINE 名字同時送（LINE 名字先用 token 裡還沒驗證的 userId 抓，驗證通過且是同一人才採用） */
function lineIdentity(idToken) {
  const cid = PropertiesService.getScriptProperties().getProperty('LINE_LOGIN_CHANNEL_ID'), tok = String(idToken || '');
  let sub = '';
  try { const p = tok.split('.')[1] || ''; sub = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(p + '==='.slice((p.length + 3) % 4))).getDataAsString()).sub || ''; } catch (e) { }
  if (!cid || !/^U[0-9a-f]{32}$/.test(sub)) return { uid: lineIdTokenUser(tok), display: null };
  const hit = CacheService.getScriptCache().get(tokKey(tok)), prof = { url: LINE_API + 'profile/' + sub, headers: { Authorization: 'Bearer ' + lineToken() }, muteHttpExceptions: true };
  try {
    const rs = UrlFetchApp.fetchAll(hit ? [prof] : [verifyReq(tok, cid), prof]);
    const uid = hit || verifiedSub(rs[0], tok), p = rs[rs.length - 1];
    if (uid !== sub) return { uid: uid, display: null };
    return { uid: uid, display: p.getResponseCode() === 200 ? JSON.parse(p.getContentText()).displayName || '' : '' };
  } catch (e) { console.error('LIFF 驗證 ' + (e.message || e)); return { uid: '', display: null }; }
}
/* 在編輯器選這個函式按「執行」：檢查金鑰、順便完成連 LINE 的授權 */
function lineCheck() {
  const r = UrlFetchApp.fetch(LINE_API + 'info', { headers: { Authorization: 'Bearer ' + lineToken() }, muteHttpExceptions: true });
  console.log('LINE 金鑰檢查：' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 200));
}
function lineReply(token, msgs) { return lineCall('message/reply', { replyToken: token, messages: [].concat(msgs).slice(0, 5) }); }
function linePush(to, msgs) { return lineCall('message/push', { to: to, messages: [].concat(msgs).slice(0, 5) }); }

/* ---------- 訊息 ---------- */
function txt(t, quick) {
  const m = { type: 'text', text: String(t).slice(0, 4900) };
  if (quick) m.quickReply = { items: quick.map(q => ({ type: 'action', action: { type: 'message', label: q, text: q } })) };
  return m;
}
function buttons(text, actions) {
  return { type: 'template', altText: String(text).slice(0, 400), template: { type: 'buttons', text: String(text).slice(0, 160), actions: actions } };
}
function pb(label, data, shown) { return { type: 'postback', label: label, data: data, displayText: shown || label }; }
function picker(label, data, min, initial) {
  const d = min || Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Taipei', 'yyyy-MM-dd');
  return { type: 'datetimepicker', label: label, data: data, mode: 'date', initial: initial && initial > d ? initial : d, min: d };
}
function md(s) { return s ? String(s).slice(5).replace('-', '/') : '?'; }
function actionsFor(rec, me) {
  if (!me) return [];
  const id = rec.id, st = rec.status;
  if (me.role === 'approver' && st === '待主管審核') return [pb('核准', 'a=approve&id=' + id, '核准 ' + id), pb('退回', 'a=reject&id=' + id, '退回 ' + id)];
  if (me.role !== 'executor') return [];
  if (st === '已核准') return [pb('排程', 'a=plan&id=' + id, '排程 ' + id)];
  if (st === '排程中') return [pb('開始進行', 'a=status&s=進行中&id=' + id, id + ' 進行中'), pb('重新排程', 'a=plan&id=' + id, '排程 ' + id)];
  if (st === '進行中') return [pb('待驗收', 'a=status&s=待驗收&id=' + id, id + ' 待驗收')];
  if (st === '待驗收') return [pb('結案', 'a=status&s=已結案&id=' + id, id + ' 結案')];
  return [];
}
/* ---------- 進度卡片（Flex） ---------- */
const SITE = 'https://bkemkt006-sudo.github.io/digital-dept/';
const LIFF_ID = '2012887234-c3mLznzN';                 // 「看詳細」在 LINE 裡開查進度頁
const STEPS = ['送出', '審核', '排程', '進行', '驗收', '結案'];
const STEP_AT = { '待主管審核': 1, '已核准': 2, '排程中': 2, '進行中': 3, '待驗收': 4, '已結案': 5, '退回': 1 };
const TONE = {                                           // [底色, 字色]
  '待主管審核': ['#FAEEDA', '#633806'], '已核准': ['#E6F1FB', '#0C447C'], '排程中': ['#E1F5EE', '#085041'],
  '進行中': ['#EEEDFE', '#3C3489'], '待驗收': ['#FAECE7', '#712B13'], '已結案': ['#F1EFE8', '#444441'], '退回': ['#FCEBEB', '#791F1F']
};
function kv(k, v) {
  return { type: 'box', layout: 'baseline', spacing: 'sm', contents: [
    { type: 'text', text: k, size: 'sm', color: '#888780', flex: 2 },
    { type: 'text', text: String(v || '—'), size: 'sm', color: '#2C2C2A', wrap: true, flex: 5 }] };
}
function bubble(rec, me) {
  const s = rec.summary || {}, p = rec.plan, rv = rec.review, back = rec.status === '退回';
  const at = STEP_AT[rec.status] != null ? STEP_AT[rec.status] : 0, tone = TONE[rec.status] || TONE['已結案'];
  const on = back ? '#E24B4A' : '#1D9E75', onText = back ? '#A32D2D' : '#0F6E56';
  const rows = [];
  if (p && p.start) { rows.push(kv('排程', md(p.start) + '～' + md(p.end))); rows.push(kv('負責', p.owner)); }
  if (back && rv && rv.note) rows.push(kv('退回原因', rv.note));
  rows.push(kv('申請', (s.dept || '') + ' ' + (s.name || '')));
  const foot = actionsFor(rec, me).map((a, i) => ({ type: 'button', style: i ? 'secondary' : 'primary', color: i ? undefined : '#1D9E75', height: 'sm', action: a }));
  foot.push({ type: 'button', style: 'link', height: 'sm', action: { type: 'uri', label: '看詳細', uri: 'https://liff.line.me/' + LIFF_ID + '/track.html?id=' + encodeURIComponent(rec.id) } });
  return {
    type: 'bubble', size: 'kilo',
    header: { type: 'box', layout: 'horizontal', backgroundColor: tone[0], paddingAll: '12px', contents: [
      { type: 'text', text: rec.status, weight: 'bold', size: 'sm', color: tone[1], flex: 1 },
      { type: 'text', text: rec.id, size: 'xs', color: tone[1], align: 'end', gravity: 'center' }] },
    body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px', contents: [
      { type: 'text', text: s.title || '（無標題）', weight: 'bold', size: 'md', wrap: true, maxLines: 3 },
      { type: 'box', layout: 'horizontal', spacing: 'xs', margin: 'md', contents: STEPS.map((_, i) =>
        ({ type: 'box', layout: 'vertical', contents: [], height: '6px', cornerRadius: '3px', backgroundColor: i <= at ? on : '#D3D1C7', flex: 1 })) },
      { type: 'box', layout: 'horizontal', spacing: 'xs', contents: STEPS.map((t, i) =>
        ({ type: 'text', text: back && i === 1 ? '退回' : t, size: 'xxs', align: 'center', flex: 1, color: i === at ? onText : '#888780', weight: i === at ? 'bold' : 'regular' })) },
      { type: 'box', layout: 'vertical', spacing: 'xs', margin: 'md', contents: rows }] },
    footer: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '10px', contents: foot }
  };
}
function cardFor(rec, me, alt) {
  return { type: 'flex', altText: String(alt || (rec.id + ' ' + rec.status + '｜' + ((rec.summary || {}).title || ''))).slice(0, 400), contents: bubble(rec, me) };
}
function cards(list, me, alt) {
  return { type: 'flex', altText: String(alt).slice(0, 400), contents: { type: 'carousel', contents: list.slice(0, 10).map(r => bubble(r, me)) } };
}
/* 選單卡片：電腦版 LINE 沒有圖文選單，傳任何看不懂的字（或「選單」「說明」）、加好友都回這張（回覆不算額度） */
function helpMsg(me) {
  const btn = (label, action, main) => ({ type: 'button', style: main ? 'primary' : 'secondary', color: main ? '#1D9E75' : undefined, height: 'sm', flex: 1, action: Object.assign({ label: label }, action) });
  const row = (a, b) => ({ type: 'box', layout: 'horizontal', spacing: 'sm', contents: [a, b] });
  const body = [];
  if (me) body.push({ type: 'text', text: me.name + '・' + (me.role === 'approver' ? '主管權限' : '數位發展部權限'), size: 'sm', weight: 'bold', color: '#0F6E56' });
  body.push(row(btn('填申請單', { type: 'uri', uri: 'https://liff.line.me/' + LIFF_ID }, true), btn('查進度', { type: 'message', text: '查進度' })));
  body.push(row(btn('綁定通知', { type: 'uri', uri: 'https://liff.line.me/' + LIFF_ID + '/bind.html' }), btn('網頁查詢', { type: 'uri', uri: SITE + 'track.html' })));
  body.push({ type: 'text', text: '傳單號可直接查；傳「綁定 姓名或外號」也能綁定', size: 'xs', color: '#888780', wrap: true, margin: 'md' });
  return { type: 'flex', altText: '選單：填申請單、查進度、綁定通知、網頁查詢', contents: { type: 'bubble', size: 'kilo', body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px', contents: body } } };
}

/* ---------- 身分：不用 PIN，LINE 綁定的名字在主管名單（USERS）上就是主管／數位發展部 ---------- */
function staffOf(uid) {
  const n = nameOf(uid);
  return n ? USERS.find(u => u.name === n) || null : null;
}
function staffIds(role) {
  const names = USERS.filter(u => u.role === role).map(u => u.name);
  return bindRows().filter(b => names.indexOf(b.name) >= 0).map(b => b.uid);
}

/* ---------- 個人綁定：試算表「LINE綁定」（姓名｜LINE ID｜LINE 名稱｜綁定時間），刪列＝解除 ---------- */
const BIND_SHEET = 'LINE綁定', NICK_SHEET = '外號', MAX_DEVICES = 2;
function tab(name, head) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold'); sh.setFrozenRows(1); }
  return sh;
}
function bindTab() { return tab(BIND_SHEET, ['姓名', 'LINE ID', 'LINE 名稱', '綁定時間']); }
/* 在編輯器執行一次：建立「LINE綁定」「外號」分頁 */
function setupTabs() { bindTab(); tab(NICK_SHEET, ['外號', '姓名']); }
function bindRows() {
  const sh = bindTab(), n = sh.getLastRow() - 1;
  return n > 0 ? sh.getRange(2, 1, n, 2).getValues().map((r, i) => ({ name: String(r[0]).trim(), uid: String(r[1]).trim(), row: i + 2 })).filter(b => b.name && b.uid) : [];
}
function nameOf(uid) { const b = bindRows().find(x => x.uid === uid); return b ? b.name : ''; }
/* 組織圖姓名（從網站的 form.json 讀，快取 10 分鐘） */
function orgNames() {
  const cache = CacheService.getScriptCache(), hit = cache.get('org');
  if (hit) return JSON.parse(hit);
  const set = {};
  try {
    const c = JSON.parse(UrlFetchApp.fetch(SITE + 'form.json', { muteHttpExceptions: true }).getContentText());
    (c.departments || []).forEach(d => (d.members || []).concat([d.manager || '']).concat(Object.values(d.bosses || {})).forEach(n => { if (n) set[String(n).trim()] = 1; }));
  } catch (e) { console.error('讀組織圖 ' + (e.message || e)); }
  const names = Object.keys(set);
  if (names.length) cache.put('org', JSON.stringify(names), 600);
  return names;
}
/* 姓名、外號或名字（不含姓） → 姓名。順序：組織圖全名 → 「外號」分頁（外號｜姓名，英文不分大小寫） → 只打名字且組織圖上只有一個人叫這名字 */
function resolveName(input) {
  const q = half(input).replace(/\s+/g, '');
  if (!q) return '';
  const org = orgNames();
  if (org.indexOf(q) >= 0) return q;
  const sh = tab(NICK_SHEET, ['外號', '姓名']), n = sh.getLastRow() - 1;
  const hit = n > 0 ? sh.getRange(2, 1, n, 2).getValues().find(r => half(r[0]).replace(/\s+/g, '').toLowerCase() === q.toLowerCase() && String(r[1]).trim()) : null;
  if (hit) return String(hit[1]).trim();
  const same = sameGiven(q);
  return same.length === 1 ? same[0] : '';
}
function sameGiven(q) {
  const given = s => s.length === 3 ? s.slice(1) : s.length === 4 ? s.slice(2) : '';
  return orgNames().filter(x => given(x) === q);
}
function lineDisplayName(uid) {
  try {
    const r = UrlFetchApp.fetch(LINE_API + 'profile/' + uid, { headers: { Authorization: 'Bearer ' + lineToken() }, muteHttpExceptions: true });
    return r.getResponseCode() === 200 ? JSON.parse(r.getContentText()).displayName || '' : '';
  } catch (e) { return ''; }
}
/* 綁定：同一個 LINE 只能綁一個人；每人最多 MAX_DEVICES 個 LINE，滿了擋下 */
function bindPerson(uid, name, display) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const rows = bindRows(), mine = rows.find(b => b.uid === uid);
    if (mine) { if (mine.name === name) return { already: true }; throw new Error('這個 LINE 已綁定「' + mine.name + '」，要換人請先傳「解除綁定」'); }
    if (rows.filter(b => b.name === name).length >= MAX_DEVICES) throw new Error('「' + name + '」已綁滿 ' + MAX_DEVICES + ' 個 LINE，請先在其中一個傳「解除綁定」，或請數位發展部刪除');
    bindTab().appendRow([name, uid, display || '', Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Taipei', 'yyyy/MM/dd HH:mm')]);
    return { added: true };
  } finally { lock.releaseLock(); }
}
function unbindPerson(uid) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = bindTab(), rows = bindRows().filter(b => b.uid === uid).reverse();
    rows.forEach(b => sh.deleteRow(b.row));
    return rows.length;
  } finally { lock.releaseLock(); }
}
/* 綁定頁（bind.html，在 LINE 裡打開）：用 LINE 身分查目前綁定、綁定（只能選組織圖上的人）、解除 */
function webBind(req) {
  const id = req.action === 'whoami' ? lineIdentity(req.idToken) : { uid: lineIdTokenUser(req.idToken), display: null }, uid = id.uid;
  if (!uid) throw new Error('沒有取得 LINE 身分，請從 LINE 圖文選單的「綁定通知」打開');
  if (req.action === 'whoami') {
    const name = nameOf(uid), me = name ? USERS.find(u => u.name === name) || null : null;
    if (name) return { ok: true, name: name, guess: '', choices: [], role: me ? me.role : '' };   // 已綁定就不用猜
    const all = guessNames(id.display === null ? lineDisplayName(uid) : id.display);
    return { ok: true, name: '', guess: all.length === 1 ? all[0] : '', choices: all.length >= 2 && all.length <= 4 ? all : [], role: '' };
  }
  if (req.action === 'unbindLine') return { ok: true, removed: unbindPerson(uid) };
  if (req.action === 'lineAct') {                      // 主管在網頁填退回原因（不用在聊天室打字）
    const me = staffOf(uid);
    if (!me) throw new Error('只有主管、數位發展部可以退回');
    if (req.op !== 'reject') throw new Error('不支援的操作');
    CacheService.getScriptCache().remove('st:' + uid);    // 不再等聊天室的退回原因
    return update(me, { id: req.id, op: 'reject', payload: { note: req.note } });
  }
  if (req.action !== 'bindLine') throw new Error('不支援的操作');
  const name = String(req.name || '').trim();
  if (knownNames().indexOf(name) < 0) throw new Error('請從名單選擇姓名');
  const r = bindPerson(uid, name, lineDisplayName(uid)), me = staffOf(uid);
  return { ok: true, name: name, already: !!r.already, role: me ? me.role : '' };
}
/* 「外號」分頁：[[外號, 姓名]]（外號已轉半形、去頭尾空白） */
function nickRows() {
  const sh = tab(NICK_SHEET, ['外號', '姓名']), n = sh.getLastRow() - 1;
  return n > 0 ? sh.getRange(2, 1, n, 2).getValues().map(r => [half(r[0]).trim(), String(r[1]).trim()]).filter(r => r[0] && r[1]) : [];
}
/* 綁定頁可選的姓名：組織圖 + 外號分頁上的人（董事長、總經理等不在組織圖的） */
function knownNames() {
  const a = orgNames().slice();
  nickRows().forEach(r => { if (a.indexOf(r[1]) < 0) a.push(r[1]); });
  return a;
}
/* LINE 名字 → 猜是誰：名字裡有組織圖全名最準；沒有全名才看外號（英文要整個字對上）和不含姓的名字。猜到不只一個人就不猜 */
function guessName(display) { const a = guessNames(display); return a.length === 1 ? a[0] : ''; }
/* 同上，回傳所有可能的人；只有撞名的名字（例如只寫「建宏」）時列出同名的人讓他選 */
function guessNames(display) {
  const low = half(display).replace(/\s+/g, ' ').trim().toLowerCase(), flat = low.replace(/ /g, '');
  if (!flat) return [];
  const org = orgNames(), uniq = a => a.filter((x, i) => a.indexOf(x) === i);
  const full = org.filter(n => flat.indexOf(n.toLowerCase()) >= 0);
  if (full.length) return uniq(full);
  const hits = [], esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  nickRows().forEach(r => {
    const k = r[0].replace(/\s+/g, ' ').toLowerCase(), kf = k.replace(/ /g, '');
    if (kf === flat) hits.push(r[1]);
    else if (/^[a-z0-9 .'-]+$/.test(k)) { if (new RegExp('(^|[^a-z])' + esc(k) + '([^a-z]|$)').test(low)) hits.push(r[1]); }
    else if (kf.length >= 2 && flat.indexOf(kf) >= 0) hits.push(r[1]);
  });
  const given = s => s.length === 3 ? s.slice(1) : s.length === 4 ? s.slice(2) : '';
  org.forEach(n => { const g = given(n); if (g && flat.indexOf(g) >= 0 && org.filter(x => given(x) === g).length === 1) hits.push(n); });
  if (hits.length) return uniq(hits);
  return uniq(org.filter(n => { const g = given(n); return g && flat.indexOf(g) >= 0; }));
}

/* ---------- 收訊息 ---------- */
function lineWebhook(body) {
  (body.events || []).forEach(ev => {
    try { lineEvent(ev); }
    catch (err) { if (ev.replyToken) lineReply(ev.replyToken, txt(String(err.message || err))); }
  });
}
function lineEvent(ev) {
  const src = ev.source || {}, uid = src.userId;
  if (!uid || src.type !== 'user') return;            // 只處理一對一聊天
  if (ev.type === 'follow') return lineReply(ev.replyToken, helpMsg(staffOf(uid)));
  if (ev.type === 'postback') return onPostback(ev, uid);
  if (ev.type === 'message' && ev.message && ev.message.type === 'text') return onText(ev, uid, ev.message.text);
}

function onText(ev, uid, raw) {
  const t = half(raw).trim(), T = t.toUpperCase();
  const cache = CacheService.getScriptCache();
  const st = JSON.parse(cache.get('st:' + uid) || 'null');
  if (st && st.op === 'bind') {                        // 按了「綁定通知」，正在等名字；傳的是其他指令就照指令處理
    cache.remove('st:' + uid);
    if (t === '取消') return lineReply(ev.replyToken, txt('已取消。'));
    if (!/^(查進度|進度|我的申請|待辦|解除綁定|登出|說明|選單)$/.test(t) && !/^(綁定|登入)/.test(t) && !/^[A-Z]{1,6}\d{4}-\d{3,}$/.test(T)) return bindByName(ev, uid, t, true);
  }
  if (st && st.op === 'reject') {                      // 正在等退回原因
    cache.remove('st:' + uid);
    if (t === '取消') return lineReply(ev.replyToken, txt('已取消。'));
    return act(ev, uid, st.id, 'reject', { note: t });
  }
  let m;
  if (t === '解除綁定') return lineReply(ev.replyToken, txt(unbindPerson(uid) ? '已解除綁定。' : '這個 LINE 沒有綁定。'));
  if ((m = t.match(/^綁定\s*(.*)$/))) return bindByName(ev, uid, m[1]);
  if ((m = T.match(/^(?:查詢?)?\s*([A-Z]{1,6}\d{4}-\d{3,})$/))) return showOne(ev, uid, m[1]);
  if (/^(查進度|進度|我的申請|待辦)$/.test(t)) return showList(ev, uid);
  return lineReply(ev.replyToken, helpMsg(staffOf(uid)));
}

function onPostback(ev, uid) {
  const q = {};
  String(ev.postback.data || '').split('&').forEach(kv => { const i = kv.indexOf('='); if (i > 0) q[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); });
  const me = staffOf(uid);
  if (!me) return lineReply(ev.replyToken, txt('只有主管、數位發展部可以操作。'));
  const cache = CacheService.getScriptCache(), id = q.id, date = (ev.postback.params || {}).date;
  switch (q.a) {
    case 'approve': return act(ev, uid, id, 'approve', {});
    case 'reject':
      update(me, { id: id, op: 'reject', payload: { note: '檢查' } }, true);   // 先確認能退回
      cache.put('st:' + uid, JSON.stringify({ op: 'reject', id: id }), 600);
      {                                                 // 常用原因點一下；其他原因開查進度頁在網頁上填，不用在聊天室打字
        const m = txt('選擇 ' + id + ' 的退回原因');
        m.quickReply = { items: ['資料不足', '請先跟部門主管確認', '不在處理範圍'].map(r => ({ type: 'action', action: { type: 'message', label: r, text: r } }))
          .concat([{ type: 'action', action: { type: 'uri', label: '其他原因', uri: 'https://liff.line.me/' + LIFF_ID + '/track.html?id=' + encodeURIComponent(id) + '&act=reject' } },
                   { type: 'action', action: { type: 'message', label: '取消', text: '取消' } }]) };
        return lineReply(ev.replyToken, m);
      }
    case 'plan': {
      const fr = schedule().earliest;                    // 日期選單預設跳到最快空檔
      return lineReply(ev.replyToken, buttons(id + ' 排程：選開始日（最快空檔 ' + md(fr) + '）', [picker('開始日', 'a=pstart&id=' + id, null, fr)]));
    }
    case 'pstart':
      cache.put('pl:' + uid, JSON.stringify({ id: id, start: date }), 600);
      return lineReply(ev.replyToken, buttons(id + ' 開始日 ' + md(date) + '，選結束日', [picker('結束日', 'a=pend&id=' + id, date)]));
    case 'pend': {
      const pl = JSON.parse(cache.get('pl:' + uid) || 'null');
      if (!pl || pl.id !== id) return lineReply(ev.replyToken, txt('逾時了，請重新按「排程」。'));
      if (date < pl.start) return lineReply(ev.replyToken, txt('結束日不能早於開始日，請重新按「排程」。'));
      cache.remove('pl:' + uid);
      return act(ev, uid, id, 'plan', { owner: me.name, start: pl.start, end: date });
    }
    case 'status': return act(ev, uid, id, 'status', { status: q.s });
  }
}

/* 先檢查、回覆成功才寫入：偽造的事件沒有有效的回覆權杖，回覆失敗就不執行 */
function act(ev, uid, id, op, payload) {
  const me = staffOf(uid);
  if (!me) return lineReply(ev.replyToken, txt('只有主管、數位發展部可以操作。'));
  const req = { id: id, op: op, payload: payload };
  const pre = update(me, req, true).item;
  const done = { approve: '已核准', reject: '已退回', plan: '已排程 ' + md(payload.start) + '～' + md(payload.end), status: '已改為「' + payload.status + '」' }[op];
  if (!lineReply(ev.replyToken, txt(pre.id + ' ' + done))) return;
  try { update(me, req); } catch (err) { linePush(uid, txt(id + ' 沒有完成：' + (err.message || err))); }
}

/* asked＝這次的訊息是回答「請輸入名字」的；找不到就再問一次 */
function bindByName(ev, uid, input, asked) {
  const cache = CacheService.getScriptCache(), wait = () => cache.put('st:' + uid, JSON.stringify({ op: 'bind' }), 600);
  if (!String(input).trim()) {                          // 按「綁定通知」或只傳「綁定」
    const who = nameOf(uid);
    if (who) return lineReply(ev.replyToken, txt('這個 LINE 已綁定「' + who + '」，要換人請先傳「解除綁定」。', ['查進度']));
    wait();
    return lineReply(ev.replyToken, txt('請輸入名字'));
  }
  const name = resolveName(input);
  if (!name) {
    const q = half(input).replace(/\s+/g, ''), many = sameGiven(q);
    if (many.length > 1) {                              // 撞名：問是哪位，附全名按鈕直接綁
      const m = txt('你是哪位' + q + '阿？');
      m.quickReply = { items: many.slice(0, 13).map(n => ({ type: 'action', action: { type: 'message', label: n, text: '綁定 ' + n } })) };
      return lineReply(ev.replyToken, m);
    }
    if (asked) { wait(); return lineReply(ev.replyToken, txt('找不到「' + String(input).trim() + '」，請再輸入一次名字（傳「取消」放棄）')); }
    return lineReply(ev.replyToken, txt('找不到「' + String(input).trim() + '」，請傳組織圖上的姓名或登記過的外號。'));
  }
  const r = bindPerson(uid, name, lineDisplayName(uid));
  lineReply(ev.replyToken, txt((r.already ? '已經綁定過了：' : '已綁定：') + name + '。你的申請有進度會通知你。', ['查進度']));
}

/* 看得到這張單：主管／數位發展部，或綁定的人是申請人本人、申請人的部門主管 */
function canSee(rec, me, who) {
  const s = rec.summary || {};
  return !!(me || (who && (who === s.name || who === s.manager)));
}

function showOne(ev, uid, id) {
  const sh = sheet(), r = findRow(sh, id);
  const rec = r ? JSON.parse(sh.getRange(r, COLS.length).getValue()) : null;
  const me = staffOf(uid);
  if (!rec || !canSee(rec, me, nameOf(uid))) return lineReply(ev.replyToken, txt('查不到，或這張不是你（或部屬）的申請。'));
  lineReply(ev.replyToken, cardFor(rec, me));
}

function showList(ev, uid) {
  const me = staffOf(uid), who = nameOf(uid), items = readAll(), msgs = [];
  if (me) {
    const todo = items.filter(x => me.role === 'approver' ? x.status === '待主管審核' : ACTIVE.indexOf(x.status) >= 0).slice(0, 10);
    msgs.push(todo.length ? cards(todo, me, '待辦 ' + todo.length + ' 張') : txt('目前沒有待辦。'));
  }
  if (who) {
    const mine = items.filter(x => (x.summary || {}).name === who).slice(0, 10);
    const team = items.filter(x => (x.summary || {}).manager === who && (x.summary || {}).name !== who).slice(0, 10);
    if (mine.length) msgs.push(cards(mine, null, '你的申請 ' + mine.length + ' 張'));
    if (team.length) msgs.push(cards(team, null, '部屬的申請 ' + team.length + ' 張'));
    if (!mine.length && !team.length && !me) msgs.push(txt('目前沒有你的申請。'));
  } else if (!me) msgs.push(txt('還沒綁定。傳「綁定 你的姓名或外號」，例如：綁定 王小明'));
  lineReply(ev.replyToken, msgs);
}

/* ---------- 主動通知（由 Code.gs 的 submit／update 呼叫） ----------
   申請人本人：每個狀態；部門主管：核准、退回、結案；審核主管、數位發展部：待辦。actor＝做這個動作的人，不通知自己 */
function lineNotify(rec, op, actor) {
  if (QUIET || !lineToken()) return;
  const s = rec.summary || {}, head = rec.id + '｜' + (s.title || '');
  const rows = bindRows().filter(b => b.name !== actor);
  const own = rows.filter(b => b.name === s.name).map(b => b.uid);
  const boss = s.manager && s.manager !== s.name ? rows.filter(b => b.name === s.manager).map(b => b.uid).filter(u => own.indexOf(u) < 0) : [];
  const send = (list, t) => list.forEach(u => linePush(u, cardFor(rec, null, t)));
  const toRole = role => { const me = USERS.find(u => u.role === role); staffIds(role).forEach(u => linePush(u, cardFor(rec, me))); };
  switch (op) {
    case 'submit': toRole('approver'); break;
    case 'approve': { const t = head + '\n主管已核准，等待排程。'; send(own, t); send(boss, t); toRole('executor'); break; }
    case 'reject': { const t = head + '\n已退回：' + ((rec.review || {}).note || ''); send(own, t); send(boss, t); break; }
    case 'plan': send(own, head + '\n已排程：' + md(rec.plan.start) + '～' + md(rec.plan.end) + '（' + rec.plan.owner + '）'); break;
    case 'status': { const t = head + '\n狀態：' + rec.status; send(own, t); if (rec.status === '已結案') send(boss, t); break; }
  }
}
