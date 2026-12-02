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
    if (r.getResponseCode() >= 200 && r.getResponseCode() < 300) return true;   // 載入中動畫回 202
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
/* 在編輯器選這個函式按「執行」：用 LINE 的格式檢查 API 驗證各種卡片（不會真的發送、不算額度） */
function lineValidate() {
  const ex = USERS.find(u => u.role === 'executor'), id = 'DD0000-000';
  const rec = { id: id, status: '待主管審核', chain: ['高苗琳', approverName()], stage: 0, summary: { title: '格式檢查', dept: '影音設計部', name: '邱昱華', manager: '高苗琳', type: '其他', pri: '一般', due: '2026-12-20' }, plan: null, review: null,
    fields: [{ id: 'now', label: '現況與問題', value: '格式檢查用的現況說明' }, { id: 'want', label: '期望結果', value: '格式檢查用的期望結果' }] };
  const samples = {
    選單: helpMsg({ who: ex.name, me: ex }),
    待審核卡: withSender(cardFor(rec, { who: '高苗琳', me: null }), SENDER.approver),
    數位主管審核卡: withSender(cardFor(Object.assign({}, rec, { stage: 1 }), { who: approverName(), me: USERS.find(u => u.role === 'approver') }), SENDER.approver),
    進行中卡: cardFor(Object.assign({}, rec, { status: '進行中', stage: 2, plan: { owner: ex.name, start: '2026-12-04', end: '2026-12-09' },
      files: [{ name: 'a.png' }, { name: 'b.xlsx' }], filesUrl: 'https://drive.google.com/drive/folders/example' }), { who: ex.name, me: ex }),
    退回卡: withSender(cardFor(Object.assign({}, rec, { status: '退回', rejectAt: 0, review: { note: '資料不足' } }), null, id + '\n已退回'), SENDER.alert),
    清單: cards([rec, rec], { who: '高苗琳', me: null }, '待你審核 2 張'),
    排程卡: planCard(id, '1/2', '請選擇開始日期', '最快空檔', '12/05（五）', picker('選擇開始日', 'a=pstart&id=' + id)),
    退回原因卡: rejectCard(id),
    回覆小卡: noticeCard('ok', id + ' 已核准', '已轉給 數位發展部主管 審核', [QR_PROGRESS()], SENDER.approver),
    使用說明: guideMsg(),
    排程空檔: scheduleCard(),
    約面談卡: meetPickCard(Object.assign({}, rec, { status: '已核准' })),
    約面談選時間卡: meetTimeCard(Object.assign({}, rec, { status: '已核准' }), '2026-12-04'),
    面談邀請: meetCard(Object.assign({}, rec, { status: '已核准', meet: { at: '2026-12-04T14:00', ok: false, ask: false } }))
  };
  const bad = [];
  Object.keys(samples).forEach(k => {
    const r = UrlFetchApp.fetch(LINE_API + 'message/validate/push', { method: 'post', contentType: 'application/json', headers: { Authorization: 'Bearer ' + lineToken() },
      payload: JSON.stringify({ messages: [samples[k]] }), muteHttpExceptions: true });
    const ok = r.getResponseCode() === 200;
    console.log((ok ? '✓ ' : '✗ ') + k + (ok ? '' : ' ' + r.getContentText().slice(0, 600)));
    if (!ok) bad.push(k);
  });
  console.log(bad.length ? '格式不對：' + bad.join('、') : '全部格式正確');
}
function lineReply(token, msgs) { return lineCall('message/reply', { replyToken: token, messages: [].concat(msgs).slice(0, 5) }); }
function linePush(to, msgs) { return lineCall('message/push', { to: to, messages: [].concat(msgs).slice(0, 5) }); }

/* ---------- 訊息 ---------- */
function txt(t, quick) {
  const m = { type: 'text', text: String(t).slice(0, 4900) };
  if (quick) m.quickReply = { items: quick.map(q => ({ type: 'action', action: { type: 'message', label: q, text: q } })) };
  return m;
}
function pb(label, data, shown) { return { type: 'postback', label: label, data: data, displayText: shown || label }; }
function picker(label, data, min, initial) {
  const d = min || Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Taipei', 'yyyy-MM-dd');
  return { type: 'datetimepicker', label: label, data: data, mode: 'date', initial: initial && initial > d ? initial : d, min: d };
}
function md(s) { return s ? String(s).slice(5).replace('-', '/') : '?'; }
/* 卡片上的按鈕：v＝看卡片的人 { me: USERS 裡的身分, who: 綁定的名字 }。待審核只給輪到的那一關 */
function actionsFor(rec, v) {
  const me = v && v.me, who = v && v.who, id = rec.id, st = rec.status;
  if (st === '待主管審核') return who && who === reviewerOf(rec) ? [pb('核准', 'a=approve&id=' + id, '核准 ' + id), pb('退回', 'a=reject&id=' + id, '退回 ' + id)] : [];
  const m = rec.meet && rec.meet.at ? rec.meet : null;
  if (m && !m.ok && !m.ask && who && who === (rec.summary || {}).name && st !== '已結案')   // 申請人回覆面談時間
    return [pb('可以', 'a=mok&id=' + id, '面談時間可以'), pb('換時間', 'a=mchg&id=' + id, '面談要換時間')];
  if (!me || me.role !== 'executor') return [];
  const meetBtn = pb(m ? '改面談時間' : '約面談', 'a=meet&id=' + id, '約面談 ' + id);
  if (st === '已核准') return [pb('排程', 'a=plan&id=' + id, '排程 ' + id), meetBtn];
  if (st === '排程中') return [pb('開始進行', 'a=status&s=進行中&id=' + id, id + ' 進行中'), pb('重新排程', 'a=plan&id=' + id, '排程 ' + id), meetBtn];
  const redo = m && m.ask ? [meetBtn] : [];             // 申請人要換面談時間時，後面的狀態也給「改面談時間」
  if (st === '進行中') return [pb('待驗收', 'a=status&s=待驗收&id=' + id, id + ' 待驗收')].concat(redo);
  if (st === '待驗收') return [pb('結案', 'a=status&s=已結案&id=' + id, id + ' 結案')].concat(redo);
  return [];
}
/* ---------- 卡片樣式（設計規格：design/LINE全套個性設計規格.md） ---------- */
const SITE = 'https://bkemkt006-sudo.github.io/digital-dept/';
const LIFF_ID = '2012887234-c3mLznzN';                 // 「看詳細」在 LINE 裡開查進度頁
const DESIGN = SITE + 'design/';
const QR_ICON = {};                                      // 快速回覆小圖示
['progress', 'bind', 'missing', 'manager', 'scope', 'edit', 'person', 'cancel'].forEach(k => { QR_ICON[k] = DESIGN + 'line-icons/qr-' + k + '.png'; });
const SENDER = {                                         // 依情境換發送者名稱和頭像
  approver: { name: 'BKE 審核提醒', iconUrl: DESIGN + 'line-icons/sender-approver.png' },
  schedule: { name: 'BKE 排程進度', iconUrl: DESIGN + 'line-icons/sender-schedule.png' },
  alert: { name: 'BKE 退回通知', iconUrl: DESIGN + 'line-icons/sender-alert.png' }
};
// [標題底, 標題字, 頂條, 進度條, 進度字]
const TONE = {
  '待主管審核': ['#ECFDF3', '#166534', '#22C55E', '#22C55E', '#166534'],
  '已核准': ['#ECFDF3', '#166534', '#22C55E', '#22C55E', '#166534'],
  '排程中': ['#F0FDF4', '#166534', '#4ADE80', '#22C55E', '#166534'],
  '進行中': ['#DCFCE7', '#14532D', '#16A34A', '#16A34A', '#14532D'],
  '待驗收': ['#F7FEE7', '#3F6212', '#84CC16', '#84CC16', '#3F6212'],
  '已結案': ['#F3F4F6', '#374151', '#9CA3AF', '#9CA3AF', '#374151'],
  '退回': ['#FEF2F2', '#991B1B', '#EF4444', '#EF4444', '#991B1B']
};
const PAPER = '#FFFFFF', INK = '#1F2937', MUTED = '#6B7280';
function kv(k, v) {
  return { type: 'box', layout: 'baseline', spacing: 'sm', contents: [
    { type: 'text', text: k, size: 'xs', color: MUTED, flex: 2 },
    { type: 'text', text: String(v || '—'), size: 'xs', color: INK, weight: 'bold', wrap: true, flex: 5 }] };
}
/* 自訂顏色的按鈕（Flex 內建按鈕只有幾種顏色） */
function softBtn(action, bg, fg) {
  return { type: 'box', layout: 'vertical', flex: 1, backgroundColor: bg || '#DCFCE7', cornerRadius: '8px',
    paddingTop: '9px', paddingBottom: '9px', paddingStart: '10px', paddingEnd: '10px', justifyContent: 'center', alignItems: 'center', action: action,
    contents: [{ type: 'text', text: action.label, size: 'sm', weight: 'bold', color: fg || INK, align: 'center' }] };
}
function qrItem(action, icon) { const it = { type: 'action', action: action }; if (icon && QR_ICON[icon]) it.imageUrl = QR_ICON[icon]; return it; }
function withSender(msg, s) { if (s) msg.sender = s; return msg; }
function topBar(color) { return { type: 'box', layout: 'vertical', height: '4px', backgroundColor: color, contents: [] }; }
function headRow(bg, fg, left, right) {
  return { type: 'box', layout: 'horizontal', backgroundColor: bg, paddingTop: '11px', paddingBottom: '11px', paddingStart: '14px', paddingEnd: '14px', contents: [
    { type: 'text', text: left, weight: 'bold', size: 'sm', color: fg, flex: 1 },
    { type: 'text', text: right, size: 'xs', color: fg, align: 'end', gravity: 'center' }] };
}

