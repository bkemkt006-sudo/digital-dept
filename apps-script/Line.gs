/**
 * 數位發展部 LINE 機器人（跟 Code.gs 放在同一個 Apps Script 專案）
 * 設定：「專案設定 → 指令碼屬性」新增 LINE_TOKEN＝Messaging API 的 Channel access token。
 * LINE Developers 的 Webhook URL 填這個專案的網頁應用程式網址（…/exec）。
 *
 * 同仁：按圖文選單「綁定通知」綁定自己（後台用：傳「綁定 姓名或外號」也可以，聊天室不教）（每人綁幾支 LINE 不設上限，記在試算表「LINE綁定」分頁，刪列＝解除）；
 *       自己的申請每個狀態都通知，部門主管收部屬申請的核准、退回、結案。「查進度」看自己（和部屬）的申請。
 * 主管／數位發展部：不用 PIN，LINE 綁定的名字在 Code.gs 的 USERS 名單上，就能在 LINE 核准、退回、排程、改進度（電腦上的網頁管理頁仍用 PIN）。
 * 主管、數位發展部（guarded）綁 LINE 要輸入綁定碼（數位發展部在後台產生，一人一組、不會過期，一個人的幾支 LINE 都用同一組）；電腦輸入同一組綁定碼（或 LINE 掃碼）登入後記住那台電腦（「電腦登入」分頁）。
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
  const d0 = addDays(nowLocal().slice(0, 10), 7), planned = Object.assign({}, rec, { status: '排程中', plan: { owner: ex.name, start: d0, end: addDays(d0, 4) } });
  const day = meetCalDays().filter(d => d > nowLocal().slice(0, 10))[0], asked = Object.assign({}, planned, { meet: { at: day + 'T10:00', by: ex.name, ok: false } });
  const samples = {
    選單: helpMsg({ who: ex.name, me: ex }),
    待審核卡: withSender(cardFor(rec, { who: '高苗琳', me: null }), SENDER.approver),
    數位主管審核卡: withSender(cardFor(Object.assign({}, rec, { stage: 1 }), { who: approverName(), me: USERS.find(u => u.role === 'approver') }), SENDER.approver),
    進行中卡: cardFor(Object.assign({}, rec, { status: '進行中', stage: 2, plan: { owner: ex.name, start: '2026-12-04', end: '2026-12-09' },
      files: [{ name: 'a.png' }, { name: 'b.xlsx' }], filesUrl: 'https://drive.google.com/drive/folders/example' }), { who: ex.name, me: ex }),
    退回卡: withSender(cardFor(Object.assign({}, rec, { status: '退回', rejectAt: 0, review: { note: '資料不足' } }), { who: rec.summary.name, me: null }, id + '\n已退回'), SENDER.alert),
    清單: cards([rec, rec], { who: '高苗琳', me: null }, '待你審核 2 張'),
    排程卡: planCard(id, '1/2', '請選擇開始日期', '最快空檔', '12/05（五）', picker('選擇開始日', 'a=pstart&id=' + id)),
    退回原因卡: rejectCard(id),
    回覆小卡: noticeCard('ok', id + ' 已核准', '已轉給 數位發展部主管 審核', [QR_PROGRESS()], SENDER.approver),
    使用說明: guideMsg(),
    排程空檔: scheduleMsg({ who: ex.name, me: ex }),
    排程空檔同仁版: scheduleMsg({ who: '邱昱華', me: null }),
    選面談日期卡: meetPickCard(planned),
    選面談時段卡: meetTimeCard(planned, day),
    面談請確認: meetAskCard(asked),
    面談待確認卡: cardFor(asked, { who: rec.summary.name, me: null }),
    數位發展部待選面談卡: cardFor(planned, { who: ex.name, me: ex }),
    免面談卡: cardFor(Object.assign({}, planned, { meet: { skip: true, by: ex.name, was: '' } }), { who: ex.name, me: ex }),
    還沒綁定: bindNeeded(),
    面談約好通知: meetDoneCard(Object.assign({}, asked, { meet: { at: asked.meet.at, by: ex.name, ok: true } }), 'ok'),
    面談不行通知: meetDoneCard(Object.assign({}, asked, { meet: { at: '', no: true, was: asked.meet.at } }), 'no')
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
  if (st === '退回') return who && who === (rec.summary || {}).name ? [{ type: 'uri', label: '修改後重送', uri: 'https://liff.line.me/' + LIFF_ID + '?edit=' + encodeURIComponent(id) }] : [];
  const m = rec.meet || {}, mine = who && who === (rec.summary || {}).name && !(me && me.role === 'executor');
  const live = ['排程中', '進行中', '待驗收'].indexOf(st) >= 0, now = nowLocal();
  if (mine && live && m.at && m.at > now)                // 申請人：面談時間等他確認；確認過了、時間還沒到也能說要改
    return m.ok === false ? meetAskActs(rec) : [pb('面談要改時間', 'a=cno&id=' + id + '&at=' + m.at, id + ' 面談要改時間')];
  if (!me || me.role !== 'executor') return [];
  const close = pb('直接結案', 'a=close&id=' + id + '&from=' + st, id + ' 直接結案');   // 還沒到待驗收也能結案：一按就結（from＝卡片當時的狀態）
  if (st === '已核准') return [pb('排程', 'a=plan&id=' + id, '排程 ' + id), close];
  const acts = st === '排程中' ? [pb('開始進行', 'a=status&s=進行中&id=' + id, id + ' 進行中'), pb('重新排程', 'a=plan&id=' + id, '排程 ' + id)]
    : st === '進行中' ? [pb('待驗收', 'a=status&s=待驗收&id=' + id, id + ' 待驗收')]
    : st === '待驗收' ? [pb('結案', 'a=status&s=已結案&id=' + id, id + ' 結案')] : [];
  if (live && !(m.at && m.ok !== false && m.at <= now)) { // 數位發展部：選／改面談時間（約好的面談過了就不給）；還沒選排最前面
    const b = pb(m.at ? '改面談時間' : '選面談時間', 'a=xpick&id=' + id, (m.at ? '改面談時間 ' : '選面談時間 ') + id);
    const skip = !m.skip && !(m.at && m.ok !== false) ? [pb('免面談', 'a=xskip&id=' + id, id + ' 免面談')] : [];   // 已經談過：不用約，直接通知申請人排程
    if (m.at || m.skip) acts.push.apply(acts, [b].concat(skip)); else acts.unshift.apply(acts, [b].concat(skip));
  }
  if (st === '排程中' || st === '進行中') acts.push(close);
  return acts;
}
/* 申請人確認面談時間的兩顆按鈕（帶上時間：按到舊卡片不會確認到改過的時間） */
function meetAskActs(rec) {
  const at = rec.meet.at;
  return [pb('可以', 'a=cok&id=' + rec.id + '&at=' + at, rec.id + ' 面談 ' + meetText(at) + ' 可以'), pb('這個時間不行', 'a=cno&id=' + rec.id + '&at=' + at, rec.id + ' 面談 ' + meetText(at) + ' 不行')];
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
  const rows = [], m = rec.status !== '已結案' && rec.meet || {};
  if (m.at) rows.push(kv('面談', meetText(m.at) + (m.ok === false ? '（待確認）' : '')));
  else if (m.no) rows.push(kv('面談', '時間不行，待重選'));
  else if (m.skip) rows.push(kv('面談', '免面談'));
  else if (p && p.start && ['排程中', '進行中', '待驗收'].indexOf(rec.status) >= 0) rows.push(kv('面談', '待數位發展部選時間'));
  if (p && p.start) { rows.push(kv('排程', md(p.start) + '～' + md(p.end))); rows.push(kv('負責', callName(p.owner))); }
  if (back && rv && rv.note) rows.push(kv('退回原因', rv.note));
  if (rec.status === '待主管審核' && rec.lastReject && rec.lastReject.note) rows.push(kv('上次退回', rec.lastReject.note + '（' + (rec.lastReject.by ? callName(rec.lastReject.by) + '退回，' : '') + '已修改重送）'));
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
  } else if (acts.length >= 2) {                        // 前兩顆並排，其他另起一行
    const red = acts[1].label === '退回' || acts[1].label === '這個時間不行';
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
    step('1', '綁定通知', ['第一次用先點圖文選單「綁定通知」。', '系統會從你的 LINE 認出你是誰，按「是我，綁定」就好；之後申請的審核和進度都會在 LINE 通知你。', '主管要再輸入數位發展部給的綁定碼；用電腦送單也是輸入這組綁定碼。'],
      [softBtn({ type: 'uri', label: '綁定通知', uri: 'https://liff.line.me/' + LIFF_ID + '/bind.html' }, '#16A34A', '#FFFFFF')]),
    step('2', '填需求單', ['點圖文選單「填需求單」。', '從 LINE 打開，申請人會自動帶好，填完內容按「送出申請」。'],
      [softBtn({ type: 'uri', label: '填需求單', uri: 'https://liff.line.me/' + LIFF_ID }, '#16A34A', '#FFFFFF')]),
    step('3', '主管審核', ['送出後依序給部門主管、數位發展部主管審核。', '輪到誰，誰的 LINE 就會收到卡片，按「核准」才往下一關。', '被退回會通知你原因，按「修改後重送」改好再送，回到退回的人那裡審。']),
    step('4', '排程與通知', ['全部核准後由數位發展部排程。', '排好後數位發展部會選一個面談時間請你確認（已經談過的免面談）；時間不行就按「這個時間不行」，會再選一個給你。', '開始、完成都會在 LINE 通知你。', '想知道最快哪天能開工，按「排程空檔」。'], [msgBtn('排程空檔')]),
    step('5', '查進度', ['「查進度」：看你的申請走到哪一關。', '「待辦審核」：只列要你處理的單（主管審核用）。'],
      [softBtn({ type: 'uri', label: '看動畫教學', uri: SITE + 'guide.html' }, '#16A34A', '#FFFFFF'), msgBtn('查進度')].map((b, i) => i ? Object.assign(b, { margin: 'sm' }) : b))
  ];
  list.forEach(b => { if (!b.footer) delete b.footer; });
  return { type: 'flex', altText: '使用說明：綁定通知 → 填需求單 → 主管審核 → 排程與通知 → 查進度', contents: { type: 'carousel', contents: list } };
}

