/* 後台：需求統整（登入、清單、審核、排程、進度） */
(function(){
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const store = { get(k){ try{ return localStorage.getItem(k) || sessionStorage.getItem(k); }catch(e){ return null; } },
    set(k,v,keep){ try{ (keep ? localStorage : sessionStorage).setItem(k,v); }catch(e){} }, del(k){ try{ localStorage.removeItem(k); sessionStorage.removeItem(k); }catch(e){} } };
  const STATUS = ['待主管審核','已核准','排程中','進行中','待驗收','已結案','退回'];
  const SKEY = {'待主管審核':'wait','已核准':'ok','排程中':'plan','進行中':'doing','待驗收':'check','已結案':'done','退回':'back'};
  const STEPS = ['送出','主管審核','排程','進行中','待驗收','結案'];
  const stepOf = s => ({'待主管審核':1,'已核准':2,'排程中':3,'進行中':3,'待驗收':4,'已結案':5,'退回':1})[s] ?? 0;
  // 多關審核：chain＝審核關卡（例：高苗琳 → 黃淑芬），stage＝目前第幾關
  const reviewerOf = i => i.status === '待主管審核' && Array.isArray(i.chain) ? i.chain[+i.stage || 0] || '' : '';
  const stText = i => { const r = reviewerOf(i); return r ? '待 ' + r + ' 審核' : i.status; };
  function stepsOf(i){
    const c = Array.isArray(i.chain) ? i.chain : null;
    if(!c) return { labels: STEPS, at: stepOf(i.status), back: i.status === '退回' ? 1 : -1 };
    const n = c.length, k = Math.min(+i.stage || 0, n), later = {'已核准':1,'排程中':2,'進行中':2,'待驗收':3,'已結案':4};
    let at = 0, back = -1;
    if(i.status === '待主管審核') at = 1 + k;
    else if(i.status === '退回') at = back = 1 + Math.min(i.rejectAt != null ? +i.rejectAt : k, Math.max(n - 1, 0));
    else if(later[i.status] != null) at = n + later[i.status];
    return { labels: ['送出'].concat(c, ['排程','進行中','待驗收','結案']), at, back };
  }
  const pad = n => String(n).padStart(2,'0');
  const fmt = iso => { if(!iso) return ''; const d = new Date(iso); return d.getFullYear() + '/' + pad(d.getMonth()+1) + '/' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const fmtD = s => s ? String(s).replace(/-/g,'/') : '';
  const meetT = at => at ? at.slice(5,7) + '/' + at.slice(8,10) + '（' + '日一二三四五六'.charAt(new Date(at.slice(0,10) + 'T00:00:00').getDay()) + '）' + at.slice(11,16) : '';   // 面談：12/04（四）14:00
  const fsz = n => !n ? '' : n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  // 面談：數位發展部選時間 → 申請人確認（ok:false＝待確認）；no＝申請人說不行，待重選
  const meetS = m => m && m.skip ? '免面談' : m && m.at ? meetT(m.at) + (m.ok === false ? '（待申請人確認）' : '') : m && m.no ? '申請人說' + (m.was ? ' ' + meetT(m.was) + ' ' : '這個時間') + '不行，待重選' : '';
  let CFG = null, ME = null, ITEMS = [], MCAL = null, filter = '全部', q = '', dept = '', openId = null, timer = null, loading = false;   // MCAL＝面談日曆（哪些時段可約）
  const root = () => $('viewReq');
  const URL_ = () => ((CFG && CFG.backend) || {}).url || '';
  const toast = m => { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2400); };

  async function call(body){
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 25000);
    try{
      const r = await fetch(URL_(), { method:'POST', body: JSON.stringify(body), signal: ctl.signal });
      const j = await r.json();
      if(!j.ok) throw new Error(j.error || '操作失敗');
      return j;
    }catch(err){ throw new Error(err.name === 'AbortError' ? '連線逾時，請再試一次' : err.message); }
    finally{ clearTimeout(t); }
  }

  /* ---------- 畫面：未設定後端 ---------- */
  function vSetup(){
    root().innerHTML = '<div class="card rq-setup" data-reveal><h2 class="sec-h"><span class="idx">SETUP</span>先接上資料庫（約 5 分鐘，只要做一次）</h2>' +
      '<p class="note">申請單會存進你的 Google 試算表。設定好之後，同仁按「送出申請」就會直接進到這裡，主管審核、你排程都在這頁。</p><ol class="howto">' +
      '<li>打開 <a href="https://sheets.new" target="_blank" rel="noopener">sheets.new</a> 建一份新的 Google 試算表，命名「數位發展部需求」。</li>' +
      '<li>上方選單「擴充功能」→「Apps Script」，把預設內容全部刪掉，貼上 <a href="https://github.com/bkemkt006-sudo/digital-dept/blob/main/apps-script/Code.gs" target="_blank" rel="noopener">Code.gs</a> 的全部內容。</li>' +
      '<li>改程式最上面 <span class="mono">USERS</span> 裡兩個人的密碼（主管一組、你一組）。要收通知信就在 <span class="mono">NOTIFY</span> 填信箱，不要就留空。按儲存。</li>' +
      '<li>右上「部署」→「新增部署作業」→ 齒輪選「網頁應用程式」。執行身分選「我」，誰可以存取選「<b>所有人</b>」→ 部署 → 依畫面授權。</li>' +
      '<li>複製「網頁應用程式網址」（<span class="mono">https://script.google.com/macros/s/…/exec</span>），到上方「表單編輯」→「發布設定」貼到「後端網址」，按發布。</li></ol>' +
      '<p class="note" style="margin-top:12px">之後改了 Code.gs（例如換密碼），要到「部署」→「管理部署作業」→ 編輯 → 版本選「新版本」再部署，網址不變。</p></div>';
    FX.reveal(root());
  }

  /* ---------- 畫面：登入 ---------- */
  function vLogin(msg){
    root().innerHTML = '<form class="card rq-login" id="loginF" data-reveal><div class="eyebrow" style="color:var(--muted)">Sign in</div><h2 style="margin:6px 0 4px;font-size:22px">需求統整</h2>' +
      '<p class="note" style="margin:0 0 16px">主管和數位發展部各用自己的 PIN 碼登入。</p>' +
      '<label class="lbl" for="pin">PIN 碼</label><input type="password" id="pin" autocomplete="current-password" required>' +
      '<label class="inline" style="margin-top:12px;padding:0"><input type="checkbox" id="keep" checked>在這台電腦記住我</label>' +
      (msg ? '<div class="err">' + esc(msg) + '</div>' : '') +
      '<div class="actions"><button type="submit" class="primary" id="loginB">登入</button></div></form>';
    FX.reveal(root());
    $('pin').focus();
    $('loginF').onsubmit = async e => {
      e.preventDefault();
      const pin = $('pin').value.trim(); if(!pin) return;
      const b = $('loginB'); b.disabled = true; b.classList.add('loading'); b.textContent = '登入中…';
      try{
        const j = await call({action:'login', pin});
        store.set('dd-pin', pin, $('keep').checked); ME = {name:j.name, role:j.role};
        FX.burstAt(b, 60); vMain(); load();
      }catch(err){ vLogin(err.message); if(/嘗試太多/.test(err.message)) return; FX.shake([$('pin')]); }
    };
  }

  /* ---------- 畫面：主畫面 ---------- */
  function vMain(){
    const roleName = ME.role === 'approver' ? '主管' : '數位發展部';
    root().innerHTML =
      '<div class="rq-head" data-reveal><div><div class="eyebrow" style="color:var(--muted)">Requests</div><h2 style="margin:4px 0 0;font-size:24px">需求統整</h2></div>' +
      '<div class="rq-me"><span class="role-pill ' + ME.role + '">' + roleName + '</span><b>' + esc(ME.name) + '</b><button type="button" class="sm ghost" id="logout">登出</button></div></div>' +
      '<div class="kpis" id="kpis" data-reveal></div>' +
      '<div class="card rq-tools" data-reveal><div class="chips-f" id="chipsF" role="tablist" aria-label="狀態"></div>' +
      '<div class="rq-row"><input type="text" id="rqQ" placeholder="搜尋單號、標題、申請人…" value="' + esc(q) + '">' +
      '<select id="rqDept"><option value="">全部部門</option>' + ((CFG.departments||[]).map(d => '<option' + (d.name===dept?' selected':'') + '>' + esc(d.name) + '</option>').join('')) + '</select>' +
      '<button type="button" id="rqCsv">匯出 CSV</button>' + (ME.role === 'executor' ? '<button type="button" id="rqCodes">主管綁定碼</button>' : '') + '<button type="button" id="rqRefresh" aria-label="重新整理">↻ 重新整理</button></div></div>' +
      '<div id="rqList" class="rq-list" aria-live="polite"><div class="loading">讀取中…</div></div>' +
      '<div class="drawer-bg" id="dBg" hidden></div><aside class="drawer" id="drawer" aria-hidden="true" tabindex="-1"></aside>';
    FX.reveal(root());
    $('logout').onclick = () => { store.del('dd-pin'); ME = null; clearInterval(timer); vLogin(); };
    $('rqQ').oninput = e => { q = e.target.value; list(); };
    $('rqDept').onchange = e => { dept = e.target.value; list(); };
    $('rqRefresh').onclick = () => load(true);
    $('rqCsv').onclick = csv;
    if($('rqCodes')) $('rqCodes').onclick = () => openD(CODES_ID);
    $('chipsF').onclick = e => { const b = e.target.closest('[data-f]'); if(!b) return; filter = b.dataset.f; chips(); list(); };
    $('rqList').onclick = e => { const r = e.target.closest('[data-id]'); if(r) openD(r.dataset.id); };
    $('rqList').onkeydown = e => { if(e.key === 'Enter'){ const r = e.target.closest('[data-id]'); if(r) openD(r.dataset.id); } };
    $('dBg').onclick = closeD;
    document.onkeydown = e => { if(e.key === 'Escape' && openId && !document.querySelector('.cs.open')) closeD(); };
    clearInterval(timer); timer = setInterval(() => { if(!document.hidden && !openId) load(); }, 60000);
  }

  async function load(manual){
    if(loading) return; loading = true;
    const rb = $('rqRefresh'); if(rb) rb.classList.add('spin');
    try{
      const [j, c] = await Promise.all([call({action:'list', pin: store.get('dd-pin')}), call({action:'meetCal', pin: store.get('dd-pin')}).catch(() => null)]);
      ITEMS = j.items || []; ME = j.me || ME; MCAL = c || MCAL;
      kpis(); chips(); list(); if(openId) drawD();
      if(manual) toast('已更新');
    }catch(err){
      if(/PIN|密碼/.test(err.message)){ store.del('dd-pin'); vLogin(err.message); }
      else { const l = $('rqList'); if(l && !ITEMS.length) l.innerHTML = '<div class="card">讀取失敗：' + esc(err.message) + '</div>'; else toast('讀取失敗：' + err.message); }
    }finally{ loading = false; if(rb) rb.classList.remove('spin'); }
  }

  function kpis(){
    const n = s => ITEMS.filter(i => s.includes(i.status)).length;
    const now = new Date(), ym = now.getFullYear() + '-' + pad(now.getMonth()+1);
    const doneM = ITEMS.filter(i => { if(i.status !== '已結案' || !i.updated) return false; const d = new Date(i.updated); return d.getFullYear() + '-' + pad(d.getMonth()+1) === ym; }).length;   // 用台灣時間的月份
    const mine = ITEMS.filter(i => reviewerOf(i) === ME.name).length;
    const K = [
      ['待主管審核', n(['待主管審核']), 'wait', ME.role === 'approver' ? '輪到你審 ' + mine + ' 張' : '等主管審核'],
      ['待排程', n(['已核准']), 'ok', ME.role === 'executor' ? '已核准，等你排程' : '已核准'],
      ['執行中', n(['排程中','進行中','待驗收']), 'doing', '排程、進行、待驗收'],
      ['本月結案', doneM, 'done', now.getMonth()+1 + ' 月']
    ];
    $('kpis').innerHTML = K.map(([l, v, k, s]) => '<div class="kpi ' + k + ((k==='wait' && ME.role==='approver' && mine) || (k==='ok' && ME.role==='executor' && v) ? ' hot' : '') + '"><span class="kl">' + l + '</span><b class="kv" data-v="' + v + '">0</b><span class="ks">' + esc(s) + '</span></div>').join('');
    $('kpis').querySelectorAll('.kv').forEach(el => countUp(el, +el.dataset.v));
  }
  function countUp(el, v){ const t0 = performance.now(); (function f(t){ const k = Math.min(1, (t - t0) / 700); el.textContent = Math.round(v * (1 - Math.pow(1 - k, 3))); if(k < 1) requestAnimationFrame(f); })(t0); }
  function chips(){
    const c = s => s === '全部' ? ITEMS.length : ITEMS.filter(i => i.status === s).length;
    $('chipsF').innerHTML = ['全部'].concat(STATUS).map(s => '<button type="button" role="tab" class="fchip ' + (SKEY[s]||'all') + '" data-f="' + s + '" aria-selected="' + (s===filter) + '">' + s + '<span>' + c(s) + '</span></button>').join('');
  }
  const visible = () => ITEMS.filter(i => (filter === '全部' || i.status === filter) && (!dept || (i.summary||{}).dept === dept) &&
    (!q || [i.id, (i.summary||{}).title, (i.summary||{}).name, (i.summary||{}).dept, (i.summary||{}).type].join(' ').toLowerCase().includes(q.toLowerCase())));
  function list(){
    const L = visible();
    $('rqList').innerHTML = L.length ? L.map((i, k) => { const s = i.summary || {}, p = i.plan || {};
      return '<article class="rq-item" data-id="' + esc(i.id) + '" tabindex="0" role="button" style="--k:' + Math.min(k, 14) * 35 + 'ms">' +
        '<div class="rq-l"><span class="st ' + SKEY[i.status] + '">' + esc(stText(i)) + '</span><span class="mono rq-id">' + esc(i.id) + '</span></div>' +
        '<div class="rq-m"><b>' + esc(s.title) + '</b><span>' + esc(s.dept) + '・' + esc(s.name) + (s.type ? '・' + esc(s.type) : '') + '</span></div>' +
        '<div class="rq-r">' + (s.pri ? '<span class="tag' + (s.pri === '緊急' ? ' p0' : '') + '">' + esc(s.pri) + '</span>' : '') +
        '<span class="rq-due">' + (p.start ? '排程 ' + esc(fmtD(p.start).slice(5)) + '～' + esc(fmtD(p.end).slice(5)) : i.meet && i.meet.at && i.status !== '已結案' ? '面談 ' + esc(meetT(i.meet.at)) : (s.due ? '期望 ' + esc(fmtD(s.due)) : '')) + '</span>' +
        '<span class="rq-date">' + esc(fmt(i.created).slice(0,10)) + '</span></div></article>'; }).join('')
      : '<div class="card rq-empty">' + (ITEMS.length ? '沒有符合條件的申請單' : '還沒有申請單。同仁從申請單網站送出後，會出現在這裡。') + '</div>';
  }

  /* ---------- 明細抽屜 ---------- */
  function openD(id){ openId = id; drawD(); $('dBg').hidden = false; requestAnimationFrame(() => { $('dBg').classList.add('in'); $('drawer').classList.add('in'); }); $('drawer').setAttribute('aria-hidden','false'); $('drawer').focus({preventScroll:true}); }
  function closeD(){ openId = null; $('drawer').classList.remove('in'); $('dBg').classList.remove('in'); $('drawer').setAttribute('aria-hidden','true'); setTimeout(() => { if(!openId) $('dBg').hidden = true; }, 300); }
  /* ---------- 主管綁定碼（只有數位發展部）：主管、數位發展部綁 LINE、電腦登入都用它；一人一組六位數，當面交給本人，不會過期 ---------- */
  const CODES_ID = '@codes';
  let CODES = null;
  function drawCodes(){
    const rows = (CODES || []).map(c => '<div style="display:flex;align-items:center;gap:10px;padding:10px 0;border-top:1px solid var(--line)">' +
      '<div style="flex:1;min-width:0"><b>' + esc(c.name) + '</b><div style="font-size:12px;color:var(--muted)">已綁 ' + c.bound + ' 支 LINE' + ((c.pcs || []).length ? '・登入 ' + c.pcs.length + ' 台電腦' : '') +'</div></div>' +
      (c.code ? '<b class="mono" style="font-size:20px;letter-spacing:.12em">' + esc(c.code) + '</b>' : '') +
      '<button type="button" class="sm' + (c.code ? ' ghost' : '') + '" data-code="' + esc(c.name) + '">' + (c.code ? '重新產生' : '產生') + '</button></div>' +
      ((c.lines || []).length || (c.pcs || []).length ? '<ul style="margin:-4px 0 10px;padding-left:18px;font-size:12px;color:var(--muted);line-height:1.7">' +
        (c.lines || []).map(x => '<li>LINE：' + esc(x.display || '（沒有顯示名稱）') + (x.at ? '・' + esc(x.at) + ' 綁定' : '') + '</li>').join('') +
        (c.pcs || []).map(x => '<li>電腦：' + esc(x.ua) + (x.at ? '・' + esc(x.at) + (x.pin ? ' 綁定碼登入' : ' LINE 登入') : '') + (x.until ? '（記到 ' + esc(x.until) + '）' : '') + '</li>').join('') + '</ul>' : '')).join('');
    $('drawer').onclick = null;
    $('drawer').innerHTML = '<div class="d-head"><span class="st plan">主管綁定碼</span><button type="button" class="sm ghost" id="dClose" aria-label="關閉">✕</button></div>' +
      '<p class="note" style="margin:12px 0">綁定碼就是主管、數位發展部的 PIN：綁 LINE、電腦送單登入都用它。按「產生」後當面交給本人；不會過期，同一個人的幾支 LINE、幾台電腦都用這一組。要作廢就按「重新產生」（已經綁好的 LINE、登入過的電腦不受影響）。每個人下面列出已綁的 LINE 和已登入的電腦；要解除，到試算表「LINE綁定」「電腦登入」分頁刪掉那一列。</p>' +
      (CODES ? rows || '<p class="note">沒有需要綁定碼的人。</p>' : '<div class="loading">讀取中…</div>');
    $('dClose').onclick = closeD;
    $('drawer').querySelectorAll('[data-code]').forEach(b => b.onclick = async () => {
      b.disabled = true; b.classList.add('loading');
      try{ CODES = (await call({action:'bindCode', pin: store.get('dd-pin'), name: b.dataset.code})).items || []; }catch(err){ toast(err.message); }
      if(openId === CODES_ID) drawCodes();
    });
    if(!CODES) call({action:'bindCodes', pin: store.get('dd-pin')}).then(j => { CODES = j.items || []; if(openId === CODES_ID) drawCodes(); }).catch(err => { toast(err.message); closeD(); });
  }
  const VIA = { line: 'LINE 卡片', liff: '手機網頁', pc: '電腦（LINE 登入）', pcode: '電腦（綁定碼登入）', pin: '後台 PIN', web: '電腦（沒驗身分）' };   // 紀錄的來源
  function drawD(){
    if(openId === CODES_ID) return drawCodes();
    const i = ITEMS.find(x => x.id === openId); if(!i) return closeD();
    const s = i.summary || {}, p = i.plan || {}, sp = stepsOf(i), back = i.status === '退回';
    const pris = (CFG.priorities || []).map(x => x.name);
    let act = '';
    if(ME.role === 'approver' && i.status === '待主管審核'){
      const who = reviewerOf(i), sub = !!who && who !== ME.name;   // 還沒輪到你：代審，按核准直接核准到底
      act = '<div class="act-box"><h4>' + (sub ? '目前等 ' + esc(who) + ' 審核' : '主管審核') + '</h4>' +
        (sub ? '<p class="note" style="margin:0 0 10px">' + esc(who) + ' 還沒審。你可以代審，按核准會直接核准到底。</p>' : '') +
        '<div class="grid"><div class="fld"><label class="lbl" for="aPri">優先等級</label><select id="aPri">' + pris.map(x => '<option' + (x===s.pri?' selected':'') + '>' + esc(x) + '</option>').join('') + '</select></div>' +
        '<div class="fld full"><label class="lbl" for="aNote">意見<span class="hint">退回時必填</span></label><textarea id="aNote" rows="2" style="min-height:0"></textarea></div></div>' +
        '<div class="actions"><button type="button" class="primary" data-op="approve">' + (sub ? '代審核准' : '核准') + '</button><button type="button" class="danger" data-op="reject">' + (sub ? '代審退回' : '退回') + '</button></div></div>';
    } else if(ME.role === 'executor' && i.status === '待主管審核'){
      act = '<div class="act-box muted"><h4>等 ' + esc(reviewerOf(i) || '主管') + ' 審核</h4><p class="note" style="margin:0">全部主管核准後才能排程執行。</p></div>';
    } else if(ME.role === 'executor' && !back && i.status !== '已結案'){
      const mAt = (i.meet && i.meet.at) || '', days = meetOpen();
      // 排程完接著選面談時間：只列面談日曆上可約的時段（別張單約走、標了有事的不會出現）
      const meetBox = !p.start ? '' : '<h4 style="margin-top:18px">面談</h4><p class="note" style="margin:0 0 10px">排程後接著選面談時間，選好會在 LINE 請申請人確認；他說不行會回到你這邊再選。面談不占排程空檔。已經談過就按「免面談」，會直接通知申請人排程。</p><div class="grid">' +
        '<div class="fld"><label class="lbl" for="mDay">面談日期</label><select id="mDay"><option value="">' + (days.length ? '請選日期' : '這四週沒有可約的時段') + '</option>' +
          days.map(x => '<option value="' + x.d + '">' + esc(meetT(x.d + 'T00:00').slice(0, -5)) + '・' + x.t.length + ' 格</option>').join('') + '</select></div>' +
        '<div class="fld"><label class="lbl" for="mTime">時段</label><select id="mTime" disabled><option value="">先選日期</option></select></div></div>' +
        '<div class="actions"><button type="button" class="primary" data-op="meet">' + (mAt ? '改面談時間' : '約面談') + '</button>' + (mAt ? '<button type="button" class="ghost" data-op="meet" data-v="cancel">取消面談</button>' : '') + (i.meet && i.meet.skip ? '' : '<button type="button" class="ghost" data-op="meetSkip">免面談</button>') +
        '<button type="button" class="ghost" id="mCal">面談日曆（標有事）</button></div>';
      act = '<div class="act-box"><h4>排程</h4><div class="grid">' +
        '<div class="fld"><label class="lbl" for="pOwner">負責人</label><input type="text" id="pOwner" value="' + esc(p.owner || ME.name) + '"></div>' +
        '<div class="fld"><label class="lbl" for="pHours">評估工時</label><input type="text" id="pHours" value="' + esc(p.hours || '') + '" placeholder="例：16 小時"></div>' +
        '<div class="fld"><label class="lbl" for="pStart">開始</label><input type="date" id="pStart" value="' + esc(p.start || '') + '"></div>' +
        '<div class="fld"><label class="lbl" for="pEnd">預計完成</label><input type="date" id="pEnd" value="' + esc(p.end || '') + '"></div></div>' +
        '<div class="actions"><button type="button" class="primary" data-op="plan">' + (i.status === '已核准' ? '排入排程' : '更新排程') + '</button><button type="button" class="ghost" id="pCal">排程日曆（標可不可以接）</button></div>' + meetBox +
        (i.status !== '已核准' ? '<h4 style="margin-top:18px">進度</h4><div class="seg">' + ['排程中','進行中','待驗收','已結案'].map(x => '<button type="button" data-op="status" data-v="' + x + '" class="' + (x===i.status?'on ':'') + SKEY[x] + '">' + x + '</button>').join('') + '</div>' : '') + '</div>';
    }
    const waitM = p.start && ['排程中', '進行中', '待驗收'].includes(i.status);   // 每張單都要面談
    $('drawer').innerHTML =
      '<div class="d-head"><span class="st ' + SKEY[i.status] + '">' + esc(stText(i)) + '</span><span class="mono">' + esc(i.id) + '</span><button type="button" class="sm ghost" id="dClose" aria-label="關閉">✕</button></div>' +
      '<h3 class="d-title">' + esc(s.title) + '</h3><div class="d-sub">' + esc(s.dept) + '・' + esc(s.name) + '・主管 ' + esc(s.manager) + '・送出 ' + esc(fmt(i.created)) + '</div>' +
      '<ol class="prog' + (back ? ' back' : '') + '">' + sp.labels.map((x, k) => '<li class="' + (k < sp.at ? 'done' : k === sp.at ? 'cur' : '') + '"><span></span>' + esc(k === sp.back ? '退回' : x) + '</li>').join('') + '</ol>' +
      (i.review ? '<div class="d-review ' + (i.review.result === '退回' ? 'bad' : '') + '"><b>' + esc(i.review.by) + ' ' + esc(i.review.result) + '</b>　' + esc(fmt(i.review.at)) + (i.review.note ? '<p>' + esc(i.review.note) + '</p>' : '') + '</div>' : '') +
      (meetS(i.meet) || waitM ? '<div class="d-plan"><div><span>面談</span><b>' + esc(meetS(i.meet) || (ME.role === 'executor' ? '待你選時間' : '待數位發展部選時間')) + '</b></div></div>' : '') +
      (p.start || p.owner ? '<div class="d-plan"><div><span>負責人</span><b>' + esc(p.owner) + '</b></div><div><span>評估工時</span><b>' + esc(p.hours || '—') + '</b></div><div><span>排程</span><b>' + esc(fmtD(p.start) || '?') + '～' + esc(fmtD(p.end) || '?') + '</b></div></div>' : '') +
      ((i.files || []).length ? '<h4>附件 ' + i.files.length + ' 個</h4>' + (ME.role === 'executor'   // 檔案在數位發展部的雲端硬碟，沒有分享
        ? '<ul class="d-files" style="margin:0 0 14px;padding-left:18px">' + i.files.map(f => '<li><a href="' + esc(f.url) + '" target="_blank" rel="noopener">' + esc(f.name) + '</a> <span class="note">' + esc(fsz(f.size)) + '</span></li>').join('') + '</ul>' +
          (i.filesUrl ? '<p style="margin:-6px 0 14px"><a href="' + esc(i.filesUrl) + '" target="_blank" rel="noopener">打開附件資料夾</a></p>' : '')
        : '<p class="note" style="margin:0 0 14px">只有數位發展部看得到附件。</p>') : '') +
      act +
      '<h4>申請內容</h4><dl class="d-fields">' + (i.fields || []).filter(f => f.value !== '' && f.value != null && !(Array.isArray(f.value) && !f.value.length)).map(f => '<div class="' + (f.long ? 'long' : '') + '"><dt>' + esc(f.label) + '</dt><dd>' + esc(Array.isArray(f.value) ? f.value.join('、') : f.value) + '</dd></div>').join('') + '</dl>' +
      '<h4>紀錄</h4><ol class="tl">' + (i.log || []).slice().reverse().map(l => '<li><b>' + esc(l.by) + '</b> ' + esc(l.action) + (VIA[l.via] ? ' <small style="color:var(--muted)">' + VIA[l.via] + '</small>' : '') + '<time>' + esc(fmt(l.at)) + '</time>' + (l.note ? '<p>' + esc(l.note) + '</p>' : '') + '</li>').join('') + '</ol>' +
      '<div class="d-comment"><textarea id="cNote" rows="2" style="min-height:0" placeholder="留言（兩人都看得到）"></textarea><button type="button" data-op="comment">送出留言</button></div>';
    $('dClose').onclick = closeD;
    $('drawer').onclick = e => { const b = e.target.closest('[data-op]'); if(b) doOp(b, i); };
    if($('mDay')) $('mDay').onchange = () => {
      const d = meetOpen().find(x => x.d === $('mDay').value), s = $('mTime');
      s.innerHTML = d ? d.t.map(t => '<option>' + t + '</option>').join('') : '<option value="">先選日期</option>'; s.disabled = !d;
    };
    if($('pCal')) $('pCal').onclick = () => { window.open('schedule.html?edit=1', '_blank'); };   // 不加 noopener：新分頁才帶得到這次登入的 PIN
    if($('mCal')) $('mCal').onclick = () => {
      window.open('meet.html?edit=1', '_blank');         // 不加 noopener：新分頁才帶得到這次登入的 PIN
      window.addEventListener('focus', async function back(){ window.removeEventListener('focus', back); await loadCal(); if(openId) drawD(); });   // 標完有事回來：重讀可約的時段
    };
  }
  /* 面談日曆上還能約的日子和時段：[{ d:'YYYY-MM-DD', t:['09:00', …] }] */
  function meetOpen(){ return ((MCAL || {}).days || []).map(x => ({ d: x.d, t: MCAL.slots.filter((t, k) => x.s[k].st === 'free') })).filter(x => x.t.length); }
  async function loadCal(){ try{ MCAL = await call({action:'meetCal', pin: store.get('dd-pin')}); }catch(e){} }

  async function doOp(b, i){
    const op = b.dataset.op, payload = {};
    if(op === 'approve' || op === 'reject'){ payload.note = $('aNote').value.trim(); payload.pri = $('aPri').value; if(op === 'reject' && !payload.note){ FX.shake([$('aNote')]); $('aNote').focus(); toast('請填寫退回原因'); return; } }
    if(op === 'plan'){ Object.assign(payload, {owner: $('pOwner').value.trim(), hours: $('pHours').value.trim(), start: $('pStart').value, end: $('pEnd').value});
      if(!payload.start || !payload.end){ FX.shake([$('pStart'), $('pEnd')].filter(x => !x.value)); toast('請選開始和預計完成日'); return; }
      if(payload.end < payload.start){ toast('預計完成日不能早於開始日'); return; } }
    if(op === 'status'){ payload.status = b.dataset.v; if(payload.status === i.status) return; }
    if(op === 'meet'){ payload.at = b.dataset.v === 'cancel' ? '' : $('mDay').value && $('mTime').value ? $('mDay').value + 'T' + $('mTime').value : '';
      if(b.dataset.v !== 'cancel' && !payload.at){ FX.shake([$('mDay')]); toast('請選面談日期和時段'); return; } }
    if(op === 'comment'){ payload.note = $('cNote').value.trim(); if(!payload.note){ $('cNote').focus(); return; } }
    const label = b.textContent; b.disabled = true; b.classList.add('loading');
    try{
      const j = await call({action:'update', pin: store.get('dd-pin'), id: i.id, op, payload});
      const k = ITEMS.findIndex(x => x.id === i.id); if(k >= 0) ITEMS[k] = j.item;
      if(op === 'meet' || op === 'meetSkip') await loadCal();   // 面談日曆上這個時段被占走／放出來
      kpis(); chips(); list(); drawD();
      const needMeet = op === 'plan' && !(j.item.meet && (j.item.meet.at || j.item.meet.skip));   // 排程完接著選面談時間（免面談的不用）
      const msg = {approve:'已核准', reject:'已退回', plan: needMeet ? '已排程，接著選面談時間' : '已排程', status:'進度已更新', comment:'已留言', meet: payload.at ? '已請申請人確認面談時間' : '已取消面談', meetSkip:'免面談，已通知申請人'}[op];
      toast(msg);
      if(needMeet && $('mDay')){ $('mDay').scrollIntoView({block:'center', behavior:'smooth'}); $('mDay').focus({preventScroll:true}); }
      if(op === 'approve' || (op === 'status' && payload.status === '已結案')) FX.burst(innerWidth - 200, 140, 110);
    }catch(err){ toast(err.message); b.disabled = false; b.classList.remove('loading'); b.textContent = label; }
  }

  function csv(){
    const L = visible();
    const H = ['單號','送出時間','狀態','部門','申請人','部門主管','需求類型','優先等級','需求標題','期望完成日','面談','負責人','評估工時','排程開始','排程結束','主管審核','審核意見'];
    const rows = L.map(i => { const s = i.summary || {}, p = i.plan || {}, r = i.review || {};
      return [i.id, fmt(i.created), i.status, s.dept, s.name, s.manager, s.type, s.pri, s.title, fmtD(s.due), meetS(i.meet), p.owner, p.hours, fmtD(p.start), fmtD(p.end), r.result ? r.by + ' ' + r.result : '', r.note]; });
    const text = '﻿' + [H].concat(rows).map(r => r.map(v => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], {type:'text/csv'})); a.download = '需求統整_' + new Date().toISOString().slice(0,10) + '.csv';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ---------- 啟動 ---------- */
  window.REQ = {
    async start(){
      if(!CFG){ try{ CFG = await (await fetch('form.json?t=' + Date.now(), {cache:'no-store'})).json(); }catch(e){ root().innerHTML = '<div class="card">讀不到設定，請重新整理。</div>'; return; } }
      if(!URL_()) return vSetup();
      if(!store.get('dd-pin')) return vLogin();
      if(!ME){ root().innerHTML = '<div class="loading">登入中…</div>'; try{ const j = await call({action:'login', pin: store.get('dd-pin')}); ME = {name:j.name, role:j.role}; }catch(err){ store.del('dd-pin'); return vLogin(err.message); } }
      vMain(); load();
    },
    stop(){ clearInterval(timer); }
  };
})();