/* 進度條：送出 → 每一關（外號）→ 排程 → 進行 → 驗收 → 結案；每張單的關卡不同 */
function stepsOf(rec) {
  const c = chainOf(rec), n = c.length, k = Math.min(+rec.stage || 0, n);
  const labels = ['送出'].concat(c.map(callName), ['排程', '進行', '驗收', '結案']);
  const later = { '已核准': 1, '排程中': 1, '進行中': 2, '待驗收': 3, '已結案': 4 };
  let at = 0, back = -1;
  if (rec.status === '待主管審核') at = 1 + k;
  else if (rec.status === '退回') at = back = 1 + Math.min(rec.rejectAt != null ? +rec.rejectAt : k, Math.max(n - 1, 0));
  else if (later[rec.status] != null) at = n + later[rec.status];
  return { labels: labels, at: at, back: back };
}
function statusText(rec) { const r = reviewerOf(rec); return r ? '待 ' + callName(r) + ' 審核' : rec.status; }

function bubble(rec, v) {
  const s = rec.summary || {}, p = rec.plan, rv = rec.review, back = rec.status === '退回';
  const st = stepsOf(rec), t = TONE[rec.status] || TONE['已結案'];
  const rows = [], m = rec.meet && rec.meet.at && rec.status !== '已結案' ? rec.meet : null;
  if (m) rows.push(kv('面談', meetText(m.at) + (m.ok ? ' ✓' : m.ask ? '（要換時間）' : '（待回覆）')));
  if (p && p.start) { rows.push(kv('排程', md(p.start) + '～' + md(p.end))); rows.push(kv('負責', callName(p.owner))); }
  if (back && rv && rv.note) rows.push(kv('退回原因', rv.note));
  rows.push(kv('申請', ((s.dept || '') + ' ' + callName(s.name)).trim()));
  const acts = actionsFor(rec, v), foot = [], review = isReview(acts), boss = bossReview(rec, v);
  const detail = review || (v && v.me && v.me.role === 'executor' && rec.status === '已核准');   // 審核卡、待排程卡：看得到申請內容
  if (detail) {
    if (s.type) rows.push(kv('類型', s.type));
    if (s.pri) rows.push(kv('優先', s.pri));
    if (s.due) rows.push(kv('期望完成', md(s.due) + '（' + weekday(s.due) + '）'));
  }
  const nf = (rec.files || []).length;
  if (nf) rows.push(kv('附件', nf + ' 個'));
  const extra = [];
  if (detail) [['now', '現況與問題'], ['want', '期望結果']].forEach(([id, label]) => {
    const f = (rec.fields || []).find(x => x.id === id), val = f && String(Array.isArray(f.value) ? f.value.join('、') : f.value || '').trim();
    if (val) extra.push({ type: 'text', text: label, size: 'xs', color: MUTED, margin: 'md' }, { type: 'text', text: val.slice(0, 300), size: 'sm', color: INK, wrap: true, maxLines: 4 });
  });
  if (boss) extra.push({ type: 'box', layout: 'horizontal', margin: 'md', backgroundColor: '#F0FDF4', cornerRadius: '8px', paddingAll: '10px', contents: [
    { type: 'text', text: '排程', size: 'xs', color: MUTED, flex: 2 },
    { type: 'text', text: '目前排程請見右邊排程表 →', size: 'xs', weight: 'bold', color: '#166534', wrap: true, flex: 5 }] });
  if (review) {                                        // 審核：主按鈕是「看詳細・審核」，核准／退回在下面
    foot.push(softBtn({ type: 'uri', label: '看詳細・審核', uri: 'https://liff.line.me/' + LIFF_ID + '/track.html?id=' + encodeURIComponent(rec.id) }, '#16A34A', '#FFFFFF'));
    foot.push({ type: 'box', layout: 'horizontal', spacing: 'sm', contents: [softBtn(acts[0], '#DCFCE7', '#166534'), softBtn(acts[1], '#FEE2E2', '#B91C1C')] });
  } else if (acts.length >= 2) {                        // 前兩顆並排，第三顆（約面談）另起一行
    const red = acts[1].label === '退回';
    foot.push({ type: 'box', layout: 'horizontal', spacing: 'sm', contents: [softBtn(acts[0], '#16A34A', '#FFFFFF'), softBtn(acts[1], red ? '#FEE2E2' : '#DCFCE7', red ? '#B91C1C' : INK)] });
    acts.slice(2).forEach(a => foot.push(softBtn(a, '#ECFDF3', '#166534')));
  } else if (acts.length === 1) foot.push(softBtn(acts[0], '#16A34A', '#FFFFFF'));
  if (nf && rec.filesUrl && v && v.me && v.me.role === 'executor')   // 附件只有數位發展部打得開（雲端硬碟資料夾沒有分享）
    foot.push({ type: 'button', style: 'link', color: '#16A34A', height: 'sm', action: { type: 'uri', label: '看附件（' + nf + '）', uri: rec.filesUrl } });
  if (!review) foot.push({ type: 'button', style: 'link', color: '#16A34A', height: 'sm', action: { type: 'uri', label: '看詳細', uri: 'https://liff.line.me/' + LIFF_ID + '/track.html?id=' + encodeURIComponent(rec.id) } });
  return {
    type: 'bubble', size: detail ? 'mega' : 'kilo',
    styles: { body: { backgroundColor: PAPER }, footer: { backgroundColor: PAPER, separator: true, separatorColor: '#D1FAE5' } },
    header: { type: 'box', layout: 'vertical', paddingAll: '0px', contents: [topBar(t[2]), headRow(t[0], t[1], statusText(rec), rec.id)] },
    body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px', contents: [
      { type: 'text', text: s.title || '（無標題）', weight: 'bold', size: 'md', color: INK, wrap: true, maxLines: 3 },
      { type: 'box', layout: 'horizontal', spacing: 'xs', margin: 'md', contents: st.labels.map((_, i) =>
        ({ type: 'box', layout: 'vertical', contents: [], height: '5px', cornerRadius: '3px', backgroundColor: i <= st.at ? t[3] : '#E5E7EB', flex: 1 })) },
      { type: 'box', layout: 'horizontal', spacing: 'xs', contents: st.labels.map((lbl, i) =>
        ({ type: 'text', text: i === st.back ? '退回' : lbl, size: 'xxs', align: 'center', flex: 1, color: i === st.at ? t[4] : '#9CA3AF', weight: i === st.at ? 'bold' : 'regular' })) },
      { type: 'box', layout: 'vertical', spacing: 'xs', margin: 'md', backgroundColor: '#F0FDF4', cornerRadius: '8px', paddingAll: '10px', contents: rows }].concat(extra) },
    footer: { type: 'box', layout: 'vertical', spacing: review ? 'sm' : 'xs', paddingAll: '10px', contents: foot }
  };
}
function isReview(acts) { return acts.length === 2 && acts[0].label === '核准'; }
/* 數位發展部主管審核：審核卡右邊並排排程表 */
function bossReview(rec, v) { return !!(v && v.me && v.me.role === 'approver' && isReview(actionsFor(rec, v))); }
function cardFor(rec, v, alt) {
  const b = bubble(rec, v);
  return { type: 'flex', altText: String(alt || (rec.id + ' ' + statusText(rec) + '｜' + ((rec.summary || {}).title || ''))).slice(0, 400),
    contents: bossReview(rec, v) ? { type: 'carousel', contents: [b, scheduleBubble()] } : b };
}
/* 多張卡左右滑；同一組裡卡片大小要一樣（LINE 規定），有寬版（審核卡、待排程卡）就全部用寬版 */
function cards(list, v, alt) {
  const bs = list.slice(0, 10).map(r => bubble(r, v));
  if (list.slice(0, 10).some(r => bossReview(r, v))) bs.push(scheduleBubble());
  if (bs.some(b => b.size === 'mega')) bs.forEach(b => { b.size = 'mega'; });
  return { type: 'flex', altText: String(alt).slice(0, 400), contents: { type: 'carousel', contents: bs } };
}