/* 排程空檔：最快可開始、小案最快＋從這週起四週（週一到週五）每天能不能接；數位發展部自己看的那張是「編輯」（開排程日曆頁點日子改） */
function scheduleCard(noFoot, v) {
  const s = schedule(), exec = !!(v && v.me && v.me.role === 'executor');
  const cell = (t, bg, fg, bold, line) => {
    const b = { type: 'box', layout: 'vertical', flex: 1, cornerRadius: '4px', paddingTop: '5px', paddingBottom: '5px', backgroundColor: bg,
      contents: [{ type: 'text', text: t, size: 'xxs', align: 'center', color: fg, weight: bold ? 'bold' : 'regular' }] };
    if (line) { b.borderWidth = '1px'; b.borderColor = line; }
    return b;
  };
  const weeks = [{ type: 'box', layout: 'horizontal', spacing: 'xs', contents: ['一', '二', '三', '四', '五'].map(w => cell(w, PAPER, MUTED)) }];
  // 綠＝最快可開始、白底框線＝空檔、黃＝可接小案、灰＝滿、今天以前淡掉；三種要一眼分得出來
  const days = s.days.slice(0, 20);
  for (let i = 0; i < days.length; i += 5) weeks.push({ type: 'box', layout: 'horizontal', spacing: 'xs', contents: days.slice(i, i + 5).map(x => {
    const d = x.d;
    if (d === s.earliest) return cell(md(d), '#16A34A', '#FFFFFF', true);
    if (x.st === 'past') return cell(md(d), PAPER, '#C9C2B6');
    if (x.st === 'small') return cell(md(d), '#FEF3C7', '#92400E', true, '#FCD34D');
    if (x.st === 'full') return cell(md(d), '#E5E7EB', '#6B7280');
    return cell(md(d), '#FFFFFF', INK, false, '#D1FAE5');
  }) });
  const note = (s.lastEnd ? '目前排到 ' + md(s.lastEnd) : '目前沒有排程') + (s.queue ? '，前面還有 ' + s.queue + ' 張等審核或排程' : '');
  const small = s.small && s.small < s.earliest ? md(s.small) + '（' + weekday(s.small) + '）' : '';
  const btn = exec ? softBtn({ type: 'uri', label: '編輯（標可不可以接）', uri: 'https://liff.line.me/' + LIFF_ID + '/schedule.html?edit=1' }, '#16A34A', '#FFFFFF')
    : softBtn({ type: 'uri', label: '填需求單', uri: 'https://liff.line.me/' + LIFF_ID }, '#16A34A', '#FFFFFF');
  return { type: 'flex', altText: '排程空檔：最快可開始 ' + md(s.earliest) + '（' + weekday(s.earliest) + '）' + (small ? '，小案最快 ' + small : ''), contents: { type: 'bubble', size: 'mega',
    styles: { body: { backgroundColor: PAPER }, footer: { backgroundColor: PAPER, separator: true, separatorColor: '#D1FAE5' } },
    header: { type: 'box', layout: 'vertical', paddingAll: '0px', contents: [topBar('#16A34A'), headRow('#ECFDF3', '#166534', '排程空檔', '週一～週五')] },
    body: { type: 'box', layout: 'vertical', spacing: 'xs', paddingAll: '14px', contents: [
      { type: 'text', text: '最快可開始', size: 'xs', color: MUTED },
      { type: 'text', text: md(s.earliest) + '（' + weekday(s.earliest) + '）', size: 'xl', weight: 'bold', color: '#166534' }]
      .concat(small ? [{ type: 'box', layout: 'baseline', spacing: 'sm', margin: 'sm', contents: [
        { type: 'text', text: '小案最快', size: 'xs', color: '#92400E', flex: 0 },
        { type: 'text', text: small, size: 'md', weight: 'bold', color: '#92400E', flex: 0 }] }] : [])
      .concat([
      { type: 'text', text: note, size: 'xs', color: '#374151', wrap: true, margin: 'sm' },
      { type: 'box', layout: 'vertical', spacing: 'xs', margin: 'md', contents: weeks },
      { type: 'text', text: '綠＝最快可開始，白＝空檔，黃＝可接小案，灰＝滿', size: 'xxs', color: MUTED, margin: 'sm', wrap: true }]) },
    footer: noFoot ? undefined : { type: 'box', layout: 'vertical', paddingAll: '10px', contents: [btn] } } };
}
/* 排程表（並排在數位發展部主管的審核卡右邊，不放「填需求單」） */
function scheduleBubble() { const b = scheduleCard(true).contents; delete b.footer; delete b.styles.footer; return b; }
/* 「排程空檔」的回覆：左邊排程日曆、右邊面談日曆（兩個分開，面談不占排程空檔） */
function scheduleMsg(v) {
  const s = scheduleCard(false, v);
  return { type: 'flex', altText: s.altText + '；右滑看面談日曆', contents: { type: 'carousel', contents: [s.contents, meetCalBubble(v)] } };
}
/* 面談日曆：這週起四週（週一到週五），每天還能約幾個時段；顏色用黃綠跟排程日曆分開。
   數位發展部自己看的那張多一顆「編輯」：開面談日曆頁，點時段標「有事」 */
