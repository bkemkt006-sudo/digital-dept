// Apps Script 模擬環境：把 Code.gs + Line.gs + SelfTest.gs 載進同一個 vm，用記憶體試算表、假的 LINE API
const vm = require('vm'), fs = require('fs'), path = require('path'), crypto = require('crypto');

function createEnv(repo, opts) {
  opts = opts || {};
  const state = { sheets: {}, cache: {}, props: Object.assign({ LINE_TOKEN: 'test-token', LINE_LOGIN_CHANNEL_ID: '2012887234' }, opts.props || {}),
    replies: [], pushes: [], mails: [], other: [], logs: [], errors: [], tokens: {}, profiles: {}, files: {}, folders: {}, now: null };
  const now = () => state.now ? new Date(state.now) : new Date();

  function Sheet(name) { this.name = name; this.rows = []; }
  Sheet.prototype.getLastRow = function () { return this.rows.length; };
  Sheet.prototype.appendRow = function (r) { this.rows.push(r.slice()); return this; };
  Sheet.prototype.deleteRow = function (r) { this.rows.splice(r - 1, 1); return this; };
  Sheet.prototype.setFrozenRows = function () { return this; };
  Sheet.prototype.getRange = function (r, c, nr, nc) {
    const sh = this; nr = nr || 1; nc = nc || 1;
    const api = {
      getValues: () => { const o = []; for (let i = 0; i < nr; i++) { const row = sh.rows[r - 1 + i] || []; const a = []; for (let j = 0; j < nc; j++) a.push(row[c - 1 + j] === undefined ? '' : row[c - 1 + j]); o.push(a); } return o; },
      getValue: () => api.getValues()[0][0],
      setValues: v => { for (let i = 0; i < nr; i++) { while (sh.rows.length < r + i) sh.rows.push([]); for (let j = 0; j < nc; j++) sh.rows[r - 1 + i][c - 1 + j] = v[i][j]; } return api; },
      setFontWeight: () => api
    };
    return api;
  };
  const ss = { getSheetByName: n => state.sheets[n] || null, insertSheet: n => (state.sheets[n] = new Sheet(n)) };

  const pad = (n, l) => String(n).padStart(l || 2, '0');
  function formatDate(d, tz, fmt) {
    const t = new Date(d.getTime() + 8 * 3600e3);   // Asia/Taipei
    const map = { yyyy: t.getUTCFullYear(), yy: pad(t.getUTCFullYear() % 100), MM: pad(t.getUTCMonth() + 1), dd: pad(t.getUTCDate()), HH: pad(t.getUTCHours()), mm: pad(t.getUTCMinutes()) };
    return fmt.replace(/'([^']*)'|yyyy|yy|MM|dd|HH|mm/g, (m, lit) => lit !== undefined ? lit : map[m]);
  }
  const blob = (bytes, type, name) => ({ bytes: Buffer.from(bytes), type, name, getDataAsString: function () { return this.bytes.toString('utf8'); }, getBytes: function () { return Array.from(this.bytes); } });
  let fid = 0;
  function Folder(name) { this.id = 'F' + (++fid); this.name = name; this.sub = []; this.files = []; state.folders[this.id] = this; }
  Folder.prototype.getId = function () { return this.id; };
  Folder.prototype.getUrl = function () { return 'https://drive.example/folders/' + this.id; };
  Folder.prototype.createFolder = function (n) { const f = new Folder(n); this.sub.push(f); return f; };
  Folder.prototype.getFoldersByName = function (n) { const l = this.sub.filter(f => f.name === n && !f.trashed); let i = 0; return { hasNext: () => i < l.length, next: () => l[i++] }; };
  Folder.prototype.setTrashed = function (v) { this.trashed = v; };
  Folder.prototype.createFile = function (b) {
    const f = { id: 'X' + (++fid), blob: b, trashed: false, getId() { return this.id; }, getUrl() { return 'https://drive.example/file/' + this.id; }, setTrashed(v) { this.trashed = v; },
      getBlob() { return this.blob; }, getSharingAccess() { return 'PRIVATE'; } };
    this.files.push(f); state.files[f.id] = f; return f;
  };
  const resp = (code, body) => ({ getResponseCode: () => code, getContentText: () => typeof body === 'string' ? body : JSON.stringify(body), getBlob: () => blob(Buffer.from('img'), 'image/png', 'x.png') });
  function fetch(url, o) {
    o = o || {};
    if (url.indexOf('form.json') >= 0) return resp(200, fs.readFileSync(path.join(repo, 'form.json'), 'utf8'));
    if (url.indexOf('oauth2/v2.1/verify') >= 0) { const sub = state.tokens[o.payload.id_token]; return sub ? resp(200, { sub: sub, exp: Math.floor(Date.now() / 1000) + 3600 }) : resp(400, { error: 'invalid' }); }
    if (url.indexOf('/profile/') >= 0) { const u = url.split('/profile/')[1]; return u in state.profiles ? resp(200, { displayName: state.profiles[u] }) : resp(404, {}); }
    const body = o.payload && typeof o.payload === 'string' ? JSON.parse(o.payload) : o.payload;
    if (url.indexOf('message/reply') >= 0) { const ok = /^ok/.test(body.replyToken || ''); if (ok) state.replies.push(body); return resp(ok ? 200 : 400, ok ? {} : { message: 'Invalid reply token' }); }
    if (url.indexOf('message/push') >= 0) { state.pushes.push(body); return resp(200, {}); }
    if (url.indexOf('chat/loading/start') >= 0) return resp(202, {});
    state.other.push({ url: url, method: o.method, body: body });
    return resp(200, {});
  }
  const sandbox = {
    console: { log: (...a) => state.logs.push(a.join(' ')), error: (...a) => state.errors.push(a.join(' ')), warn: () => { } },
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    CacheService: { getScriptCache: () => ({
      get: k => { const e = state.cache[k]; if (!e) return null; if (e.until < Date.now()) { delete state.cache[k]; return null; } return e.v; },
      put: (k, v, ttl) => { state.cache[k] = { v: String(v), until: Date.now() + (ttl || 600) * 1000 }; },
      remove: k => { delete state.cache[k]; } }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => k in state.props ? state.props[k] : null, setProperty: (k, v) => { state.props[k] = String(v); }, deleteProperty: k => { delete state.props[k]; }, getProperties: () => Object.assign({}, state.props) }) },
    LockService: { getScriptLock: () => ({ waitLock: () => { }, releaseLock: () => { } }) },
    Session: { getScriptTimeZone: () => 'Asia/Taipei' },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ text: s, setMimeType: function () { return this; } }) },
    MailApp: { sendEmail: (to, s, b) => state.mails.push({ to, s, b }) },
    Utilities: {
      formatDate, getUuid: () => crypto.randomUUID(), Charset: { UTF_8: 'utf8' }, DigestAlgorithm: { SHA_256: 'sha256' },
      base64Decode: s => Array.from(Buffer.from(String(s), 'base64')),
      base64Encode: (s) => Buffer.from(typeof s === 'string' ? s : Uint8Array.from(s)).toString('base64'),
      base64EncodeWebSafe: s => Buffer.from(typeof s === 'string' ? s : Uint8Array.from(s)).toString('base64url'),
      base64DecodeWebSafe: s => Array.from(Buffer.from(String(s).replace(/=+$/, ''), 'base64url')),
      computeDigest: (a, s) => Array.from(crypto.createHash('sha256').update(String(s)).digest()),
      newBlob: (bytes, type, name) => blob(bytes, type, name)
    },
    DriveApp: { Access: { PRIVATE: 'PRIVATE' }, createFolder: n => new Folder(n), getFolderById: id => { if (!state.folders[id]) throw new Error('no folder'); return state.folders[id]; }, getFileById: id => state.files[id] },
    UrlFetchApp: { fetch, fetchAll: l => l.map(q => fetch(q.url, q)) },
    Date: opts.fakeDate ? class extends Date { constructor(...a) { if (a.length) super(...a); else super(now().getTime()); } static now() { return now().getTime(); } } : Date
  };
  vm.createContext(sandbox);
  let src = ['Code.gs', 'Line.gs', 'SelfTest.gs'].map(f => fs.readFileSync(path.join(repo, 'apps-script', f), 'utf8')).join('\n;\n');
  src = src.replace("pin: '請改成主管的密碼'", "pin: 'boss-pin-1'").replace("pin: '請改成你的密碼'", "pin: 'exec-pin-1'");   // 只在記憶體裡換測試 PIN
  if (opts.notify) src = src.replace("const NOTIFY = { approver: '', executor: '' };", "const NOTIFY = { approver: 'a@test', executor: 'e@test' };");
  vm.runInContext(src, sandbox, { filename: 'gas-bundle.js' });
  const run = code => vm.runInContext(code, sandbox);
  const api = {
    state, run, sandbox,
    post: obj => JSON.parse(sandbox.doPost({ postData: { contents: JSON.stringify(obj) } }).text),
    // 假的 LINE 使用者：token 是 JWT 樣式（payload 帶 sub），verify 會回同一個 sub
    user: (n, display) => { const uid = 'U' + crypto.createHash('md5').update(n).digest('hex'); const tok = 'h.' + Buffer.from(JSON.stringify({ sub: uid })).toString('base64url') + '.s'; state.tokens[tok] = uid; state.profiles[uid] = display || n; return { uid, tok }; },
    hook: (uid, ev, forged) => api.post({ events: [Object.assign({ replyToken: forged ? 'bad' : 'ok-' + Math.random(), source: { type: 'user', userId: uid } }, ev)] }),
    text: (uid, t, forged) => api.hook(uid, { type: 'message', message: { type: 'text', text: t } }, forged),
    pb: (uid, data, params, forged) => api.hook(uid, { type: 'postback', postback: { data: data, params: params } }, forged),
    rec: id => { const sh = state.sheets['需求']; const r = sh.rows.find(x => x[0] === id); return r ? JSON.parse(r[14]) : null; }
  };
  return api;
}
module.exports = { createEnv };