/* 選單卡片：電腦版 LINE 沒有圖文選單，傳任何看不懂的字（或「選單」「說明」）、加好友都回這張（回覆不算額度） */
function helpMsg(v) {
  const me = v && v.me, who = v && v.who, row = (a, b) => ({ type: 'box', layout: 'horizontal', spacing: 'sm', contents: [a, b] });
  const role = me ? (me.role === 'approver' ? '主管權限' : '數位發展部權限') : (who && isSupervisor(who) ? '審核權限' : '');
  const body = [];
  if (role) body.push({ type: 'box', layout: 'horizontal', backgroundColor: '#DCFCE7', cornerRadius: '4px', paddingTop: '4px', paddingBottom: '4px', paddingStart: '9px', paddingEnd: '9px',
    contents: [{ type: 'text', text: role + '・' + callName(me ? me.name : who), size: 'xs', weight: 'bold', color: '#166534' }] });
  const msgBtn = t => softBtn({ type: 'message', label: t, text: t });
  const boss = !!role, bindBtn = softBtn({ type: 'uri', label: '綁定通知', uri: 'https://liff.line.me/' + LIFF_ID + '/bind.html' });   // 「待辦審核」只給主管、數位發展部（跟圖文選單一樣）
  body.push(row(softBtn({ type: 'uri', label: '填需求單', uri: 'https://liff.line.me/' + LIFF_ID }, '#16A34A', '#FFFFFF'), msgBtn('查進度')));
  if (boss) { body.push(row(msgBtn('待辦審核'), msgBtn('排程空檔'))); body.push(row(msgBtn('使用說明'), bindBtn)); }
  else { body.push(row(msgBtn('排程空檔'), msgBtn('使用說明'))); body.push(bindBtn); }
  body.push({ type: 'text', text: '傳單號可直接查；傳「綁定 姓名或外號」也能綁定', size: 'xs', color: MUTED, wrap: true, margin: 'sm' });
  return { type: 'flex', altText: '選單：填需求單、查進度、' + (boss ? '待辦審核、' : '') + '排程空檔、使用說明、綁定通知', contents: { type: 'bubble', size: 'kilo', styles: { body: { backgroundColor: PAPER } },
    hero: { type: 'image', url: DESIGN + 'line-flex-welcome.png', size: 'full', aspectRatio: '8:3', aspectMode: 'cover' },
    body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px', contents: body } } };
}

/* 使用說明：五張滑動教學卡（從綁定開始），最後一張連到動畫教學頁 */
function guideMsg() {
  const step = (no, title, lines, foot) => ({ type: 'bubble', size: 'kilo', styles: { body: { backgroundColor: PAPER } },
    header: { type: 'box', layout: 'vertical', paddingAll: '0px', contents: [topBar('#16A34A'), headRow('#ECFDF3', '#166534', no + '　' + title, no + '／5')] },
    body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px', contents: lines.map(l => ({ type: 'text', text: l, size: 'sm', color: INK, wrap: true })) },
    footer: foot ? { type: 'box', layout: 'vertical', paddingAll: '10px', contents: foot } : undefined });
  const msgBtn = t => softBtn({ type: 'message', label: t, text: t });
  const list = [
    step('1', '綁定通知', ['第一次用先點圖文選單「綁定通知」。', '系統會從你的 LINE 認出你是誰，按「是我，綁定」就好；之後申請的審核和進度都會在 LINE 通知你。'],
      [softBtn({ type: 'uri', label: '綁定通知', uri: 'https://liff.line.me/' + LIFF_ID + '/bind.html' }, '#16A34A', '#FFFFFF')]),
    step('2', '填需求單', ['點圖文選單「填需求單」。', '從 LINE 打開，申請人會自動帶好，填完內容按「送出申請」。'],
      [softBtn({ type: 'uri', label: '填需求單', uri: 'https://liff.line.me/' + LIFF_ID }, '#16A34A', '#FFFFFF')]),
    step('3', '主管審核', ['送出後依序給部門主管、數位發展部主管審核。', '輪到誰，誰的 LINE 就會收到卡片，按「核准」才往下一關；被退回會通知你原因。']),
    step('4', '排程與通知', ['全部核准後由數位發展部排程。', '需要當面了解時會在 LINE 約你面談，按「可以」或「換時間」。', '排好、開始、完成都會在 LINE 通知你。', '想知道最快哪天能開工，按「排程空檔」。'], [msgBtn('排程空檔')]),
    step('5', '查進度', ['「查進度」：看你的申請走到哪一關。', '「待辦審核」：只列要你處理的單（主管審核用）。'],
      [softBtn({ type: 'uri', label: '看動畫教學', uri: SITE + 'guide.html' }, '#16A34A', '#FFFFFF'), msgBtn('查進度')].map((b, i) => i ? Object.assign(b, { margin: 'sm' }) : b))
  ];
  list.forEach(b => { if (!b.footer) delete b.footer; });
  return { type: 'flex', altText: '使用說明：綁定通知 → 填需求單 → 主管審核 → 排程與通知 → 查進度', contents: { type: 'carousel', contents: list } };
}

/* 排程空檔：最快可開始的日子＋從這週起四週（週一到週五）哪些天已經排了 */
function scheduleCard(noFoot) {
  const s = schedule(), busy = {}, dow = d => { const p = d.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay(); };
  (s.busy || []).forEach(d => { busy[d] = 1; });
  let mon = addDays(s.today, -((dow(s.today) + 6) % 7));
  const cell = (t, bg, fg, bold, line) => {
    const b = { type: 'box', layout: 'vertical', flex: 1, cornerRadius: '4px', paddingTop: '5px', paddingBottom: '5px', backgroundColor: bg,
      contents: [{ type: 'text', text: t, size: 'xxs', align: 'center', color: fg, weight: bold ? 'bold' : 'regular' }] };
    if (line) { b.borderWidth = '1px'; b.borderColor = line; }
    return b;
  };
  const weeks = [{ type: 'box', layout: 'horizontal', spacing: 'xs', contents: ['一', '二', '三', '四', '五'].map(w => cell(w, PAPER, MUTED)) }];
  // 綠＝最快可開始、米色（深）＝已排程、白底框線＝空檔、最快可開始之前的日子（含今天）淡掉；空檔和已排程要一眼分得出來
  for (let w = 0; w < 4; w++, mon = addDays(mon, 7)) weeks.push({ type: 'box', layout: 'horizontal', spacing: 'xs', contents: [0, 1, 2, 3, 4].map(i => {
    const d = addDays(mon, i);
    if (d === s.earliest) return cell(md(d), '#16A34A', '#FFFFFF', true);
    if (busy[d]) return cell(md(d), '#D9C39A', INK, true);
    if (d < s.earliest) return cell(md(d), PAPER, '#C9C2B6');
    return cell(md(d), '#FFFFFF', INK, false, '#D1FAE5');
  }) });
  const note = (s.lastEnd ? '目前排到 ' + md(s.lastEnd) : '目前沒有排程') + (s.queue ? '，前面還有 ' + s.queue + ' 張等審核或排程' : '');
  return { type: 'flex', altText: '排程空檔：最快可開始 ' + md(s.earliest) + '（' + weekday(s.earliest) + '）', contents: { type: 'bubble', size: 'mega',
    styles: { body: { backgroundColor: PAPER }, footer: { backgroundColor: PAPER, separator: true, separatorColor: '#D1FAE5' } },
    header: { type: 'box', layout: 'vertical', paddingAll: '0px', contents: [topBar('#16A34A'), headRow('#ECFDF3', '#166534', '排程空檔', '週一～週五')] },
    body: { type: 'box', layout: 'vertical', spacing: 'xs', paddingAll: '14px', contents: [
      { type: 'text', text: '最快可開始', size: 'xs', color: MUTED },
      { type: 'text', text: md(s.earliest) + '（' + weekday(s.earliest) + '）', size: 'xl', weight: 'bold', color: '#166534' },
      { type: 'text', text: note, size: 'xs', color: '#374151', wrap: true, margin: 'sm' },
      { type: 'box', layout: 'vertical', spacing: 'xs', margin: 'md', contents: weeks },
      { type: 'text', text: '綠色＝最快可開始，米色＝已排程，白色＝空檔', size: 'xxs', color: MUTED, margin: 'sm', wrap: true }] },
    footer: noFoot ? undefined : { type: 'box', layout: 'vertical', paddingAll: '10px', contents: [softBtn({ type: 'uri', label: '填需求單', uri: 'https://liff.line.me/' + LIFF_ID }, '#16A34A', '#FFFFFF')] } } };
}
/* 排程表（並排在數位發展部主管的審核卡右邊，不放「填需求單」） */
function scheduleBubble() { const b = scheduleCard(true).contents; delete b.footer; delete b.styles.footer; return b; }

/* 排程選日期卡：phase＝'1/2' 選開始日、'2/2' 選結束日；head 給了就換標題（約面談用） */
function planCard(id, phase, title, hintLabel, hintValue, dateAction, head) {
  return { type: 'flex', altText: id + ' ' + title + '（' + hintLabel + ' ' + hintValue + '）', sender: SENDER.schedule, contents: { type: 'bubble', size: 'kilo',
    styles: { body: { backgroundColor: PAPER }, footer: { backgroundColor: PAPER, separator: true, separatorColor: '#D1FAE5' } },
    header: { type: 'box', layout: 'vertical', paddingAll: '0px', contents: [topBar('#16A34A'), headRow('#ECFDF3', '#166534', head || '排程設定・' + phase, id)] },
    body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px', contents: [
      { type: 'text', text: title, weight: 'bold', size: 'md', color: INK },
      { type: 'box', layout: 'baseline', spacing: 'sm', backgroundColor: '#F0FDF4', cornerRadius: '8px', paddingAll: '10px', contents: [
        { type: 'text', text: hintLabel, size: 'xs', color: MUTED, flex: 2 },
        { type: 'text', text: hintValue, size: 'sm', weight: 'bold', color: '#166534', flex: 4 }] }] },
    footer: { type: 'box', layout: 'vertical', paddingAll: '10px', contents: [{ type: 'button', style: 'primary', color: '#16A34A', height: 'sm', action: dateAction }] } } };
}
/* 約面談：LINE 的日期時間選單，預設下一個工作天 14:00 */
/* 約面談 1/2：卡片上的日曆（這週起三週、週一到週五），點一天；米色＝那天有排工作（面談照樣可以約），已約面談的日子標小點 */
const MEET_SLOTS = ['09:30', '10:30', '11:30', '14:00', '15:00', '16:00'];
function meetPickCard(rec) {
  const tz = Session.getScriptTimeZone() || 'Asia/Taipei', now = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd'T'HH:mm"), today = now.slice(0, 10);
  let next = addDays(today, 1); while (!workday(next)) next = addDays(next, 1);
  const cur = rec.meet && rec.meet.at, s = rec.summary || {}, sc = schedule(), busy = {}, met = meetsByDay(rec.id);
  (sc.busy || []).forEach(d => { busy[d] = 1; });
  const dow = d => { const p = d.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay(); };
  let mon = addDays(today, -((dow(today) + 6) % 7));
  const cell = (d) => {
    const past = d <= today, pick = cur && cur.slice(0, 10) === d;
    const b = { type: 'box', layout: 'vertical', flex: 1, cornerRadius: '6px', paddingTop: '7px', paddingBottom: '7px',
      backgroundColor: pick ? '#16A34A' : past ? PAPER : busy[d] ? '#D9C39A' : '#FFFFFF',
      contents: [{ type: 'text', text: md(d) + (met[d] ? '•' : ''), size: 'xs', align: 'center', color: pick ? '#FFFFFF' : past ? '#C9C2B6' : INK, weight: past ? 'regular' : 'bold' }] };
    if (!past) { b.action = pb(md(d), 'a=mday&id=' + rec.id + '&d=' + d, '面談日期 ' + md(d) + '（' + weekday(d) + '）'); if (!pick && !busy[d]) { b.borderWidth = '1px'; b.borderColor = '#BBF7D0'; } }
    return b;
  };
  const head = { type: 'box', layout: 'horizontal', spacing: 'xs', contents: ['一', '二', '三', '四', '五'].map(w => ({ type: 'text', text: w, size: 'xxs', align: 'center', color: MUTED, flex: 1 })) };
  const weeks = [head];
  for (let w = 0; w < 3; w++, mon = addDays(mon, 7)) weeks.push({ type: 'box', layout: 'horizontal', spacing: 'xs', contents: [0, 1, 2, 3, 4].map(i => cell(addDays(mon, i))) });
  const other = { type: 'datetimepicker', label: '其他日期時間', data: 'a=mset&id=' + rec.id, mode: 'datetime', initial: cur && cur > now ? cur : next + 'T14:00', min: now };
  return { type: 'flex', altText: rec.id + ' 約面談：請點日曆選日期', sender: SENDER.schedule, contents: { type: 'bubble', size: 'mega',
    styles: { body: { backgroundColor: PAPER }, footer: { backgroundColor: PAPER, separator: true, separatorColor: '#D1FAE5' } },
    header: { type: 'box', layout: 'vertical', paddingAll: '0px', contents: [topBar('#16A34A'), headRow('#ECFDF3', '#166534', '約面談・1/2 選日期', rec.id)] },
    body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px', contents: [
      { type: 'box', layout: 'vertical', spacing: 'xs', backgroundColor: '#F0FDF4', cornerRadius: '8px', paddingAll: '10px', contents: [
        kv('申請人', ((s.dept || '') + ' ' + callName(s.name)).trim()), kv('需求', s.title || '（無標題）')].concat(cur ? [kv('目前', meetText(cur))] : []) },
      { type: 'text', text: cur ? '點一天改面談日期' : '點一天選面談日期', weight: 'bold', size: 'sm', color: INK, margin: 'md' },
      { type: 'box', layout: 'vertical', spacing: 'xs', margin: 'sm', contents: weeks },
      { type: 'text', text: '米色＝那天有排工作，• ＝已經約了其他面談', size: 'xxs', color: MUTED, wrap: true, margin: 'sm' }] },
    footer: { type: 'box', layout: 'vertical', paddingAll: '10px', contents: [{ type: 'button', style: 'link', color: '#16A34A', height: 'sm', action: other }] } } };
}
/* 約面談 2/2：點時段（那天已經約的時段標「已約」不能點） */
function meetTimeCard(rec, d) {
  const taken = meetsByDay(rec.id)[d] || [];
  const btn = t => taken.indexOf(t) >= 0
    ? { type: 'box', layout: 'vertical', flex: 1, backgroundColor: '#F3F4F6', cornerRadius: '8px', paddingTop: '9px', paddingBottom: '9px', paddingStart: '10px', paddingEnd: '10px', justifyContent: 'center', alignItems: 'center', contents: [{ type: 'text', text: t + ' 已約', size: 'xs', align: 'center', color: '#9CA3AF', wrap: true }] }
    : softBtn(pb(t, 'a=mtime&id=' + rec.id + '&at=' + d + 'T' + t, '面談 ' + md(d) + '（' + weekday(d) + '）' + t), '#DCFCE7', '#166534');
  const rows = [0, 3].map(i => ({ type: 'box', layout: 'horizontal', spacing: 'sm', contents: MEET_SLOTS.slice(i, i + 3).map(btn) }));
  const other = { type: 'datetimepicker', label: '其他時間', data: 'a=mset&id=' + rec.id, mode: 'datetime', initial: d + 'T14:00', min: Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Taipei', "yyyy-MM-dd'T'HH:mm") };
  return { type: 'flex', altText: rec.id + ' 約面談：' + md(d) + '（' + weekday(d) + '）請選時間', sender: SENDER.schedule, contents: { type: 'bubble', size: 'mega',
    styles: { body: { backgroundColor: PAPER }, footer: { backgroundColor: PAPER, separator: true, separatorColor: '#D1FAE5' } },
    header: { type: 'box', layout: 'vertical', paddingAll: '0px', contents: [topBar('#16A34A'), headRow('#ECFDF3', '#166534', '約面談・2/2 選時間', rec.id)] },
    body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px', contents: [
      { type: 'text', text: md(d) + '（' + weekday(d) + '）', size: 'xl', weight: 'bold', color: '#166534' }].concat(rows) },
    footer: { type: 'box', layout: 'vertical', paddingAll: '10px', contents: [{ type: 'button', style: 'link', color: '#16A34A', height: 'sm', action: other }] } } };
}
/* 其他單已經約的面談：{ 'YYYY-MM-DD': ['14:00', …] }（結案、退回的不算） */
function meetsByDay(exceptId) {
  const out = {};
  readAll().forEach(x => { const m = x.meet; if (x.id !== exceptId && m && m.at && ['已結案', '退回'].indexOf(x.status) < 0) (out[m.at.slice(0, 10)] = out[m.at.slice(0, 10)] || []).push(m.at.slice(11, 16)); });
  return out;
}
/* 面談邀請（推給申請人）：時間＋「可以」「換時間」 */
function meetCard(rec) {
  const s = rec.summary || {}, at = rec.meet.at;
  return { type: 'flex', altText: rec.id + ' 面談邀請：' + meetText(at), sender: SENDER.schedule, contents: { type: 'bubble', size: 'kilo',
    styles: { body: { backgroundColor: PAPER }, footer: { backgroundColor: PAPER, separator: true, separatorColor: '#D1FAE5' } },
    header: { type: 'box', layout: 'vertical', paddingAll: '0px', contents: [topBar('#22C55E'), headRow('#ECFDF3', '#166534', '面談邀請', rec.id)] },
    body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px', contents: [
      { type: 'text', text: s.title || '（無標題）', weight: 'bold', size: 'sm', color: INK, wrap: true, maxLines: 2 },
      { type: 'text', text: meetText(at), weight: 'bold', size: 'xl', color: '#166534', margin: 'md' },
      { type: 'text', text: '數位發展部想當面了解這個需求，時間可以嗎？', size: 'xs', color: '#374151', wrap: true }] },
    footer: { type: 'box', layout: 'horizontal', spacing: 'sm', paddingAll: '10px', contents: [
      softBtn(pb('可以', 'a=mok&id=' + rec.id, '面談時間可以'), '#16A34A', '#FFFFFF'), softBtn(pb('換時間', 'a=mchg&id=' + rec.id, '面談要換時間'))] } } };
}
function weekday(s) { const p = String(s).split('-'); return '日一二三四五六'.charAt(new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay()); }