function meetCalBubble(v) {
  const exec = !!(v && v.me && v.me.role === 'executor'), map = meetSlotMap(''), days = meetCalDays();
  const free = d => MEET_SLOTS.filter(t => map.state(d + 'T' + t) === 'free');
  let first = '';
  days.some(d => { const f = free(d); if (f.length) first = d + 'T' + f[0]; return !!first; });
  const cell = d => {
    const n = free(d).length, past = MEET_SLOTS.every(t => map.state(d + 'T' + t) === 'past');
    const b = { type: 'box', layout: 'vertical', flex: 1, cornerRadius: '4px', paddingTop: '4px', paddingBottom: '4px', backgroundColor: past ? PAPER : n ? '#FFFFFF' : '#E5E7EB', contents: [
      { type: 'text', text: md(d), size: 'xxs', align: 'center', color: past ? '#C9C2B6' : n ? INK : '#6B7280' },
      { type: 'text', text: past ? '—' : n ? n + ' 格' : '滿', size: 'xxs', align: 'center', color: past ? '#C9C2B6' : n ? '#3F6212' : '#6B7280', weight: past ? 'regular' : 'bold' }] };
    if (!past && n) { b.borderWidth = '1px'; b.borderColor = '#BEF264'; }
    return b;
  };
  const weeks = [{ type: 'box', layout: 'horizontal', spacing: 'xs', contents: ['一', '二', '三', '四', '五'].map(w => ({ type: 'text', text: w, size: 'xxs', align: 'center', color: MUTED, flex: 1 })) }];
  for (let i = 0; i < days.length; i += 5) weeks.push({ type: 'box', layout: 'horizontal', spacing: 'xs', contents: days.slice(i, i + 5).map(cell) });
  const url = 'https://liff.line.me/' + LIFF_ID + '/meet.html';
  return { type: 'bubble', size: 'mega',
    styles: { body: { backgroundColor: PAPER }, footer: { backgroundColor: PAPER, separator: true, separatorColor: '#D9F99D' } },
    header: { type: 'box', layout: 'vertical', paddingAll: '0px', contents: [topBar('#84CC16'), headRow('#F7FEE7', '#3F6212', '面談日曆', '週一～週五')] },
    body: { type: 'box', layout: 'vertical', spacing: 'xs', paddingAll: '14px', contents: [
      { type: 'text', text: '最近可約', size: 'xs', color: MUTED },
      { type: 'text', text: first ? meetText(first) : '這四週都約滿了', size: 'xl', weight: 'bold', color: '#3F6212' },
      { type: 'text', text: '面談時間由數位發展部選，選好會在 LINE 請申請人確認。', size: 'xs', color: '#374151', wrap: true, margin: 'sm' },
      { type: 'box', layout: 'vertical', spacing: 'xs', margin: 'md', contents: weeks },
      { type: 'text', text: '數字＝那天還能約幾個時段，灰色＝約滿或有事', size: 'xxs', color: MUTED, margin: 'sm', wrap: true }] },
    footer: { type: 'box', layout: 'vertical', paddingAll: '10px', contents: [softBtn({ type: 'uri', label: exec ? '編輯（標有事）' : '看每個時段', uri: url + (exec ? '?edit=1' : '') }, '#65A30D', '#FFFFFF')] } };
}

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
/* 數位發展部選面談時間 1/2（排程完接著出這張；查進度卡「選／改面談時間」、申請人說不行後的「再選面談時間」也是這張）：
   面談日曆這四週的週一到週五，不限排程期間；已過、約滿、整天標有事的日子不能點，• ＝那天已經有別張單的面談 */
