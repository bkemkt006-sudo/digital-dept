// 本機 E2E：repo 的靜態檔 + 模擬的 Apps Script 後端（/exec）+ 假的 LIFF（模擬從 LINE 打開）
// node tests/server.js → http://localhost:8791/ （後台測試 PIN 在 gas.js：boss-pin-1、exec-pin-1）
// 模擬某人從 LINE 打開：在頁面的主控台執行
//   localStorage.setItem('sim', JSON.stringify(await (await fetch('/__sim?name=邱昱華')).json())) 再重新整理；localStorage.removeItem('sim') 回到一般瀏覽器
// 模擬電腦用 LINE 掃碼登入（不是在 LINE 裡）：網址加 &pc=1（/__sim?name=高苗琳&pc=1），存進 sim 後開 bind.html
// /__state 看推播給誰、綁定名單、需求列；/__rec?id=單號 看單子內容
const http = require('http'), fs = require('fs'), path = require('path');
const { createEnv } = require('./gas.js');
const port = +process.argv[2] || 8791;
const repo = path.join(__dirname, '..');
const env = createEnv(repo);
const names = {};   // uid → 名字（看推播給誰）
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.pdf': 'application/pdf', '.svg': 'image/svg+xml' };
const STUB = `<script>(function(){ var s = null; try{ s = JSON.parse(localStorage.getItem('sim') || 'null'); }catch(e){}
  if(s && !s.pc){ var ua = navigator.userAgent + ' Line/14.0.0'; try{ Object.defineProperty(navigator, 'userAgent', { get: function(){ return ua; } }); }catch(e){} }
  window.liff = { init: function(){ return Promise.resolve(); }, isLoggedIn: function(){ return !!s; }, isInClient: function(){ return !!s && !s.pc; }, logout: function(){ try{ localStorage.removeItem('sim'); }catch(e){} s = null; }, getIDToken: function(){ return s ? s.tok : null; },
    closeWindow: function(){ document.title = 'CLOSED'; }, login: function(){ document.title = 'LOGIN'; } };
})();</script>`;
const body = req => new Promise(ok => { const c = []; req.on('data', d => c.push(d)); req.on('end', () => ok(Buffer.concat(c).toString('utf8'))); });
const json = (res, o) => { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
const alt = m => m.altText || m.text || m.type;
http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://localhost:' + port);
    if (u.pathname === '/exec') {
      if (req.method !== 'POST') return json(res, { ok: true, service: 'dd-requests' });
      const b = await body(req);
      return json(res, JSON.parse(env.sandbox.doPost({ postData: { contents: b } }).text));
    }
    if (u.pathname === '/__sim') { const n = u.searchParams.get('name'), x = env.user(n, u.searchParams.get('display') || n); names[x.uid] = n; if (u.searchParams.get('pc')) x.pc = true; return json(res, x); }
    if (u.pathname === '/__hook') { const q = JSON.parse(await body(req)); const n0 = env.state.replies.length;
      if (q.text) env.text(q.uid, q.text); else env.pb(q.uid, q.data, q.params);
      return json(res, { replies: env.state.replies.slice(n0).map(r => r.messages.map(alt)) }); }
    if (u.pathname === '/__state') return json(res, { pushes: env.state.pushes.map(p => ({ to: names[p.to] || p.to, alt: p.messages.map(alt) })), errors: env.state.errors,
      binds: (env.state.sheets['LINE綁定'] || { rows: [] }).rows.slice(1).map(r => r[0]), rows: (env.state.sheets['需求'] || { rows: [] }).rows.slice(1).map(r => r.slice(0, 14)) });
    if (u.pathname === '/__rec') return json(res, env.rec(u.searchParams.get('id')));
    if (u.pathname === '/__liff.js') { res.writeHead(200, { 'Content-Type': mime['.js'] }); return res.end('/* stub */'); }
    let rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html';
    const full = path.resolve(repo, rel);
    if (!full.startsWith(path.resolve(repo)) || !fs.existsSync(full) || !fs.statSync(full).isFile()) { res.writeHead(404); return res.end('404'); }
    let buf = fs.readFileSync(full);
    const ext = path.extname(full).toLowerCase();
    if (rel === 'form.json') { const c = JSON.parse(buf.toString('utf8')); c.backend.url = 'http://localhost:' + port + '/exec'; buf = Buffer.from(JSON.stringify(c)); }
    if (ext === '.html') buf = Buffer.from(buf.toString('utf8').split('https://static.line-scdn.net/liff/edge/2/sdk.js').join('/__liff.js').replace(/<head>/i, '<head>' + STUB));
    res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(buf);
  } catch (e) { res.writeHead(500); res.end(String(e && e.stack || e)); }
}).listen(port, () => console.log('E2E server http://localhost:' + port + ' repo=' + repo));