/* 退回原因卡：卡片按鈕電腦版也能點，手機另外有快速回覆 */
const REJECT_REASONS = [['資料不足', 'missing'], ['請先跟部門主管確認', 'manager'], ['不在處理範圍', 'scope']];
function rejectCard(id) {
  const web = 'https://liff.line.me/' + LIFF_ID + '/track.html?id=' + encodeURIComponent(id) + '&act=reject';
  const btns = REJECT_REASONS.map(r => softBtn({ type: 'message', label: r[0], text: r[0] }));
  btns.push(softBtn({ type: 'uri', label: '其他原因（開網頁填）', uri: web }, '#FEE2E2', '#B91C1C'));
  btns.push({ type: 'button', style: 'link', color: MUTED, height: 'sm', action: { type: 'message', label: '取消', text: '取消' } });
  return { type: 'flex', altText: '選擇 ' + id + ' 的退回原因', sender: SENDER.alert,
    quickReply: { items: REJECT_REASONS.map(r => qrItem({ type: 'message', label: r[0], text: r[0] }, r[1]))
      .concat([qrItem({ type: 'uri', label: '其他原因', uri: web }, 'edit'), qrItem({ type: 'message', label: '取消', text: '取消' }, 'cancel')]) },
    contents: { type: 'bubble', size: 'kilo', styles: { body: { backgroundColor: PAPER } },
      header: { type: 'box', layout: 'vertical', paddingAll: '0px', contents: [topBar('#EF4444'), headRow('#FEE2E2', '#B91C1C', '選擇退回原因', id)] },
      body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px', contents: btns } } };
}

/* 操作回覆小卡（取代純文字）：kind＝ok／info／warn */
function noticeCard(kind, title, detail, quick, sender) {
  const pal = { ok: ['#16A34A', '#166534'], info: ['#86EFAC', '#166534'], warn: ['#EF4444', '#B91C1C'] }[kind] || ['#16A34A', '#166534'];
  const msg = { type: 'flex', altText: String(title + (detail ? '：' + detail : '')).slice(0, 400), contents: { type: 'bubble', size: 'kilo',
    body: { type: 'box', layout: 'horizontal', paddingAll: '0px', backgroundColor: PAPER, contents: [
      { type: 'box', layout: 'vertical', width: '5px', backgroundColor: pal[0], contents: [] },
      { type: 'box', layout: 'vertical', flex: 1, paddingAll: '12px', spacing: 'xs', contents: [
        { type: 'text', text: String(title), weight: 'bold', size: 'sm', color: pal[1], wrap: true }]
        .concat(detail ? [{ type: 'text', text: String(detail), size: 'xs', color: '#374151', wrap: true }] : []) }] } } };
  if (quick && quick.length) msg.quickReply = { items: quick };
  return withSender(msg, sender);
}
const QR_PROGRESS = () => qrItem({ type: 'message', label: '查進度', text: '查進度' }, 'progress');

/* ---------- 身分：不用 PIN，LINE 綁定的名字在主管名單（USERS）上就是主管／數位發展部 ---------- */
function staffOf(uid) {
  const n = nameOf(uid);
  return n ? USERS.find(u => u.name === n) || null : null;
}
/* 看卡片／按按鈕的人：who＝綁定的名字；me＝USERS 裡的身分（黃淑芬、數位發展部） */
function viewerOf(uid) { const who = nameOf(uid); return { who: who, me: who ? USERS.find(u => u.name === who) || null : null }; }
/* 做動作的人：USERS 裡的人照原本身分；其他綁定的人是「審核者」，輪到他那一關才能核准、退回（Code.gs update 檢查） */
function actorOf(v) { return v && (v.me || (v.who ? { name: v.who, role: 'reviewer' } : null)); }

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
function orgData() {
  const cache = CacheService.getScriptCache(), hit = cache.get('orgd');
  if (hit) return JSON.parse(hit);
  let deps = [];
  try {
    const c = JSON.parse(UrlFetchApp.fetch(SITE + 'form.json', { muteHttpExceptions: true }).getContentText());
    deps = (c.departments || []).map(d => ({ name: String(d.name || '').trim(), manager: String(d.manager || '').trim(),
      members: (d.members || []).map(x => String(x).trim()).filter(Boolean), bosses: d.bosses || {} })).filter(d => d.name);
  } catch (e) { console.error('讀組織圖 ' + (e.message || e)); }
  if (deps.length) cache.put('orgd', JSON.stringify(deps), 600);
  return deps;
}
function orgDept(name) { return orgData().find(d => d.name === String(name || '').trim()) || null; }
function orgNames() {
  const set = {};
  orgData().forEach(d => d.members.concat([d.manager]).concat(Object.values(d.bosses)).forEach(n => { if (n) set[String(n).trim()] = 1; }));
  return Object.keys(set);
}
/* 組織圖上的主管（部門主管或例外第一關），綁定後就能審輪到自己的單 */
function isSupervisor(n) { return !!n && orgData().some(d => d.manager === n || Object.values(d.bosses).indexOf(n) >= 0); }

/* ---------- 圖文選單：主管版（六格，有「待辦審核」）給主管、數位發展部主管、數位發展部；同仁版（五格）是預設 ----------
   用 Messaging API 建立，會蓋掉 LINE 官方帳號後台上傳的那張。換圖或改格子：改下面設定、圖推到 design/ 後，在編輯器執行 richMenuSetup。
   綁定時自動換成主管版，解除綁定回到同仁版（不算訊息額度） */
const RM_ACT = {
  form: { type: 'uri', label: '填需求單', uri: 'https://liff.line.me/' + LIFF_ID },
  mine: { type: 'message', label: '查進度', text: '查進度' },
  bind: { type: 'uri', label: '綁定通知', uri: 'https://liff.line.me/' + LIFF_ID + '/bind.html' },
  todo: { type: 'message', label: '待辦審核', text: '待辦' },
  slot: { type: 'message', label: '排程空檔', text: '排程空檔' },
  help: { type: 'message', label: '使用說明', text: '說明' }
};
// 格子：[動作, x, 第幾排(0 上／1 下), 寬]；圖 2500×1686，每排高 843
const RICH_MENUS = {
  boss: { image: 'richmenu.png', cells: [['form', 0, 0, 833], ['mine', 833, 0, 834], ['bind', 1667, 0, 833], ['todo', 0, 1, 833], ['slot', 833, 1, 834], ['help', 1667, 1, 833]] },
  staff: { image: 'richmenu-staff.png', cells: [['form', 0, 0, 833], ['mine', 833, 0, 834], ['bind', 1667, 0, 833], ['slot', 0, 1, 1250], ['help', 1250, 1, 1250]] }
};
function bossMenu(n) { return !!n && (USERS.some(u => u.name === n) || isSupervisor(n)); }
function richMenuBody(k) {
  return { size: { width: 2500, height: 1686 }, selected: true, name: 'BKE-' + k, chatBarText: '開啟選單',
    areas: RICH_MENUS[k].cells.map(c => ({ bounds: { x: c[1], y: c[2] * 843, width: c[3], height: 843 }, action: RM_ACT[c[0]] })) };
}
function lineReq(method, path, payload, host) {
  const o = { method: method, muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + lineToken() } };
  if (payload !== undefined) { o.contentType = 'application/json'; o.payload = JSON.stringify(payload); }
  const r = UrlFetchApp.fetch((host || LINE_API) + path, o), c = r.getResponseCode(), t = r.getContentText();
  if (c < 200 || c >= 300) throw new Error('LINE ' + method + ' ' + path + ' ' + c + ' ' + String(t).slice(0, 300));
  return t ? JSON.parse(t) : {};
}
/* 在編輯器執行：建立兩套選單、上傳圖、同仁版設為預設、已綁定的主管換成主管版，再刪掉舊的 */
function richMenuSetup() {
  const p = PropertiesService.getScriptProperties(), ids = {};
  Object.keys(RICH_MENUS).forEach(k => {
    const body = richMenuBody(k);
    lineReq('post', 'richmenu/validate', body);
    const id = lineReq('post', 'richmenu', body).richMenuId, img = RICH_MENUS[k].image;
    const r = UrlFetchApp.fetch('https://api-data.line.me/v2/bot/richmenu/' + id + '/content', { method: 'post', muteHttpExceptions: true,
      contentType: /\.jpe?g$/i.test(img) ? 'image/jpeg' : 'image/png', headers: { Authorization: 'Bearer ' + lineToken() }, payload: UrlFetchApp.fetch(DESIGN + img).getBlob() });
    if (r.getResponseCode() !== 200) throw new Error('上傳 ' + img + ' 失敗：' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 300));
    ids[k] = id;
    console.log('✓ 建立' + (k === 'boss' ? '主管版' : '同仁版') + ' ' + id);
  });
  lineReq('post', 'user/all/richmenu/' + ids.staff);
  const bosses = bindRows().filter(b => bossMenu(b.name)).map(b => b.uid);
  for (let i = 0; i < bosses.length; i += 500) lineReq('post', 'richmenu/bulk/link', { richMenuId: ids.boss, userIds: bosses.slice(i, i + 500) });
  console.log('✓ 同仁版設為預設；主管版連到 ' + bosses.length + ' 個 LINE');
  ['RM_BOSS', 'RM_STAFF'].forEach((key, i) => { const old = p.getProperty(key); if (old && old !== ids[i ? 'staff' : 'boss']) { try { lineReq('delete', 'richmenu/' + old); } catch (e) { console.error(e.message); } } });
  p.setProperty('RM_BOSS', ids.boss); p.setProperty('RM_STAFF', ids.staff);
  console.log('完成');
}
/* 綁定／解除時換選單：主管版只給主管、數位發展部主管、數位發展部；其他人用預設（同仁版）。還沒執行 richMenuSetup 就不動 */
function menuFor(uid, name) {
  const boss = PropertiesService.getScriptProperties().getProperty('RM_BOSS');
  if (!boss || QUIET || !lineToken()) return;
  try { if (bossMenu(name)) lineReq('post', 'user/' + uid + '/richmenu/' + boss); else lineReq('delete', 'user/' + uid + '/richmenu'); }
  catch (e) { console.error('換選單 ' + (e.message || e)); }
}
/* 本名 → 稱呼（LINE 上盡量寫外號）：外號分頁裡第一個兩個字以上、沒有空白的外號；沒有就用名字（不含姓） */
let CALLS = null;
function callName(n) {
  n = String(n || '').trim();
  if (!n) return '';
  if (!CALLS) { CALLS = {}; try { nickRows().forEach(r => { const k = r[0]; if (!CALLS[r[1]] && k !== r[1] && k.length >= 2 && !/\s/.test(k)) CALLS[r[1]] = k; }); } catch (e) { } }
  return CALLS[n] || (n.length === 3 ? n.slice(1) : n.length === 4 ? n.slice(2) : n);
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
    if (bossMenu(name)) menuFor(uid, name);              // 主管換成有「待辦審核」的選單
    return { added: true };
  } finally { lock.releaseLock(); }
}
function unbindPerson(uid) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = bindTab(), rows = bindRows().filter(b => b.uid === uid).reverse();
    rows.forEach(b => sh.deleteRow(b.row));
    if (rows.some(b => bossMenu(b.name))) menuFor(uid, '');   // 回到同仁版
    return rows.length;
  } finally { lock.releaseLock(); }
}
/* 綁定頁（bind.html，在 LINE 裡打開）：用 LINE 身分查目前綁定、綁定（只能選組織圖上的人）、解除 */
function webBind(req) {
  const id = req.action === 'whoami' ? lineIdentity(req.idToken) : { uid: lineIdTokenUser(req.idToken), display: null }, uid = id.uid;
  if (!uid) throw new Error('沒有取得 LINE 身分，請從 LINE 圖文選單的「綁定通知」打開');
  if (req.action === 'whoami') {
    const name = nameOf(uid);
    if (name) return { ok: true, name: name, guess: '', choices: [], role: roleOf(name) };   // 已綁定就不用猜
    const all = guessNames(id.display === null ? lineDisplayName(uid) : id.display);
    return { ok: true, name: '', guess: all.length === 1 ? all[0] : '', choices: all.length >= 2 && all.length <= 4 ? all : [], role: '' };
  }
  if (req.action === 'unbindLine') return { ok: true, removed: unbindPerson(uid) };
  if (req.action === 'lineAct') {                      // 主管在詳細頁核准或退回（不用在聊天室打字）；輪到他那一關才能審
    const actor = actorOf(viewerOf(uid));
    if (!actor) throw new Error('只有主管、數位發展部可以審核');
    if (['approve', 'reject'].indexOf(req.op) < 0) throw new Error('不支援的操作');
    CacheService.getScriptCache().remove('st:' + uid);    // 不再等聊天室的退回原因
    return update(actor, { id: req.id, op: req.op, payload: { note: req.note } });
  }
  if (req.action !== 'bindLine') throw new Error('不支援的操作');
  const name = String(req.name || '').trim();
  if (knownNames().indexOf(name) < 0) throw new Error('請從名單選擇姓名');
  const r = bindPerson(uid, name, lineDisplayName(uid));
  return { ok: true, name: name, already: !!r.already, role: roleOf(name) };
}
/* 綁定頁顯示的權限：approver／executor（USERS）、reviewer（組織圖上的主管）、空字串 */
function roleOf(name) { const me = USERS.find(u => u.name === name); return me ? me.role : isSupervisor(name) ? 'reviewer' : ''; }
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
    catch (err) { if (ev.replyToken) lineReply(ev.replyToken, noticeCard('warn', String(err.message || err))); }
  });
}
function lineEvent(ev) {
  const src = ev.source || {}, uid = src.userId;
  if (!uid || src.type !== 'user') return;            // 只處理一對一聊天
  if (ev.type === 'follow') return lineReply(ev.replyToken, helpMsg(viewerOf(uid)));
  const text = ev.type === 'message' && ev.message && ev.message.type === 'text';
  if (ev.type === 'postback' || text) lineLoading(uid);
  if (ev.type === 'postback') return onPostback(ev, uid);
  if (text) return onText(ev, uid, ev.message.text);
}
/* 聊天室先出現「輸入中」的三個點，回覆送到就消失（不算訊息額度；手機版才看得到） */
function lineLoading(uid) { lineCall('chat/loading/start', { chatId: uid, loadingSeconds: 20 }); }