function meetPickCard(rec) {
  const s = rec.summary || {}, p = rec.plan || {}, m = rec.meet || {}, cur = m.at, map = meetSlotMap(rec.id), days = meetCalDays();
  const free = d => MEET_SLOTS.filter(t => map.state(d + 'T' + t) === 'free').length;
  const cell = d => {
    const on = free(d) > 0, pick = cur && cur.slice(0, 10) === d, dot = on && MEET_SLOTS.some(t => map.met[d + 'T' + t]);
    const b = { type: 'box', layout: 'vertical', flex: 1, cornerRadius: '6px', paddingTop: '7px', paddingBottom: '7px',
      backgroundColor: pick ? '#16A34A' : on ? '#F0FDF4' : PAPER,
      contents: [{ type: 'text', text: md(d) + (dot ? '•' : ''), size: 'xs', align: 'center', color: pick ? '#FFFFFF' : on ? '#166534' : '#D1D5DB', weight: on ? 'bold' : 'regular' }] };
    if (on) { b.action = pb(md(d), 'a=xday&id=' + rec.id + '&d=' + d, '面談日期 ' + md(d) + '（' + weekday(d) + '）'); if (!pick) { b.borderWidth = '1px'; b.borderColor = '#86EFAC'; } }
    return b;
  };
  const weeks = [{ type: 'box', layout: 'horizontal', spacing: 'xs', contents: ['一', '二', '三', '四', '五'].map(w => ({ type: 'text', text: w, size: 'xxs', align: 'center', color: MUTED, flex: 1 })) }];
  for (let i = 0; i < days.length; i += 5) weeks.push({ type: 'box', layout: 'horizontal', spacing: 'xs', contents: days.slice(i, i + 5).map(cell) });
  const info = [kv('需求', s.title || '（無標題）'), kv('申請', ((s.dept || '') + ' ' + callName(s.name)).trim())].concat(p.start ? [kv('排程', md(p.start) + '～' + md(p.end))] : [])
    .concat(cur ? [kv('目前', meetText(cur) + (m.ok === false ? '（待確認）' : ''))] : m.no && m.was ? [kv('上次', meetText(m.was) + ' 申請人不行')] : m.skip ? [kv('目前', '免面談')] : []);
  const foot = [{ type: 'button', style: 'link', color: '#65A30D', height: 'sm', action: { type: 'uri', label: '面談日曆（標有事）', uri: 'https://liff.line.me/' + LIFF_ID + '/meet.html?edit=1' } }];
  if (!m.skip) foot.unshift(softBtn(pb('免面談（已經談過）', 'a=xskip&id=' + rec.id, rec.id + ' 免面談'), '#DCFCE7', '#166534'));
  return { type: 'flex', altText: rec.id + (cur ? ' 改面談時間' : ' 請選面談時間'), sender: SENDER.schedule, contents: { type: 'bubble', size: 'mega',
    styles: { body: { backgroundColor: PAPER }, footer: { backgroundColor: PAPER, separator: true, separatorColor: '#D1FAE5' } },
    header: { type: 'box', layout: 'vertical', paddingAll: '0px', contents: [topBar('#16A34A'), headRow('#ECFDF3', '#166534', (cur ? '改' : '選') + '面談・1/2 選日期', rec.id)] },
    body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px', contents: [
      { type: 'box', layout: 'vertical', spacing: 'xs', backgroundColor: '#F0FDF4', cornerRadius: '8px', paddingAll: '10px', contents: info },
      { type: 'text', text: !days.some(d => free(d)) ? '這四週沒有可約的時段，請到面談日曆取消幾個「有事」' : cur ? '點一天改面談日期' : '接著選面談時間：點一天', weight: 'bold', size: 'sm', color: INK, wrap: true, margin: 'md' },
      { type: 'box', layout: 'vertical', spacing: 'xs', margin: 'sm', contents: weeks },
      { type: 'text', text: '灰色＝已過、約滿或你標了有事，• ＝那天已有其他面談。選好會請申請人確認。', size: 'xxs', color: MUTED, wrap: true, margin: 'sm' }] },
    footer: { type: 'box', layout: 'vertical', paddingAll: '10px', spacing: 'xs', contents: foot } } };
}
/* 數位發展部選面談時間 2/2：點時段（已過的、別張單約走的、標了有事的變灰不能點） */
function meetTimeCard(rec, d) {
  const map = meetSlotMap(rec.id), cur = rec.meet && rec.meet.at;
  const btn = t => {
    const at = d + 'T' + t, st = map.state(at);
    if (st !== 'free') return { type: 'box', layout: 'vertical', flex: 1, backgroundColor: '#F3F4F6', cornerRadius: '8px', paddingTop: '9px', paddingBottom: '9px', paddingStart: '10px', paddingEnd: '10px', justifyContent: 'center', alignItems: 'center',
      contents: [{ type: 'text', text: t + (st === 'meet' ? ' 已約' : st === 'busy' ? ' 有事' : ''), size: 'xs', align: 'center', color: '#9CA3AF', wrap: true }] };
    return softBtn(pb(t, 'a=xtime&id=' + rec.id + '&at=' + at, '面談 ' + md(d) + '（' + weekday(d) + '）' + t), at === cur ? '#16A34A' : '#DCFCE7', at === cur ? '#FFFFFF' : '#166534');
  };
  const rows = [0, 3].map(i => ({ type: 'box', layout: 'horizontal', spacing: 'sm', contents: MEET_SLOTS.slice(i, i + 3).map(btn) }));
  return { type: 'flex', altText: rec.id + ' 面談：' + md(d) + '（' + weekday(d) + '）請選時段', sender: SENDER.schedule, contents: { type: 'bubble', size: 'mega',
    styles: { body: { backgroundColor: PAPER }, footer: { backgroundColor: PAPER, separator: true, separatorColor: '#D1FAE5' } },
    header: { type: 'box', layout: 'vertical', paddingAll: '0px', contents: [topBar('#16A34A'), headRow('#ECFDF3', '#166534', (cur ? '改' : '選') + '面談・2/2 選時段', rec.id)] },
    body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px', contents: [
      { type: 'text', text: md(d) + '（' + weekday(d) + '）', size: 'xl', weight: 'bold', color: '#166534' }].concat(rows).concat([
      { type: 'text', text: '灰色＝已過、別張單約走或你標了有事', size: 'xxs', color: MUTED, margin: 'sm' }]) },
    footer: { type: 'box', layout: 'vertical', paddingAll: '10px', contents: [
      { type: 'button', style: 'link', color: '#16A34A', height: 'sm', action: pb('換一天', 'a=xpick&id=' + rec.id, '換一天') }] } } };
}
/* 面談請確認（數位發展部選好就推給申請人，排程期間也寫在這張，不另外推）：可以／這個時間不行 */
function meetAskCard(rec) {
  const s = rec.summary || {}, p = rec.plan || {}, at = rec.meet.at, a = meetAskActs(rec);
  return { type: 'flex', altText: rec.id + (p.start ? ' 已排程 ' + md(p.start) + '～' + md(p.end) + '，' : ' ') + '面談 ' + meetText(at) + '，請確認可不可以', sender: SENDER.schedule, contents: { type: 'bubble', size: 'kilo',
    styles: { body: { backgroundColor: PAPER }, footer: { backgroundColor: PAPER, separator: true, separatorColor: '#D1FAE5' } },
    header: { type: 'box', layout: 'vertical', paddingAll: '0px', contents: [topBar('#16A34A'), headRow('#ECFDF3', '#166534', '面談・請確認', rec.id)] },
    body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px', contents: [
      { type: 'text', text: s.title || '（無標題）', weight: 'bold', size: 'sm', color: INK, wrap: true, maxLines: 2 },
      { type: 'text', text: meetText(at), weight: 'bold', size: 'xl', color: '#166534', margin: 'md' },
      { type: 'text', text: '這個時間面談可以嗎？不行的話數位發展部會再選一個給你。', size: 'xs', color: '#374151', wrap: true },
      { type: 'box', layout: 'vertical', spacing: 'xs', margin: 'md', backgroundColor: '#F0FDF4', cornerRadius: '8px', paddingAll: '10px',
        contents: (p.start ? [kv('排程', md(p.start) + '～' + md(p.end)), kv('負責', callName(p.owner))] : [kv('負責', callName(rec.meet.by))]) }] },
    footer: { type: 'box', layout: 'vertical', spacing: 'xs', paddingAll: '10px', contents: [
      { type: 'box', layout: 'horizontal', spacing: 'sm', contents: [softBtn(a[0], '#16A34A', '#FFFFFF'), softBtn(a[1], '#FEE2E2', '#B91C1C')] },
      { type: 'button', style: 'link', color: '#16A34A', height: 'sm', action: { type: 'uri', label: '看詳細', uri: 'https://liff.line.me/' + LIFF_ID + '/track.html?id=' + encodeURIComponent(rec.id) } }] } } };
}
/* 申請人回覆後推給數位發展部：ok＝面談約好了、no＝這個時間不行（附「再選面談時間」） */
function meetDoneCard(rec, kind) {
  const s = rec.summary || {}, m = rec.meet || {}, no = kind === 'no', at = no ? m.was : m.at;
  const body = [{ type: 'text', text: s.title || '（無標題）', weight: 'bold', size: 'sm', color: INK, wrap: true, maxLines: 2 }];
  if (at) body.push({ type: 'text', text: meetText(at), weight: 'bold', size: 'xl', color: no ? '#B91C1C' : '#166534', margin: 'md', decoration: no ? 'line-through' : 'none' });
  body.push({ type: 'text', size: 'xs', color: '#374151', wrap: true, text: no ? callName(s.name) + ' 這個時間不行，請再選一個面談時間。' : '申請人：' + ((s.dept || '') + ' ' + callName(s.name)).trim() + ' 確認可以' });
  const foot = [{ type: 'button', style: 'link', color: '#16A34A', height: 'sm', action: { type: 'uri', label: '看詳細', uri: 'https://liff.line.me/' + LIFF_ID + '/track.html?id=' + encodeURIComponent(rec.id) } }];
  if (no) foot.unshift(softBtn(pb('再選面談時間', 'a=xpick&id=' + rec.id, '再選面談時間 ' + rec.id), '#16A34A', '#FFFFFF'));
  return { type: 'flex', altText: rec.id + (no ? ' 面談時間不行' : ' 面談約好了') + (at ? '：' + meetText(at) : ''), sender: no ? SENDER.alert : SENDER.schedule, contents: { type: 'bubble', size: 'kilo',
    styles: { body: { backgroundColor: PAPER }, footer: { backgroundColor: PAPER, separator: true, separatorColor: '#D1FAE5' } },
    header: { type: 'box', layout: 'vertical', paddingAll: '0px', contents: [topBar(no ? '#EF4444' : '#22C55E'), headRow(no ? '#FEE2E2' : '#ECFDF3', no ? '#B91C1C' : '#166534', no ? '面談時間不行' : '面談約好了', rec.id)] },
    body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px', contents: body },
    footer: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '10px', contents: foot } } };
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
const BIND_SHEET = 'LINE綁定', NICK_SHEET = '外號';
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
function nameOf(uid) {
  if (/^pin:/.test(String(uid || ''))) return String(uid).slice(4);   // 電腦用綁定碼登入的金鑰：直接是那個人（不是 LINE）
  const b = bindRows().find(x => x.uid === uid); return b ? b.name : '';
}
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
/* 身分要確實的人：USERS（黃淑芬、數位發展部）、組織圖上的主管、名單上但不在組織圖的人（外號分頁的董事長、總經理、總監）。
   綁 LINE 要綁定碼（bindPerson）；用他們的名字送單要是本人（Code.gs submitAs）。讀不到組織圖就先擋下，不當成一般同仁放行 */
