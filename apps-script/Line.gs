/**
 * 數位發展部 LINE 機器人（跟 Code.gs 放在同一個 Apps Script 專案）
 * 設定：「專案設定 → 指令碼屬性」新增 LINE_TOKEN＝Messaging API 的 Channel access token。
 * LINE Developers 的 Webhook URL 填這個專案的網頁應用程式網址（…/exec）。
 *
 * 同仁：傳「綁定 單號 驗證碼」收這張申請的通知；「查進度」看自己綁定的申請。
 * 主管／數位發展部：傳「登入 PIN碼」綁定身分，之後可在 LINE 核准、退回、排程、改進度。
 */
const LINE_API = 'https://api.line.me/v2/bot/';
const STAFF_KEY = 'line:';            // 指令碼屬性 line:<userId> → {name}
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
  const cid = PropertiesService.getScriptProperties().getProperty('LINE_LOGIN_CHANNEL_ID');
  if (!cid || !idToken) return '';
  try {
    const r = UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/verify', { method: 'post', payload: { id_token: String(idToken), client_id: cid }, muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) { console.error('LIFF 驗證 ' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 200)); return ''; }
    const sub = JSON.parse(r.getContentText()).sub || '';
    return /^U[0-9a-f]{32}$/.test(sub) ? sub : '';
  } catch (e) { console.error('LIFF 驗證 ' + (e.message || e)); return ''; }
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
function helpMsg(me) {
  return me
    ? txt(me.name + '（' + (me.role === 'approver' ? '主管' : '數位發展部') + '）\n查進度：看待辦\n傳單號：看那張單\n登出：解除綁定', ['查進度'])
    : txt('查進度：看你綁定的申請\n綁定 單號 驗證碼：收那張申請的通知（驗證碼在送出後的畫面上）\n傳單號：看那張單', ['查進度']);
}

/* ---------- 身分 ---------- */
function staffOf(uid) {
  let b = null;
  try { b = JSON.parse(PropertiesService.getScriptProperties().getProperty(STAFF_KEY + uid) || 'null'); } catch (e) { }
  return b ? USERS.find(u => u.name === b.name) || null : null;
}
function staffIds(role) {
  const p = PropertiesService.getScriptProperties().getProperties();
  return Object.keys(p).filter(k => k.indexOf(STAFF_KEY) === 0).filter(k => {
    try { const u = USERS.find(x => x.name === JSON.parse(p[k]).name); return u && u.role === role; } catch (e) { return false; }
  }).map(k => k.slice(STAFF_KEY.length));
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
  if (st && st.op === 'reject') {                      // 正在等退回原因
    cache.remove('st:' + uid);
    if (t === '取消') return lineReply(ev.replyToken, txt('已取消。'));
    return act(ev, uid, st.id, 'reject', { note: t });
  }
  let m;
  if ((m = t.match(/^登入\s*(\S+)$/))) return bindStaff(ev, uid, m[1]);
  if (t === '登出') { PropertiesService.getScriptProperties().deleteProperty(STAFF_KEY + uid); return lineReply(ev.replyToken, txt('已登出。')); }
  if ((m = T.match(/^(?:綁定)?\s*([A-Z]{1,6}\d{4}-\d{3,})\s+([A-Z0-9]{4,8})$/))) return bindWatch(ev, uid, m[1], m[2]);
  if ((m = T.match(/^(?:查詢?)?\s*([A-Z]{1,6}\d{4}-\d{3,})$/))) return showOne(ev, uid, m[1]);
  if (/^(查進度|進度|我的申請|待辦)$/.test(t)) return showList(ev, uid);
  return lineReply(ev.replyToken, helpMsg(staffOf(uid)));
}