function onText(ev, uid, raw) {
  const t = half(raw).trim(), T = t.toUpperCase();
  const cache = CacheService.getScriptCache();
  const st = JSON.parse(cache.get('st:' + uid) || 'null');
  if (st && st.op === 'bind') {                        // 按了「綁定通知」，正在等名字；傳的是其他指令就照指令處理
    cache.remove('st:' + uid);
    if (t === '取消') return lineReply(ev.replyToken, noticeCard('info', '已取消'));
    if (!/^(查進度|進度|我的申請|待辦|待辦審核|待審核|解除綁定|登出|說明|使用說明|教學|選單|排程空檔|空檔|最快開工)$/.test(t) && !/^(綁定|登入)/.test(t) && !/^[A-Z]{1,6}\d{4}-\d{3,}$/.test(T)) return bindByName(ev, uid, t, true);
  }
  if (st && st.op === 'reject') {                      // 正在等退回原因
    cache.remove('st:' + uid);
    if (t === '取消') return lineReply(ev.replyToken, noticeCard('info', '已取消退回'));
    return act(ev, uid, st.id, 'reject', { note: t });
  }
  let m;
  if (t === '解除綁定') return lineReply(ev.replyToken, unbindPerson(uid) ? noticeCard('info', '已解除綁定') : txt('這個 LINE 沒有綁定。'));
  if ((m = t.match(/^綁定\s*(.*)$/))) return bindByName(ev, uid, m[1]);
  if ((m = T.match(/^(?:查詢?)?\s*([A-Z]{1,6}\d{4}-\d{3,})$/))) return showOne(ev, uid, m[1]);
  if (/^(查進度|進度|我的申請)$/.test(t)) return showMine(ev, uid);
  if (/^(待辦|待辦審核|待審核)$/.test(t)) return showTodo(ev, uid);
  if (/^(說明|使用說明|教學)$/.test(t)) return lineReply(ev.replyToken, guideMsg());
  if (/^(排程空檔|空檔|最快開工)$/.test(t)) return lineReply(ev.replyToken, scheduleCard());
  return lineReply(ev.replyToken, helpMsg(viewerOf(uid)));
}