function guarded(n) {
  n = String(n || '').trim();
  if (!n) return false;
  if (USERS.some(u => u.name === n)) return true;
  if (!orgData().length) throw new Error('讀不到組織圖，請稍後再試');
  return isSupervisor(n) || (orgNames().indexOf(n) < 0 && nickRows().some(r => r[1] === n));
}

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
/* 綁定：同一個 LINE 只能綁一個人；每人綁幾支 LINE 不設上限（2026-12-07 使用者決定）。主管（guarded）要帶綁定碼；綁定碼到期前可以重複用（同一個人的幾支 LINE 用同一組），要作廢就在後台重新產生 */
function bindPerson(uid, name, display, code) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const rows = bindRows(), mine = rows.find(b => b.uid === uid);
    if (mine) { if (mine.name === name) return { already: true }; throw new Error('這個 LINE 已綁定「' + mine.name + '」，要換人請先傳「解除綁定」'); }
    if (guarded(name)) checkCode(name, code);
    bindTab().appendRow([name, uid, display || '', fmtTime(Date.now())]);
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
    sessRows().filter(x => x.uid === uid).reverse().forEach(x => sessTab().deleteRow(x.row));   // 這支 LINE 登入過的電腦一起登出
    return rows.length;
  } finally { lock.releaseLock(); }
}
function fmtTime(ms) { return Utilities.formatDate(new Date(ms), Session.getScriptTimeZone() || 'Asia/Taipei', 'yyyy/MM/dd HH:mm'); }
/* 試算表裡的時間（yyyy/MM/dd HH:mm，台灣時間；試算表可能自動轉成日期）→ 毫秒 */
function cellTime(v) {
  if (v && typeof v.getTime === 'function') return v.getTime();
  const m = String(v || '').match(/^(\d{4})\/(\d{1,2})\/(\d{1,2}) (\d{1,2}):(\d{2})/);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 8, +m[5]) : 0;
}

/* ---------- 主管綁定碼：試算表「綁定碼」（姓名｜綁定碼｜產生時間｜到期時間） ----------
   一人一組六位數，數位發展部在後台產生、當面交給本人；等於主管的 PIN：綁 LINE、電腦登入都用它。
   不會過期（2026-12-07 起；到期時間欄不再看），重新產生會蓋掉舊的。輸錯 5 次鎖那個名字 10 分鐘（只鎖那個名字） */
const CODE_SHEET = '綁定碼';
function codeTab() { return tab(CODE_SHEET, ['姓名', '綁定碼', '產生時間', '到期時間']); }
function codeRows() {
  const sh = codeTab(), n = sh.getLastRow() - 1;
  return n > 0 ? sh.getRange(2, 1, n, 4).getValues().map((r, i) => ({ name: String(r[0]).trim(), code: String(r[1]).trim(), until: cellTime(r[3]), row: i + 2 })).filter(r => r.name && r.code) : [];
}
/* 驗綁定碼：對了回傳那一列，不對就丟錯誤 */
function checkCode(name, code) {
  const c = half(code).replace(/\s+/g, '');
  if (!c) { const e = new Error('「' + name + '」要輸入綁定碼，請跟數位發展部拿'); e.needCode = true; throw e; }
  const cache = CacheService.getScriptCache(), k = 'cfail:' + name, fails = +(cache.get(k) || 0);
  if (fails >= 5) throw new Error('綁定碼錯太多次，請 10 分鐘後再試');
  const hit = codeRows().find(r => r.name === name && r.code === c);
  if (!hit) { cache.put(k, String(fails + 1), 600); const e = new Error('綁定碼不正確，請跟數位發展部確認'); e.needCode = true; throw e; }
  cache.remove(k);
  return hit.row;
}
/* 只用綁定碼認人（電腦綁定頁只打數字，2026-12-09）：對到剛好一個人就回他的名字。
   沒有名字可以鎖，所以錯誤次數全公司一起算：10 分鐘內錯 20 次先停 10 分鐘 */
function codeOwner(code) {
  const c = half(code).replace(/\s+/g, '');
  if (!/^\d{6}$/.test(c)) { const e = new Error('請輸入六位數字的綁定碼'); e.needCode = true; throw e; }
  const cache = CacheService.getScriptCache(), k = 'cfail:*', fails = +(cache.get(k) || 0);
  if (fails >= 20) throw new Error('綁定碼錯太多次，請 10 分鐘後再試');
  const hits = codeRows().filter(r => r.code === c && guarded(r.name));
  if (hits.length !== 1) { cache.put(k, String(fails + 1), 600); const e = new Error('綁定碼不正確，請跟數位發展部確認'); e.needCode = true; throw e; }
  return hits[0].name;
}
/* 產生某人的綁定碼（後台按鈕用；也可以在編輯器執行 bindCodeLog） */
function bindCodeFor(name) {
  name = String(name || '').trim();
  if (knownNames().indexOf(name) < 0 && !USERS.some(u => u.name === name)) throw new Error('名單上沒有「' + name + '」');
  if (!guarded(name)) throw new Error('「' + name + '」不用綁定碼，直接綁定就可以');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = codeTab(), now = Date.now();
    const rows = codeRows(), used = rows.filter(r => r.name !== name).map(r => r.code);
    rows.filter(r => r.name === name).reverse().forEach(r => sh.deleteRow(r.row));   // 蓋掉舊的
    let code = '';
    do code = String(100000 + parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 8), 16) % 900000);   // 六位數、不以 0 開頭（試算表不會吃掉開頭的 0）
    while (used.indexOf(code) >= 0);                     // 不跟別人的重複（只打數字就能認出是誰）
    sh.appendRow([name, code, fmtTime(now), '不會過期']);
    return code;
  } finally { lock.releaseLock(); }
}
/* 在編輯器執行：把下面的名字改成要產生的人 */
function bindCodeLog() { const name = '黃淑芬'; console.log(name + ' 的綁定碼：' + bindCodeFor(name) + '（不會過期，綁 LINE、電腦登入都用這組）'); }
/* 瀏覽器字串縮成「Chrome・Windows」這種給人看的 */
function uaShort(ua) {
  ua = String(ua || '');
  const b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  const o = /Windows/.test(ua) ? 'Windows' : /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  return [b, o].filter(String).join('・') || '不明的瀏覽器';
}
/* 後台清單：每位要綁定碼的人已經綁了幾支 LINE、有沒有還沒過期的綁定碼；lines＝綁了哪幾支 LINE（顯示名稱、綁定時間）、pcs＝登入了哪幾台電腦（瀏覽器、登入時間、到期），不給 LINE ID 和金鑰 */
function bindCodeList() {
  const names = USERS.map(u => u.name), add = n => { n = String(n || '').trim(); if (n && names.indexOf(n) < 0) names.push(n); };
  orgData().forEach(d => { Object.keys(d.bosses).forEach(k => add(d.bosses[k])); add(d.manager); });
  const org = orgNames(); nickRows().forEach(r => { if (org.indexOf(r[1]) < 0) add(r[1]); });
  const codes = codeRows(), now = Date.now(), when = v => { const t = cellTime(v); return t ? fmtTime(t) : ''; };
  const grid = (sh, w) => { const k = sh.getLastRow() - 1; return k > 0 ? sh.getRange(2, 1, k, w).getValues() : []; };
  const binds = grid(bindTab(), 4).filter(r => String(r[0]).trim() && String(r[1]).trim()), sess = grid(sessTab(), 6).filter(r => String(r[1]).trim() && cellTime(r[4]) > now);
  return names.map(n => { const c = codes.find(r => r.name === n), mine = binds.filter(r => String(r[0]).trim() === n);
    return { name: n, bound: mine.length, code: c ? c.code : '',
      lines: mine.map(r => ({ display: String(r[2] || '').slice(0, 40), at: when(r[3]) })),
      pcs: sess.filter(r => String(r[0]).trim() === n).map(r => ({ ua: uaShort(r[5]), at: when(r[3]), pin: /^pin:/.test(String(r[1])),
        until: cellTime(r[4]) - now > 3650 * 864e5 ? '' : when(r[4]) })) }; });   // 綁定碼登入的不會過期，不寫到哪天
}