function onPostback(ev, uid) {
  const q = {};
  String(ev.postback.data || '').split('&').forEach(kv => { const i = kv.indexOf('='); if (i > 0) q[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); });
  const me = staffOf(uid);
  if (!me) return lineReply(ev.replyToken, txt('請先傳「登入 PIN碼」綁定身分。'));
  const cache = CacheService.getScriptCache(), id = q.id, date = (ev.postback.params || {}).date;
  switch (q.a) {
    case 'approve': return act(ev, uid, id, 'approve', {});
    case 'reject':
      update(me, { id: id, op: 'reject', payload: { note: '檢查' } }, true);   // 先確認能退回
      cache.put('st:' + uid, JSON.stringify({ op: 'reject', id: id }), 600);
      return lineReply(ev.replyToken, txt('請輸入 ' + id + ' 的退回原因（傳「取消」放棄）：'));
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
  if (!me) return lineReply(ev.replyToken, txt('請先傳「登入 PIN碼」綁定身分。'));
  const req = { id: id, op: op, payload: payload };
  const pre = update(me, req, true).item;
  const done = { approve: '已核准', reject: '已退回', plan: '已排程 ' + md(payload.start) + '～' + md(payload.end), status: '已改為「' + payload.status + '」' }[op];
  if (!lineReply(ev.replyToken, txt(pre.id + ' ' + done))) return;
  try { update(me, req); } catch (err) { linePush(uid, txt(id + ' 沒有完成：' + (err.message || err))); }
}

function bindStaff(ev, uid, pin) {
  const me = auth(pin);
  PropertiesService.getScriptProperties().setProperty(STAFF_KEY + uid, JSON.stringify({ name: me.name, at: new Date().toISOString() }));
  lineReply(ev.replyToken, txt('已綁定：' + me.name + '。請把剛剛含 PIN 碼的訊息收回。', ['查進度']));
}

function bindWatch(ev, uid, id, code) {
  const cache = CacheService.getScriptCache(), fails = +(cache.get('bf:' + uid) || 0);
  if (fails >= 10) throw new Error('嘗試太多次，請 10 分鐘後再試');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  let rec;
  try {
    const sh = sheet(), r = findRow(sh, id);
    rec = r ? JSON.parse(sh.getRange(r, COLS.length).getValue()) : null;
    if (!rec || !rec.code || rec.code !== code) { cache.put('bf:' + uid, String(fails + 1), 600); throw new Error('單號或驗證碼不對'); }
    rec.watchers = rec.watchers || [];
    if (rec.watchers.indexOf(uid) < 0 && rec.watchers.length < 20) { rec.watchers.push(uid); sh.getRange(r, COLS.length).setValue(JSON.stringify(rec)); }
  } finally { lock.releaseLock(); }
  lineReply(ev.replyToken, [txt('已綁定，狀態有變會通知你。'), cardFor(rec, null)]);
}

function showOne(ev, uid, id) {
  const sh = sheet(), r = findRow(sh, id);
  const rec = r ? JSON.parse(sh.getRange(r, COLS.length).getValue()) : null;
  const me = staffOf(uid);
  if (!rec || (!me && (rec.watchers || []).indexOf(uid) < 0)) return lineReply(ev.replyToken, txt('查不到。請傳「綁定 單號 驗證碼」。'));
  lineReply(ev.replyToken, cardFor(rec, me));
}

function showList(ev, uid) {
  const me = staffOf(uid), items = readAll(), msgs = [];
  if (me) {
    const todo = items.filter(x => me.role === 'approver' ? x.status === '待主管審核' : ACTIVE.indexOf(x.status) >= 0).slice(0, 10);
    msgs.push(todo.length ? cards(todo, me, '待辦 ' + todo.length + ' 張') : txt('目前沒有待辦。'));
  }
  const mine = items.filter(x => (x.watchers || []).indexOf(uid) >= 0).slice(0, 10);
  if (mine.length) msgs.push(cards(mine, null, '你的申請 ' + mine.length + ' 張'));
  else if (!me) msgs.push(txt('還沒有綁定的申請。送出申請後按「用 LINE 收通知」，或傳「綁定 單號 驗證碼」。'));
  lineReply(ev.replyToken, msgs);
}

/* ---------- 主動通知（由 Code.gs 的 submit／update 呼叫） ---------- */
function lineNotify(rec, op) {
  if (QUIET || !lineToken()) return;
  const head = rec.id + '｜' + ((rec.summary || {}).title || '');
  const toWatchers = t => (rec.watchers || []).forEach(u => linePush(u, cardFor(rec, null, t)));
  const toRole = role => { const me = USERS.find(u => u.role === role); staffIds(role).forEach(u => linePush(u, cardFor(rec, me))); };
  switch (op) {
    case 'submit': toRole('approver'); break;
    case 'approve': toWatchers(head + '\n主管已核准，等待排程。'); toRole('executor'); break;
    case 'reject': toWatchers(head + '\n已退回：' + ((rec.review || {}).note || '')); break;
    case 'plan': toWatchers(head + '\n已排程：' + md(rec.plan.start) + '～' + md(rec.plan.end) + '（' + rec.plan.owner + '）'); break;
    case 'status': toWatchers(head + '\n狀態：' + rec.status); break;
  }
}