function onPostback(ev, uid) {
  const q = {};
  String(ev.postback.data || '').split('&').forEach(kv => { const i = kv.indexOf('='); if (i > 0) q[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); });
  const actor = actorOf(viewerOf(uid));
  if (!actor) return lineReply(ev.replyToken, noticeCard('warn', '只有主管、數位發展部可以操作', '請先在圖文選單「綁定通知」綁定自己。'));
  const cache = CacheService.getScriptCache(), id = q.id, date = (ev.postback.params || {}).date;
  const execOnly = () => { if (actor.role !== 'executor') throw new Error('只有數位發展部可以排程'); };
  switch (q.a) {
    case 'approve': return act(ev, uid, id, 'approve', {});
    case 'reject':
      update(actor, { id: id, op: 'reject', payload: { note: '檢查' } }, true);   // 先確認能退回（輪到他那一關）
      cache.put('st:' + uid, JSON.stringify({ op: 'reject', id: id }), 600);
      return lineReply(ev.replyToken, rejectCard(id));  // 常用原因點一下；其他原因開查進度頁在網頁上填
    case 'plan': {
      execOnly();
      const fr = schedule().earliest;                    // 日期選單預設跳到最快空檔
      return lineReply(ev.replyToken, planCard(id, '1/2', '請選擇開始日期', '最快空檔', md(fr) + '（' + weekday(fr) + '）', picker('選擇開始日', 'a=pstart&id=' + id, null, fr)));
    }
    case 'pstart':
      execOnly();
      cache.put('pl:' + uid, JSON.stringify({ id: id, start: date }), 600);
      return lineReply(ev.replyToken, planCard(id, '2/2', '請選擇結束日期', '開始日', md(date) + '（' + weekday(date) + '）', picker('選擇結束日', 'a=pend&id=' + id, date)));
    case 'pend': {
      const pl = JSON.parse(cache.get('pl:' + uid) || 'null');
      if (!pl || pl.id !== id) return lineReply(ev.replyToken, noticeCard('warn', '逾時了', '請重新按「排程」。'));
      if (date < pl.start) return lineReply(ev.replyToken, noticeCard('warn', '結束日不能早於開始日', '請重新按「排程」。'));
      cache.remove('pl:' + uid);
      return act(ev, uid, id, 'plan', { owner: actor.name, start: pl.start, end: date });
    }
    case 'status': return act(ev, uid, id, 'status', { status: q.s });
    case 'meet': {
      if (actor.role !== 'executor') throw new Error('只有數位發展部可以約面談');
      const sh = sheet(), r = findRow(sh, id);
      if (!r) throw new Error('找不到這張單');
      return lineReply(ev.replyToken, meetPickCard(JSON.parse(sh.getRange(r, COLS.length).getValue())));
    }
    case 'mset': return act(ev, uid, id, 'meet', { at: (ev.postback.params || {}).datetime || '' });
    case 'mday': {                                      // 日曆點了一天 → 選時段
      if (actor.role !== 'executor') throw new Error('只有數位發展部可以約面談');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(q.d || '')) throw new Error('日期不對');
      const sh = sheet(), r = findRow(sh, id);
      if (!r) throw new Error('找不到這張單');
      return lineReply(ev.replyToken, meetTimeCard(JSON.parse(sh.getRange(r, COLS.length).getValue()), q.d));
    }
    case 'mtime': return act(ev, uid, id, 'meet', { at: q.at || '' });
    case 'mok': return act(ev, uid, id, 'meetOk', {});
    case 'mchg': return act(ev, uid, id, 'meetChange', {});
  }
}