/* ---------- 電腦掃碼登入：試算表「電腦登入」（姓名｜LINE ID｜金鑰｜登入時間｜到期時間｜瀏覽器），刪列＝那台電腦登出 ----------
   電腦用 LINE 登入（手機掃 QR 碼）後，後端發一把金鑰給那台電腦的瀏覽器記著（SESS_DAYS 天），之後不用再掃。
   金鑰只認「哪一支 LINE」，是誰照樣看綁定（解除綁定就失效）。試算表只存金鑰的雜湊，看得到試算表也冒用不了
   主管也可以在電腦直接輸入綁定碼登入（pcCode，2026-12-07 起申請單只用這個）：LINE ID 欄寫「pin:姓名」，不會過期，重新產生綁定碼也不影響 */
const SESS_SHEET = '電腦登入', SESS_DAYS = 90, SESS_MAX = 5, SESS_FOREVER = 36500;
function sessTab() { return tab(SESS_SHEET, ['姓名', 'LINE ID', '金鑰', '登入時間', '到期時間', '瀏覽器']); }
function sessRows() {
  const sh = sessTab(), n = sh.getLastRow() - 1;
  return n > 0 ? sh.getRange(2, 1, n, 5).getValues().map((r, i) => ({ name: String(r[0]).trim(), uid: String(r[1]).trim(), hash: String(r[2]).trim(), until: cellTime(r[4]), row: i + 2 })).filter(r => r.uid && r.hash) : [];
}
function sessHash(s) { return 's' + Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s)).map(b => ('0' + (b & 255).toString(16)).slice(-2)).join(''); }
/* 金鑰 → LINE ID；過期、被刪、那支 LINE 已經沒綁定都回空字串 */
function sessionUid(session) {
  const s = String(session || '');
  if (s.length < 40) return '';
  const h = sessHash(s), r = sessRows().find(x => x.hash === h);
  return r && r.until > Date.now() && nameOf(r.uid) ? r.uid : '';
}
function sessionNew(uid, name, ua, days) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = sessTab(), now = Date.now(), all = sessRows(), mine = all.filter(x => x.uid === uid && x.until > now);
    const drop = all.filter(x => x.until <= now).concat(mine.slice(0, Math.max(0, mine.length - SESS_MAX + 1)));   // 清過期的；同一支 LINE 最多 SESS_MAX 台，超過踢最舊的
    drop.map(x => x.row).sort((a, b) => b - a).forEach(r => sh.deleteRow(r));
    const key = Utilities.getUuid() + Utilities.getUuid();
    sh.appendRow([name, uid, sessHash(key), fmtTime(now), fmtTime(now + (days || SESS_DAYS) * 864e5), String(ua || '').replace(/^[=+\-@\s]+/, '').slice(0, 150)]);
    return key;
  } finally { lock.releaseLock(); }
}
function sessionEnd(session) {
  const s = String(session || '');
  if (s.length < 40) return 0;
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try { const h = sessHash(s), hit = sessRows().filter(x => x.hash === h).reverse(); hit.forEach(x => sessTab().deleteRow(x.row)); return hit.length; }
  finally { lock.releaseLock(); }
}
/* 綁定頁（bind.html，在 LINE 裡打開）：用 LINE 身分查目前綁定、綁定（只能選組織圖上的人）、解除 */
function webBind(req) {
  if (req.action === 'pcLogout') return { ok: true, removed: sessionEnd(req.session) };   // 這台電腦登出（刪掉金鑰）
  if (req.action === 'pcCode') {                       // 電腦輸入綁定碼登入（主管）：對了發一把不會過期的金鑰
    let name = String(req.name || '').trim();
    if (!name) name = codeOwner(req.code);               // 綁定頁只打數字：用綁定碼認出是誰
    else {
      if (!guarded(name)) throw new Error('「' + name + '」不用登入，直接選名字送單就可以');
      checkCode(name, req.code);
    }
    return { ok: true, name: name, role: roleOf(name), session: sessionNew('pin:' + name, name, req.ua, SESS_FOREVER) };
  }
  let id = req.action === 'whoami' ? lineIdentity(req.idToken) : { uid: lineIdTokenUser(req.idToken), display: null }, via = 'liff';
  if (!id.uid && req.session && (req.action === 'whoami' || req.action === 'lineAct')) { id = { uid: sessionUid(req.session), display: null }; via = /^pin:/.test(id.uid) ? 'pcode' : 'pc'; }   // 電腦登入過：只能看是誰、審核；綁定、解除要當場用 LINE 登入
  const uid = id.uid;
  if (!uid) throw new Error(req.session && !req.idToken ? '這台電腦的登入失效了，請重新登入' : '沒有取得 LINE 身分，請從 LINE 圖文選單的「綁定通知」打開');
  if (req.action === 'pcLogin') {                      // 電腦剛用 LINE 登入（掃碼）：已綁定的人發一把金鑰，這台電腦之後不用再掃
    const name = nameOf(uid);
    if (!name) throw new Error('這個 LINE 還沒綁定，請先綁定');
    return { ok: true, name: name, role: roleOf(name), session: sessionNew(uid, name, req.ua), days: SESS_DAYS };
  }
  if (req.action === 'whoami') {
    const name = nameOf(uid);
    if (name) return { ok: true, name: name, guess: '', choices: [], role: roleOf(name) };   // 已綁定就不用猜
    const all = guessNames(id.display === null ? lineDisplayName(uid) : id.display);
    return { ok: true, name: '', guess: all.length === 1 ? all[0] : '', choices: all.length >= 2 && all.length <= 4 ? all : [], role: '' };
  }
  if (req.action === 'unbindLine') return { ok: true, removed: unbindPerson(uid) };
  if (req.action === 'lineAct') {                      // 詳細頁上的操作：主管核准或退回（輪到他那一關才能審）、申請人回覆面談時間可不可以
    const actor = actorOf(viewerOf(uid));
    if (!actor) throw new Error('請先在 LINE 圖文選單「綁定通知」綁定自己');
    if (['approve', 'reject', 'meetOk', 'meetNo'].indexOf(req.op) < 0) throw new Error('不支援的操作');
    CacheService.getScriptCache().remove('st:' + uid);    // 不再等聊天室的退回原因
    return { ok: true, id: update(actor, { id: req.id, op: req.op, payload: { note: req.note, at: req.at }, src: { via: via, uid: uid } }).item.id };
  }
  if (req.action !== 'bindLine') throw new Error('不支援的操作');
  const name = String(req.name || '').trim();
  if (knownNames().indexOf(name) < 0) throw new Error('請從名單選擇姓名');
  const r = bindPerson(uid, name, lineDisplayName(uid), req.code);   // 主管要帶綁定碼（沒帶或不對：錯誤帶 needCode，綁定頁出現輸入格）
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
  if (st && st.op === 'reject') {                      // 正在等退回原因；傳的是指令或單號就照指令處理、不當成原因
    cache.remove('st:' + uid);
    if (t === '取消') return lineReply(ev.replyToken, noticeCard('info', '已取消退回'));
    if (!/^(查進度|進度|我的申請|待辦|待辦審核|待審核|解除綁定|登出|說明|使用說明|教學|選單|排程空檔|空檔|最快開工)$/.test(t) && !/^(綁定|登入)/.test(t) && !/^[A-Z]{1,6}\d{4}-\d{3,}$/.test(T))
      return act(ev, uid, st.id, 'reject', { note: t });
  }
  let m;
  if (t === '解除綁定') return lineReply(ev.replyToken, unbindPerson(uid) ? noticeCard('info', '已解除綁定') : txt('這個 LINE 沒有綁定。'));
  if ((m = t.match(/^綁定\s*(.*)$/))) return bindByName(ev, uid, m[1]);
  if ((m = T.match(/^(?:查詢?)?\s*([A-Z]{1,6}\d{4}-\d{3,})$/))) return showOne(ev, uid, m[1]);
  if (/^(查進度|進度|我的申請)$/.test(t)) return showMine(ev, uid);
  if (/^(待辦|待辦審核|待審核)$/.test(t)) return showTodo(ev, uid);
  if (/^(說明|使用說明|教學)$/.test(t)) return lineReply(ev.replyToken, guideMsg());
  if (/^(排程空檔|空檔|最快開工)$/.test(t)) return lineReply(ev.replyToken, scheduleMsg(viewerOf(uid)));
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
      { const cur = loadRec(id).status; if (['已核准', '排程中'].indexOf(cur) < 0) return lineReply(ev.replyToken, staleCard(id, cur)); }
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
    case 'status': {
      const cur = loadRec(id).status, from = { 進行中: '排程中', 待驗收: '進行中', 已結案: '待驗收' }[q.s];
      if (from && cur !== from) return lineReply(ev.replyToken, staleCard(id, cur));
      return act(ev, uid, id, 'status', { status: q.s });
    }
    case 'close': case 'closeok': {                    // 數位發展部：還沒到待驗收就結案，一按就結；from＝卡片當時的狀態，對不上就是舊卡片（closeok 是第 34 版確認卡上的按鈕）
      if (actor.role !== 'executor') throw new Error('只有數位發展部可以結案');
      const cur = loadRec(id).status;
      if (['已核准', '排程中', '進行中'].indexOf(cur) < 0 || (q.from && cur !== q.from)) return lineReply(ev.replyToken, staleCard(id, cur));
      return act(ev, uid, id, 'status', { status: '已結案' });
    }
    case 'xpick':                                      // 數位發展部選面談：日曆 → 點一天 → 時段
    case 'xday': {
      if (actor.role !== 'executor') throw new Error('面談時間由數位發展部選，選好會請申請人確認');
      const rec = loadRec(id);
      if (['待主管審核', '退回', '已結案'].indexOf(rec.status) >= 0) throw new Error('主管核准後、結案前才能約面談');
      if (q.a === 'xpick') return lineReply(ev.replyToken, meetPickCard(rec));
      if (meetCalDays().indexOf(q.d || '') < 0) return lineReply(ev.replyToken, meetPickCard(rec));   // 舊卡片上已經過期的日子：給最新的日曆
      return lineReply(ev.replyToken, meetTimeCard(rec, q.d));
    }
    case 'xtime': return act(ev, uid, id, 'meet', { at: q.at || '' });
    case 'xskip': return act(ev, uid, id, 'meetSkip', {});   // 數位發展部：免面談
    case 'cok': return act(ev, uid, id, 'meetOk', { at: q.at || '' });   // 申請人：面談時間可以／不行
    case 'cno': return act(ev, uid, id, 'meetNo', { at: q.at || '' });
    case 'apick': case 'mday': case 'mtime': case 'mno': case 'meet': case 'mset': case 'mok': case 'mchg':  // 舊卡片上的按鈕（以前由申請人自己選面談時間）
      return lineReply(ev.replyToken, noticeCard('info', '面談改成數位發展部先選時間', '選好會在 LINE 請申請人確認可不可以。', [QR_PROGRESS()], SENDER.schedule));
  }
}

function loadRec(id) { const sh = sheet(), r = findRow(sh, id); if (!r) throw new Error('找不到這張單'); return JSON.parse(sh.getRange(r, COLS.length).getValue()); }
function staleCard(id, cur) { return noticeCard('info', id + ' 已經是「' + cur + '」', '這張卡片是舊的，沒有變更。按「查進度」看最新狀態。', [QR_PROGRESS()], SENDER.schedule); }

/* 先檢查、回覆成功才寫入：偽造的事件沒有有效的回覆權杖，回覆失敗就不執行 */
function act(ev, uid, id, op, payload) {
  const actor = actorOf(viewerOf(uid));
  if (!actor) return lineReply(ev.replyToken, noticeCard('warn', '只有主管、數位發展部可以操作', '請先在圖文選單「綁定通知」綁定自己。'));
  const req = { id: id, op: op, payload: payload, src: { via: 'line', uid: uid } };
  const pre = update(actor, req, true).item, nx = reviewerOf(pre);
  const card = {
    approve: () => noticeCard('ok', pre.id + ' 已核准', nx ? '已轉給 ' + callName(nx) + ' 審核' : '已轉給數位發展部排程', [QR_PROGRESS()], SENDER.approver),
    reject: () => noticeCard('warn', pre.id + ' 已退回', '原因：' + payload.note, [QR_PROGRESS()], SENDER.alert),
    plan: () => pre.meet && pre.meet.skip ? noticeCard('ok', pre.id + ' 已排程', md(payload.start) + '～' + md(payload.end) + '，免面談', [QR_PROGRESS()], SENDER.schedule)
      : pre.meet && pre.meet.at ? noticeCard('ok', pre.id + ' 已排程', md(payload.start) + '～' + md(payload.end) + '，面談 ' + meetText(pre.meet.at) + ' 不變', [QR_PROGRESS()], SENDER.schedule)
      : [noticeCard('ok', pre.id + ' 已排程', md(payload.start) + '～' + md(payload.end) + '，接著選面談時間（選好才會通知申請人）', null, SENDER.schedule), meetPickCard(pre)],   // 排程完接著選面談時間
    status: () => noticeCard('ok', pre.id + ' 已改為「' + payload.status + '」', '', [QR_PROGRESS()], SENDER.schedule),
    meet: () => pre.meet ? noticeCard('ok', pre.id + ' 面談 ' + meetText(pre.meet.at), pre.meet.ok ? '' : '已請 ' + callName((pre.summary || {}).name) + ' 確認可不可以', [QR_PROGRESS()], SENDER.schedule) : noticeCard('info', pre.id + ' 已取消面談', '', [QR_PROGRESS()], SENDER.schedule),
    meetSkip: () => noticeCard('ok', pre.id + ' 免面談', actor.name === (pre.summary || {}).name ? '' : '已通知 ' + callName((pre.summary || {}).name) + (pre.plan && pre.plan.start ? '：排程 ' + md(pre.plan.start) + '～' + md(pre.plan.end) : ''), [QR_PROGRESS()], SENDER.schedule),
    meetOk: () => noticeCard('ok', pre.id + ' 面談約好了', meetText(pre.meet.at) + '，已通知數位發展部', [QR_PROGRESS()], SENDER.schedule),
    meetNo: () => noticeCard('info', '已通知數位發展部', '會再選一個面談時間請你確認。', [QR_PROGRESS()], SENDER.schedule)
  }[op]();
  if (!lineReply(ev.replyToken, card)) return;
  try { update(actor, req); } catch (err) { linePush(uid, noticeCard('warn', id + ' 沒有完成', String(err.message || err))); }
}