/* 先檢查、回覆成功才寫入：偽造的事件沒有有效的回覆權杖，回覆失敗就不執行 */
function act(ev, uid, id, op, payload) {
  const actor = actorOf(viewerOf(uid));
  if (!actor) return lineReply(ev.replyToken, noticeCard('warn', '只有主管、數位發展部可以操作', '請先在圖文選單「綁定通知」綁定自己。'));
  const req = { id: id, op: op, payload: payload };
  const pre = update(actor, req, true).item, nx = reviewerOf(pre);
  const card = {
    approve: () => noticeCard('ok', pre.id + ' 已核准', nx ? '已轉給 ' + callName(nx) + ' 審核' : '已轉給數位發展部排程', [QR_PROGRESS()], SENDER.approver),
    reject: () => noticeCard('warn', pre.id + ' 已退回', '原因：' + payload.note, [QR_PROGRESS()], SENDER.alert),
    plan: () => noticeCard('ok', pre.id + ' 已排程', md(payload.start) + '～' + md(payload.end), [QR_PROGRESS()], SENDER.schedule),
    status: () => noticeCard('ok', pre.id + ' 已改為「' + payload.status + '」', '', [QR_PROGRESS()], SENDER.schedule),
    meet: () => pre.meet ? noticeCard('ok', pre.id + ' 已約面談', meetText(pre.meet.at) + '，已通知申請人', [QR_PROGRESS()], SENDER.schedule) : noticeCard('info', pre.id + ' 已取消面談', '', [QR_PROGRESS()], SENDER.schedule),
    meetOk: () => noticeCard('ok', '已回覆：時間可以', pre.id + ' 面談 ' + meetText(pre.meet.at), [QR_PROGRESS()], SENDER.schedule),
    meetChange: () => noticeCard('info', '已通知數位發展部換時間', '會再跟你約新的面談時間。', [QR_PROGRESS()], SENDER.schedule)
  }[op]();
  if (!lineReply(ev.replyToken, card)) return;
  try { update(actor, req); } catch (err) { linePush(uid, noticeCard('warn', id + ' 沒有完成', String(err.message || err))); }
}