/* asked＝這次的訊息是回答「請輸入名字」的；找不到就再問一次 */
function bindByName(ev, uid, input, asked) {
  const cache = CacheService.getScriptCache(), wait = () => cache.put('st:' + uid, JSON.stringify({ op: 'bind' }), 600);
  if (!String(input).trim()) {                          // 按「綁定通知」或只傳「綁定」
    const who = nameOf(uid);
    if (who) return lineReply(ev.replyToken, noticeCard('info', '這個 LINE 已綁定「' + who + '」', '要換人請按「綁定通知」解除後再綁。', [QR_BIND(), QR_PROGRESS()]));
    return lineReply(ev.replyToken, bindNeeded());     // 不在聊天室打名字：給綁定頁按鈕，系統從 LINE 認出你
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
  if (guarded(name) && nameOf(uid) !== name)             // 主管要綁定碼：不在聊天室打，到綁定頁輸入
    return lineReply(ev.replyToken, noticeCard('info', '「' + name + '」要用綁定碼綁定', '按「綁定通知」，在綁定頁選自己、輸入數位發展部給你的綁定碼。', [QR_BIND()]));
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

const NOT_BOUND = () => bindNeeded();
const QR_BIND = () => qrItem({ type: 'uri', label: '綁定通知', uri: RM_ACT.bind.uri }, 'bind');
/* 還沒綁定：給「綁定通知」按鈕（開綁定頁，系統從 LINE 認出你，按一下就綁好） */
function bindNeeded() {
  return { type: 'flex', altText: '還沒綁定：按「綁定通知」', quickReply: { items: [QR_BIND()] }, contents: { type: 'bubble', size: 'kilo',
    styles: { body: { backgroundColor: PAPER }, footer: { backgroundColor: PAPER } },
    body: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px', contents: [
      { type: 'text', text: '還沒綁定', weight: 'bold', size: 'md', color: INK },
      { type: 'text', text: '按下面「綁定通知」，系統會從你的 LINE 認出你，按一下就綁好。', size: 'xs', color: MUTED, wrap: true }] },
    footer: { type: 'box', layout: 'vertical', paddingAll: '10px', contents: [softBtn({ type: 'uri', label: '綁定通知', uri: RM_ACT.bind.uri }, '#16A34A', '#FFFFFF')] } } };
}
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
  const toReviewer = alt => {
    const n = reviewerOf(rec), v = { who: n, me: USERS.find(u => u.name === n) || null };
    if (n) uidsOf(n).forEach(u => linePush(u, withSender(cardFor(rec, v, alt || head + '\n等你審核'), SENDER.approver)));
  };
  const toExec = () => USERS.filter(u => u.role === 'executor').forEach(ex =>
    uidsOf(ex.name).forEach(u => linePush(u, withSender(cardFor(rec, { who: ex.name, me: ex }, head + '\n已核准，請排程'), SENDER.schedule))));
  const toExecCard = msg => USERS.filter(u => u.role === 'executor').forEach(ex => uidsOf(ex.name).forEach(u => linePush(u, msg)));
  switch (op) {
    case 'submit': if (rec.status === '待主管審核') toReviewer(); else toExec(); break;
    case 'approve':
      if (rec.status === '待主管審核') { toReviewer(); break; }   // 還有下一關
      { const t = head + '\n已核准，等待排程。'; send(own, t, SENDER.schedule); send(boss, t, SENDER.schedule); toExec(); }
      break;
    case 'reject': { const t = head + '\n已退回：' + ((rec.review || {}).note || '');
      own.forEach(u => linePush(u, withSender(cardFor(rec, { who: s.name, me: null }, t + '，可以修改後重送'), SENDER.alert))); send(boss, t, SENDER.alert); break; }
    case 'resubmit': if (rec.status === '待主管審核') toReviewer(head + '\n修改後重送，等你審核'); else toExec(); break;
    case 'plan':                                         // 排好：還沒約面談先不推，等數位發展部接著選好面談時間，排程和面談放同一張推（省一則）；重新排程（已經有面談）才單獨推
      if (rec.meet && (rec.meet.at || rec.meet.skip)) own.forEach(u => linePush(u, withSender(cardFor(rec, { who: s.name, me: USERS.find(x => x.name === s.name) || null },
        head + '\n已排程：' + md(rec.plan.start) + '～' + md(rec.plan.end) + '（' + callName(rec.plan.owner) + '），' + (rec.meet.skip ? '免面談' : '面談 ' + meetText(rec.meet.at) + (rec.meet.ok === false ? '（待你確認）' : ''))), SENDER.schedule)));
      break;
    case 'meetSkip': { const p = rec.plan || {}, was = (rec.meet || {}).was;   // 免面談：把還沒推的排程通知推給申請人；原本約了時間就說取消
      send(own, head + '\n' + (p.start ? '已排程：' + md(p.start) + '～' + md(p.end) + '（' + callName(p.owner) + '），' : '') + '免面談' + (was ? '，原本約的 ' + meetText(was) + ' 取消' : ''), SENDER.schedule);
      break; }
    case 'status': { const t = head + '\n狀態：' + rec.status; send(own, t, SENDER.schedule); if (rec.status === '已結案') send(boss, t, SENDER.schedule); break; }
    case 'meet':                                         // 數位發展部選好面談時間 → 推給申請人確認；取消 → 告訴申請人
      if (rec.meet && rec.meet.at) own.forEach(u => linePush(u, meetAskCard(rec)));
      else send(own, head + '\n面談取消，數位發展部會再約時間', SENDER.schedule);
      break;
    case 'meetOk': toExecCard(meetDoneCard(rec, 'ok')); break;   // 申請人回覆 → 推給數位發展部
    case 'meetNo': toExecCard(meetDoneCard(rec, 'no')); break;
  }
}