/* asked＝這次的訊息是回答「請輸入名字」的；找不到就再問一次 */
function bindByName(ev, uid, input, asked) {
  const cache = CacheService.getScriptCache(), wait = () => cache.put('st:' + uid, JSON.stringify({ op: 'bind' }), 600);
  if (!String(input).trim()) {                          // 按「綁定通知」或只傳「綁定」
    const who = nameOf(uid);
    if (who) return lineReply(ev.replyToken, noticeCard('info', '這個 LINE 已綁定「' + who + '」', '要換人請先傳「解除綁定」。', [QR_PROGRESS()]));
    wait();
    return lineReply(ev.replyToken, txt('請輸入名字'));
  }
  const name = resolveName(input);
  if (!name) {
    const q = half(input).replace(/\s+/g, ''), many = sameGiven(q);
    if (many.length > 1) {                              // 撞名：問是哪位，附全名按鈕直接綁
      const m = txt('你是哪位' + q + '阿？');
      m.quickReply = { items: many.slice(0, 13).map(n => qrItem({ type: 'message', label: n, text: '綁定 ' + n }, 'person')) };
      return lineReply(ev.replyToken, m);
    }
    if (asked) { wait(); return lineReply(ev.replyToken, txt('找不到「' + String(input).trim() + '」，請再輸入一次名字（傳「取消」放棄）')); }
    return lineReply(ev.replyToken, txt('找不到「' + String(input).trim() + '」，請傳組織圖上的姓名或登記過的外號。'));
  }
  const r = bindPerson(uid, name, lineDisplayName(uid));   // 確認身分用本名
  lineReply(ev.replyToken, noticeCard('ok', (r.already ? '已經綁定過了：' : '已綁定：') + name, '之後申請的審核和進度會在這裡通知你。', [QR_PROGRESS()]));
}

/* 看得到這張單：主管／數位發展部，或綁定的人是申請人本人、申請人的部門主管、這張單的審核關卡之一 */
function canSee(rec, me, who) {
  const s = rec.summary || {};
  return !!(me || (who && (who === s.name || who === s.manager || chainOf(rec).indexOf(who) >= 0)));
}

function showOne(ev, uid, id) {
  const sh = sheet(), r = findRow(sh, id);
  const rec = r ? JSON.parse(sh.getRange(r, COLS.length).getValue()) : null;
  const v = viewerOf(uid);
  if (!rec || !canSee(rec, v.me, v.who)) return lineReply(ev.replyToken, txt('查不到，或這張不是你（或部屬）的申請。'));
  lineReply(ev.replyToken, cardFor(rec, v));
}

const NOT_BOUND = () => txt('還沒綁定。傳「綁定 你的姓名或外號」，例如：綁定 王小明');
/* 查進度：你的申請；主管另外看部屬的申請（輪到你審的那張卡片上有核准、退回） */
function showMine(ev, uid) {
  const v = viewerOf(uid), who = v.who;
  if (!who) return lineReply(ev.replyToken, NOT_BOUND());
  const items = readAll(), msgs = [];
  const mine = items.filter(x => (x.summary || {}).name === who).slice(0, 10);
  if (mine.length) msgs.push(cards(mine, v, '你的申請 ' + mine.length + ' 張'));
  if (!v.me) {
    const team = items.filter(x => { const s = x.summary || {}; return s.name !== who && (s.manager === who || chainOf(x).indexOf(who) >= 0); }).slice(0, 10);
    if (team.length) msgs.push(cards(team, v, '部屬的申請 ' + team.length + ' 張'));
  }
  if (!msgs.length) msgs.push(noticeCard('info', '目前沒有你的申請', '按「填需求單」提出申請。'));
  lineReply(ev.replyToken, msgs);
}
/* 待辦審核：只列要你處理的單——輪到你審的；數位發展部另外列待排程、進行中的 */
function showTodo(ev, uid) {
  const v = viewerOf(uid), who = v.who;
  if (!who) return lineReply(ev.replyToken, NOT_BOUND());
  const items = readAll(), msgs = [];
  const review = items.filter(x => reviewerOf(x) === who).slice(0, 10);
  if (review.length) msgs.push(cards(review, v, '待你審核 ' + review.length + ' 張'));
  if (v.me && v.me.role === 'executor') {
    const todo = items.filter(x => ACTIVE.indexOf(x.status) >= 0).slice(0, 10);
    if (todo.length) msgs.push(cards(todo, v, '待排程、進行中 ' + todo.length + ' 張'));
  }
  if (!msgs.length) msgs.push(noticeCard('info', '目前沒有要你處理的單', '', [QR_PROGRESS()]));
  lineReply(ev.replyToken, msgs);
}

/* ---------- 主動通知（由 Code.gs 的 submit／update 呼叫） ----------
   審核：送出推給第一關，每關核准推給下一關（不通知申請人，省額度）；全部核准推給數位發展部，並通知申請人和部門主管。
   申請人本人：核准、退回、排程、進度；部門主管：核准、退回、結案。actor＝做這個動作的人，不通知自己 */
function lineNotify(rec, op, actor) {
  if (QUIET || !lineToken()) return;
  const s = rec.summary || {}, head = rec.id + '｜' + (s.title || '');
  const rows = bindRows().filter(b => b.name !== actor), uidsOf = n => rows.filter(b => b.name === n).map(b => b.uid);
  const own = uidsOf(s.name);
  const boss = s.manager && s.manager !== s.name ? uidsOf(s.manager).filter(u => own.indexOf(u) < 0) : [];
  const send = (list, t, snd) => list.forEach(u => linePush(u, withSender(cardFor(rec, null, t), snd)));
  const toReviewer = () => {
    const n = reviewerOf(rec), v = { who: n, me: USERS.find(u => u.name === n) || null };
    if (n) uidsOf(n).forEach(u => linePush(u, withSender(cardFor(rec, v, head + '\n等你審核'), SENDER.approver)));
  };
  const toExec = () => USERS.filter(u => u.role === 'executor').forEach(ex =>
    uidsOf(ex.name).forEach(u => linePush(u, withSender(cardFor(rec, { who: ex.name, me: ex }, head + '\n已核准，請排程'), SENDER.schedule))));
  switch (op) {
    case 'submit': if (rec.status === '待主管審核') toReviewer(); else toExec(); break;
    case 'approve':
      if (rec.status === '待主管審核') { toReviewer(); break; }   // 還有下一關
      { const t = head + '\n已核准，等待排程。'; send(own, t, SENDER.schedule); send(boss, t, SENDER.schedule); toExec(); }
      break;
    case 'reject': { const t = head + '\n已退回：' + ((rec.review || {}).note || ''); send(own, t, SENDER.alert); send(boss, t, SENDER.alert); break; }
    case 'plan': send(own, head + '\n已排程：' + md(rec.plan.start) + '～' + md(rec.plan.end) + '（' + callName(rec.plan.owner) + '）', SENDER.schedule); break;
    case 'status': { const t = head + '\n狀態：' + rec.status; send(own, t, SENDER.schedule); if (rec.status === '已結案') send(boss, t, SENDER.schedule); break; }
    case 'meet':                                         // 約面談推給申請人（附可以／換時間）；回「可以」不另外通知，省額度
      if (rec.meet) own.forEach(u => linePush(u, meetCard(rec))); else send(own, head + '\n面談取消', SENDER.schedule);
      break;
    case 'meetChange': USERS.filter(u => u.role === 'executor').forEach(ex =>
      uidsOf(ex.name).forEach(u => linePush(u, withSender(cardFor(rec, { who: ex.name, me: ex }, head + '\n' + callName(s.name) + ' 想換面談時間'), SENDER.schedule)))); break;
  }
}
