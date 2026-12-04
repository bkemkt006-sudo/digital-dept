/* 共用：自製下拉選單、主題切換與細緻動態（前台、後台都載入） */
(function(){
  const THEME_KEY = 'dd-theme';
  // 2026-12-02 起全站一律亮色（淺綠、亮綠），不跟系統深色模式、也不給切換
  document.documentElement.setAttribute('data-theme', 'light');
  try{ localStorage.removeItem(THEME_KEY); }catch(e){}

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const VAL = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  const IDX = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');
  let openOne = null, uid = 0;

  /* ================= 自製下拉 ================= */
  function enhance(sel){
    if(sel._cs || sel.multiple || sel.closest('[data-native]')) return;
    const id = 'cs' + (++uid);
    const wrap = document.createElement('div'); wrap.className = 'cs';
    sel.parentNode.insertBefore(wrap, sel); wrap.appendChild(sel);
    sel.classList.add('cs-native'); sel.tabIndex = -1; sel.setAttribute('aria-hidden', 'true');
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'cs-btn'; btn.setAttribute('aria-haspopup', 'listbox'); btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = '<span class="cs-val"></span><svg class="cs-arrow" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const lab = sel.id && document.querySelector('label[for="' + CSS.escape(sel.id) + '"]');
    if(lab){ const lid = lab.id || (lab.id = id + '-l'); btn.setAttribute('aria-labelledby', lid + ' ' + id + '-b'); }
    btn.id = id + '-b';
    const pop = document.createElement('div'); pop.className = 'cs-pop'; pop.hidden = true;
    pop.innerHTML = '<div class="cs-search-w"><input type="text" class="cs-search" placeholder="搜尋…" aria-label="搜尋選項" autocomplete="off"></div><ul class="cs-list" role="listbox" id="' + id + '-l2" tabindex="-1"></ul>';
    wrap.appendChild(btn); wrap.appendChild(pop);
    const list = pop.querySelector('.cs-list'), search = pop.querySelector('.cs-search');
    let active = -1, items = [];

    const opts = () => [...sel.options].filter(o => !o.hidden);
    function refresh(){
      const o = sel.options[IDX.get.call(sel)];
      const v = btn.querySelector('.cs-val');
      v.innerHTML = o ? esc(o.textContent) + (o.dataset.tag ? '<em class="cs-tag" data-t="' + esc(o.dataset.tag) + '">' + esc(o.dataset.tag) + '</em>' : '') : '';
      btn.classList.toggle('placeholder', !o || o.value === '');
      btn.disabled = sel.disabled;
      wrap.classList.toggle('bad', sel.classList.contains('bad'));
      wrap.classList.toggle('disabled', sel.disabled);
    }
    function build(filter){
      const q = (filter || '').trim().toLowerCase();
      items = opts().filter(o => !q || (o.textContent + ' ' + (o.dataset.tag || '')).toLowerCase().includes(q));
      list.innerHTML = items.length ? items.map((o,i) => '<li role="option" id="' + id + '-o' + i + '" data-i="' + i + '" aria-selected="' + (o.selected) + '" class="' + (o.value === '' ? 'ph ' : '') + (o.selected ? 'sel' : '') + '" style="--d:' + Math.min(i, 12) * 22 + 'ms"><span>' + esc(o.textContent) + (o.dataset.tag ? '<em class="cs-tag" data-t="' + esc(o.dataset.tag) + '">' + esc(o.dataset.tag) + '</em>' : '') + '</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></li>').join('')
        : '<li class="cs-empty">找不到符合的選項</li>';
      setActive(Math.max(0, items.findIndex(o => o.selected)));
    }
    function setActive(i){
      if(!items.length) return;
      active = Math.max(0, Math.min(items.length - 1, i));
      list.querySelectorAll('[role=option]').forEach((li,k) => li.classList.toggle('act', k === active));
      const li = list.querySelector('[data-i="' + active + '"]');
      if(li){ list.setAttribute('aria-activedescendant', li.id); li.scrollIntoView({block:'nearest'}); }
    }
    function open(){
      if(sel.disabled) return;
      if(openOne && openOne !== api) openOne.close();
      openOne = api;
      const many = opts().length > 7;
      pop.classList.toggle('has-search', many); search.value = '';
      build('');
      pop.hidden = false;
      const r = btn.getBoundingClientRect(), below = innerHeight - r.bottom;
      pop.classList.toggle('up', below < 280 && r.top > below);
      wrap.classList.add('open'); btn.setAttribute('aria-expanded', 'true');
      requestAnimationFrame(() => pop.classList.add('in'));
      // 手機不自動聚焦搜尋框，免得一打開就跳鍵盤；要搜尋再點搜尋框
      const touch = window.matchMedia && matchMedia('(hover: none), (pointer: coarse)').matches;
      (many && !touch ? search : list).focus({preventScroll:true});
    }
    function close(focusBtn){
      if(!wrap.classList.contains('open')) return;
      pop.classList.remove('in'); wrap.classList.remove('open'); btn.setAttribute('aria-expanded', 'false');
      setTimeout(() => { if(!wrap.classList.contains('open')) pop.hidden = true; }, 160);
      if(openOne === api) openOne = null;
      if(focusBtn) btn.focus({preventScroll:true});
    }
    function pick(i){
      const o = items[i]; if(!o) return;
      const changed = !o.selected;
      VAL.set.call(sel, o.value); refresh();
      close(true);
      btn.classList.remove('pop'); void btn.offsetWidth; btn.classList.add('pop');
      if(changed){ sel.dispatchEvent(new Event('input', {bubbles:true})); sel.dispatchEvent(new Event('change', {bubbles:true})); }
    }
    function keys(e){
      if(e.key === 'ArrowDown'){ e.preventDefault(); setActive(active + 1); }
      else if(e.key === 'ArrowUp'){ e.preventDefault(); setActive(active - 1); }
      else if(e.key === 'Home'){ e.preventDefault(); setActive(0); }
      else if(e.key === 'End'){ e.preventDefault(); setActive(items.length - 1); }
      else if(e.key === 'Enter'){ e.preventDefault(); pick(active); }
      else if(e.key === 'Escape'){ e.preventDefault(); close(true); }
      else if(e.key === 'Tab'){ close(false); }
      else if(e.target === list && e.key.length === 1 && !e.ctrlKey && !e.metaKey){
        const k = items.findIndex((o,i) => i > active && o.textContent.startsWith(e.key)); const k2 = k < 0 ? items.findIndex(o => o.textContent.startsWith(e.key)) : k;
        if(k2 >= 0) setActive(k2);
      }
    }
    btn.addEventListener('click', () => wrap.classList.contains('open') ? close(true) : open());
    btn.addEventListener('keydown', e => { if(['ArrowDown','ArrowUp','Enter',' '].includes(e.key)){ e.preventDefault(); open(); } });
    list.addEventListener('keydown', keys);
    search.addEventListener('keydown', keys);
    search.addEventListener('input', () => build(search.value));
    list.addEventListener('pointermove', e => { const li = e.target.closest('[role=option]'); if(li) setActive(+li.dataset.i); });
    list.addEventListener('click', e => { const li = e.target.closest('[role=option]'); if(li) pick(+li.dataset.i); });
    sel.addEventListener('focus', () => btn.focus());

    // 程式改 value／選項／disabled／錯誤標記時同步畫面
    Object.defineProperty(sel, 'value', {configurable:true, get(){ return VAL.get.call(sel); }, set(v){ VAL.set.call(sel, v); refresh(); }});
    Object.defineProperty(sel, 'selectedIndex', {configurable:true, get(){ return IDX.get.call(sel); }, set(v){ IDX.set.call(sel, v); refresh(); }});
    new MutationObserver(() => { refresh(); if(!pop.hidden) build(search.value); }).observe(sel, {childList:true, subtree:true, attributes:true, attributeFilter:['class','disabled']});
    if(sel.form) sel.form.addEventListener('reset', () => setTimeout(refresh));
    const api = {open, close, refresh};
    sel._cs = api;
    refresh();
  }

  /* ================= 自製日期選單 ================= */
  const IVAL = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  const WK = ['日','一','二','三','四','五','六'];
  const p2 = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  const parse = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  function enhanceDate(inp){
    if(inp._cd) return;
    const id = 'cd' + (++uid);
    const wrap = document.createElement('div'); wrap.className = 'cs cd';
    inp.parentNode.insertBefore(wrap, inp); wrap.appendChild(inp);
    inp.classList.add('cs-native'); inp.tabIndex = -1; inp.setAttribute('aria-hidden', 'true');
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'cs-btn'; btn.setAttribute('aria-haspopup', 'dialog'); btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = '<span class="cs-val"></span><svg class="cd-ico" viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="4.5" width="14" height="12.5" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3 8.5h14M7 2.8v3.4M13 2.8v3.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
    const lab = inp.id && document.querySelector('label[for="' + CSS.escape(inp.id) + '"]');
    if(lab){ const lid = lab.id || (lab.id = id + '-l'); btn.setAttribute('aria-labelledby', lid + ' ' + id + '-b'); }
    btn.id = id + '-b';
    const pop = document.createElement('div'); pop.className = 'cs-pop cd-pop'; pop.hidden = true; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', '選擇日期');
    pop.innerHTML = '<div class="cd-head"><button type="button" class="cd-nav" data-m="-1" aria-label="上個月"><svg viewBox="0 0 16 16"><path d="M10 3.5L5.5 8l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
      '<div class="cd-title" aria-live="polite"></div><button type="button" class="cd-nav" data-m="1" aria-label="下個月"><svg viewBox="0 0 16 16"><path d="M6 3.5L10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>' +
      '<div class="cd-wk">' + WK.map(w => '<span>' + w + '</span>').join('') + '</div><div class="cd-grid" role="grid" tabindex="-1"></div>' +
      '<div class="cd-foot"><button type="button" class="cd-today">今天</button><button type="button" class="cd-clear">清除</button></div>';
    wrap.appendChild(btn); wrap.appendChild(pop);
    const grid = pop.querySelector('.cd-grid'), title = pop.querySelector('.cd-title');
    let view = new Date(), focus = new Date();
    const lim = () => ({min: parse(inp.min), max: parse(inp.max)});
    const off = d => { const {min, max} = lim(); return (min && d < min) || (max && d > max); };
    function refresh(){
      const d = parse(IVAL.get.call(inp)), v = btn.querySelector('.cs-val');
      v.textContent = d ? d.getFullYear() + '/' + p2(d.getMonth() + 1) + '/' + p2(d.getDate()) + '（' + WK[d.getDay()] + '）' : '請選擇日期';
      btn.classList.toggle('placeholder', !d);
      wrap.classList.toggle('bad', inp.classList.contains('bad'));
    }
    function draw(dir){
      const y = view.getFullYear(), m = view.getMonth(), first = new Date(y, m, 1), start = new Date(y, m, 1 - first.getDay());
      const sel = parse(IVAL.get.call(inp)), t = ymd(new Date());
      title.textContent = y + ' 年 ' + (m + 1) + ' 月';
      let h = '';
      for(let i = 0; i < 42; i++){
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i), k = ymd(d);
        const cls = ['cd-day', d.getMonth() !== m ? 'out' : '', k === t ? 'today' : '', sel && k === ymd(sel) ? 'sel' : '', ymd(focus) === k ? 'act' : '', (d.getDay() % 6 === 0) ? 'we' : ''].filter(Boolean).join(' ');
        h += '<button type="button" role="gridcell" class="' + cls + '" data-d="' + k + '"' + (off(d) ? ' disabled' : '') + ' tabindex="-1" style="--i:' + i + '" aria-label="' + (d.getMonth() + 1) + '月' + d.getDate() + '日 星期' + WK[d.getDay()] + '"' + (sel && k === ymd(sel) ? ' aria-selected="true"' : '') + '>' + d.getDate() + '</button>';
      }
      grid.innerHTML = h;
      grid.classList.remove('sl', 'sr'); if(dir){ void grid.offsetWidth; grid.classList.add(dir > 0 ? 'sl' : 'sr'); }
    }
    function move(days){
      const n = new Date(focus.getFullYear(), focus.getMonth(), focus.getDate() + days);
      const dir = n.getMonth() !== view.getMonth() || n.getFullYear() !== view.getFullYear() ? (n > focus ? 1 : -1) : 0;
      focus = n; view = new Date(n.getFullYear(), n.getMonth(), 1); draw(dir);
    }
    function shiftMonth(k){ view = new Date(view.getFullYear(), view.getMonth() + k, 1); focus = new Date(view.getFullYear(), view.getMonth(), Math.min(focus.getDate(), 28)); draw(k); }
    function open(){
      if(openOne && openOne !== api) openOne.close();
      openOne = api;
      const sel = parse(IVAL.get.call(inp)); focus = sel || new Date(); view = new Date(focus.getFullYear(), focus.getMonth(), 1);
      draw(0); pop.hidden = false;
      const r = btn.getBoundingClientRect(), below = innerHeight - r.bottom;
      pop.classList.toggle('up', below < 380 && r.top > below);
      wrap.classList.add('open'); btn.setAttribute('aria-expanded', 'true');
      requestAnimationFrame(() => pop.classList.add('in'));
      grid.focus({preventScroll:true});
    }
    function close(focusBtn){
      if(!wrap.classList.contains('open')) return;
      pop.classList.remove('in'); wrap.classList.remove('open'); btn.setAttribute('aria-expanded', 'false');
      setTimeout(() => { if(!wrap.classList.contains('open')) pop.hidden = true; }, 160);
      if(openOne === api) openOne = null;
      if(focusBtn) btn.focus({preventScroll:true});
    }
    function set(v){
      const changed = IVAL.get.call(inp) !== v;
      IVAL.set.call(inp, v); refresh(); close(true);
      btn.classList.remove('pop'); void btn.offsetWidth; btn.classList.add('pop');
      if(changed){ inp.dispatchEvent(new Event('input', {bubbles:true})); inp.dispatchEvent(new Event('change', {bubbles:true})); }
    }
    btn.addEventListener('click', () => wrap.classList.contains('open') ? close(true) : open());
    btn.addEventListener('keydown', e => { if(['ArrowDown','Enter',' '].includes(e.key)){ e.preventDefault(); open(); } });
    pop.addEventListener('click', e => {
      const n = e.target.closest('.cd-nav'); if(n){ shiftMonth(+n.dataset.m); return; }
      const d = e.target.closest('.cd-day'); if(d && !d.disabled){ set(d.dataset.d); return; }
      if(e.target.closest('.cd-today')){ const t = new Date(); if(!off(t)) set(ymd(t)); return; }
      if(e.target.closest('.cd-clear')){ set(''); }
    });
    grid.addEventListener('keydown', e => {
      const K = {ArrowLeft:-1, ArrowRight:1, ArrowUp:-7, ArrowDown:7};
      if(K[e.key]){ e.preventDefault(); move(K[e.key]); }
      else if(e.key === 'PageUp'){ e.preventDefault(); shiftMonth(-1); }
      else if(e.key === 'PageDown'){ e.preventDefault(); shiftMonth(1); }
      else if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); if(!off(focus)) set(ymd(focus)); }
      else if(e.key === 'Escape'){ e.preventDefault(); close(true); }
    });
    pop.addEventListener('keydown', e => { if(e.key === 'Escape'){ e.preventDefault(); close(true); } if(e.key === 'Tab' && !pop.contains(document.activeElement)) close(false); });
    inp.addEventListener('focus', () => btn.focus());
    Object.defineProperty(inp, 'value', {configurable:true, get(){ return IVAL.get.call(inp); }, set(v){ IVAL.set.call(inp, v); refresh(); }});
    new MutationObserver(refresh).observe(inp, {attributes:true, attributeFilter:['class','min','max']});
    if(inp.form) inp.form.addEventListener('reset', () => setTimeout(refresh));
    const api = {open, close, refresh};
    inp._cd = api;
    refresh();
  }

  document.addEventListener('pointerdown', e => { if(openOne && !e.target.closest('.cs.open')) openOne.close(false); });
  // 只有寬度變（轉向、拉視窗）才關；手機鍵盤彈出只改高度，不能關，不然會下拉、鍵盤一直互跳
  let lastW = innerWidth;
  window.addEventListener('resize', () => { if(innerWidth === lastW) return; lastW = innerWidth; if(openOne) openOne.close(false); });
  function enhanceAll(root){ (root || document).querySelectorAll('select').forEach(enhance); (root || document).querySelectorAll('input[type=date]').forEach(enhanceDate); }
  new MutationObserver(ms => { for(const m of ms) for(const n of m.addedNodes) if(n.nodeType === 1){ if(n.tagName === 'SELECT') enhance(n); else if(n.tagName === 'INPUT' && n.type === 'date') enhanceDate(n); else if(n.querySelector) enhanceAll(n); } })
    .observe(document.documentElement, {childList:true, subtree:true});
  document.addEventListener('DOMContentLoaded', () => enhanceAll());

  /* ================= 主題切換（淺色瓷白 / 深色裝甲） ================= */
  const prefersDark = () => window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  function currentTheme(){
    const attr = document.documentElement.getAttribute('data-theme');
    return (attr === 'light' || attr === 'dark') ? attr : (prefersDark() ? 'dark' : 'light');
  }
  function updateThemeBtns(){
    const dark = currentTheme() === 'dark';
    document.querySelectorAll('[data-theme-toggle]').forEach(btn => {
      btn.setAttribute('aria-pressed', String(dark));
      btn.setAttribute('title', dark ? '切換為淺色模式' : '切換為深色模式');
      btn.innerHTML = dark
        ? '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="8" cy="8" r="3.2"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1" stroke-linecap="round"/></svg><span>淺色</span>'
        : '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M12.8 9.8A5.3 5.3 0 0 1 6.2 3.2a5.5 5.5 0 1 0 6.6 6.6Z" stroke-linejoin="round"/></svg><span>深色</span>';
    });
  }
  function toggleTheme(){
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try{ localStorage.setItem(THEME_KEY, next); }catch(e){}
    updateThemeBtns();
  }
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-theme-toggle]');
    if(btn) toggleTheme();
  });
  document.addEventListener('DOMContentLoaded', updateThemeBtns);

  /* ================= 視覺風格切換（firefly / sage / sixpaths） ================= */
  const VALID_STYLES = ['firefly', 'sage', 'sixpaths'];
  function applyStyle(style){
    const s = VALID_STYLES.includes(style) ? style : 'firefly';
    document.documentElement.setAttribute('data-style', s);
    return s;
  }

  /* ================= 細緻動態 ================= */
  // 捲動進場
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(en => { if(en.isIntersecting){ en.target.classList.add('in'); io.unobserve(en.target); } }), {rootMargin:'0px 0px -6% 0px'}) : null;
  function reveal(root){
    (root || document).querySelectorAll('[data-reveal]:not(.in)').forEach((el, i) => {
      el.style.setProperty('--rd', (i % 6) * 45 + 'ms');
      if(io){ el.classList.add('rv'); io.observe(el); } else el.classList.add('in');
    });
  }

  // 風格自適應微光粒子（流螢：青螢鍛金；仙人：金琥珀朱紅；六道：陽之力聖金）
  function burst(x, y, n){
    if(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const cv = document.createElement('canvas'), dpr = Math.min(2, devicePixelRatio || 1);
    cv.className = 'fx-canvas'; cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; document.body.appendChild(cv);
    const g = cv.getContext('2d'); g.scale(dpr, dpr);
    const st = document.documentElement.getAttribute('data-style');
    const cols = st === 'sage'
      ? ['#F2B44A', '#EB5C44', '#D4DCE6', '#FFD98A', '#C93B27']
      : st === 'sixpaths'
      ? ['#F3C754', '#7CE0D3', '#E8EEF5', '#D9A32A', '#FFF6D6']
      : ['#66E6C4', '#DFB371', '#F4DFB0', '#E66D42', '#34A88D'];
    const count = Math.min(54, Math.max(22, Math.round((n || 50) * 0.6)));
    const ps = Array.from({length: count}, () => {
      const spread = (Math.random() - 0.5) * 4.4;
      const lift = -(1.2 + Math.random() * 3.4);
      return {
        x: x + (Math.random() - 0.5) * 32,
        y: y + (Math.random() - 0.5) * 14,
        vx: spread,
        vy: lift,
        s: 1.5 + Math.random() * 2.6,
        c: cols[Math.random() * cols.length | 0],
        phase: Math.random() * Math.PI * 2,
        sway: 0.4 + Math.random() * 0.9,
        life: 0.65 + Math.random() * 0.35
      };
    });
    const t0 = performance.now();
    (function f(t){
      const elapsed = (t - t0) / 1450;
      g.clearRect(0, 0, innerWidth, innerHeight);
      if(elapsed >= 1){ cv.remove(); return; }
      ps.forEach(p => {
        const k = Math.min(1, elapsed / p.life);
        if(k >= 1) return;
        p.vx *= 0.975;
        p.vy = p.vy * 0.985 - 0.018;
        p.x += p.vx + Math.sin(elapsed * 9 + p.phase) * p.sway * 0.45;
        p.y += p.vy;
        const alpha = Math.sin(k * Math.PI) * 0.92;
        const r = p.s * (1 - k * 0.35);
        g.save();
        g.globalAlpha = alpha * 0.32;
        g.fillStyle = p.c;
        g.beginPath(); g.arc(p.x, p.y, r * 2.6, 0, Math.PI * 2); g.fill();
        g.globalAlpha = alpha;
        g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2); g.fill();
        g.restore();
      });
      requestAnimationFrame(f);
    })(t0);
  }
  function burstAt(el, n){ const r = el.getBoundingClientRect(); burst(r.left + r.width/2, r.top + r.height/2, n); }

  // 單號俐落計數定位（乾淨英數字元，無雜亂符號）
  function scramble(el, text, ms){
    if(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches){ el.textContent = text; return; }
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789';
    const t0 = performance.now(); ms = Math.min(580, ms || 520);
    (function f(t){
      const k = Math.min(1, (t - t0) / ms), n = Math.floor(k * text.length);
      el.textContent = text.slice(0, n) + Array.from(text.slice(n), ch => ch === '-' ? '-' : chars[Math.random() * chars.length | 0]).join('');
      if(k < 1) requestAnimationFrame(f); else el.textContent = text;
    })(t0);
  }

  // 錯誤欄位輕微提示震動
  function shake(els){ els.forEach(el => { const t = el.closest('.cs') || el; t.classList.remove('shake'); void t.offsetWidth; t.classList.add('shake'); }); }

  /* ================= 流螢專屬：100% 純程式即時 3D WebGL 光翼展開與射線步進核心引擎 ================= */
  function createFireflyWebGL(canvas){
    const gl = canvas.getContext('webgl', {alpha:false, antialias:true, depth:false, stencil:false});
    if(!gl) return null;
    const vsSrc = 'attribute vec2 p;varying vec2 v;void main(){v=p*0.5+0.5;gl_Position=vec4(p,0.0,1.0);}';
    const fsSrc = [
      'precision highp float;',
      'varying vec2 v;',
      'uniform float u_t;',
      'uniform vec2 u_res;',
      'uniform vec2 u_mouse;',
      'mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}',
      'float sdOctaExact(vec3 p,float s){',
      '  p=abs(p);float m=p.x+p.y+p.z-s;vec3 q;',
      '  if(3.0*p.x<m) q=p.xyz; else if(3.0*p.y<m) q=p.yzx; else if(3.0*p.z<m) q=p.zxy; else return m*0.57735027;',
      '  float k=clamp(0.5*(q.z-q.y+s),0.0,s);',
      '  return length(vec3(q.x,q.y-s+k,q.z-k));',
      '}',
      'vec2 mapScene(vec3 p){',
      '  vec3 q=p; q.xz*=rot(u_t*0.42);',
      '  float core=sdOctaExact(q*vec3(1.52,0.82,1.52),0.34)/1.52;',
      '  vec2 res=vec2(core,0.0);',
      '  vec3 g1=p; g1.yz*=rot(1.12+sin(u_t*0.42)*0.08); g1.xz*=rot(-0.30+u_t*0.25);',
      '  float r1=length(vec2(length(g1.xz)-0.46,g1.y))-0.010;',
      '  if(r1<res.x) res=vec2(r1,1.0);',
      '  vec3 g2=p; g2.yz*=rot(-0.88+cos(u_t*0.36)*0.07); g2.xz*=rot(0.45-u_t*0.32);',
      '  float r2=length(vec2(length(g2.xz)-0.34,g2.y))-0.007;',
      '  if(r2<res.x) res=vec2(r2,2.0);',
      '  return res;',
      '}',
      'vec3 calcNormal(vec3 p){',
      '  vec2 e=vec2(0.0012,0.0);',
      '  return normalize(vec3(',
      '    mapScene(p+e.xyy).x-mapScene(p-e.xyy).x,',
      '    mapScene(p+e.yxy).x-mapScene(p-e.yxy).x,',
      '    mapScene(p+e.yyx).x-mapScene(p-e.yyx).x));',
      '}',
      'vec3 evalTechBlade(vec3 ro,vec3 rd,vec3 pivot,float yaw,float pitch,float roll,float len,float wid,float side,float phase,float t,inout float cv,inout float sh){',
      '  vec3 o=ro-pivot,d=rd;',
      '  o.xz*=rot(-yaw); d.xz*=rot(-yaw);',
      '  o.yz*=rot(-pitch); d.yz*=rot(-pitch);',
      '  o.xy*=rot(-roll); d.xy*=rot(-roll);',
      '  if(abs(d.z)<0.0005) return vec3(0.0);',
      '  float dist=-o.z/d.z;',
      '  if(dist<0.1||dist>18.0) return vec3(0.0);',
      '  vec3 hit=o+d*dist;',
      '  float x=hit.x*side, y=hit.y, u=x/len;',
      '  if(u<-0.10||u>1.15) return vec3(0.0);',
      '  float uc=clamp(u,0.0,1.0);',
      '  float topY=wid*mix(0.28,0.0,pow(uc,1.48))+wid*0.16*smoothstep(0.0,0.12,uc)*(1.0-uc);',
      '  float botY=-wid*(0.30*(1.0-uc)*smoothstep(0.0,0.10,uc))+wid*0.12*smoothstep(0.42,0.45,uc)*(1.0-uc);',
      '  float sd=max(max(y-topY,botY-y),max(-x,x-len));',
      '  float body=1.0-smoothstep(-0.0035,0.0035,sd);',
      '  float edge=exp(-abs(sd)*185.0)*smoothstep(-0.008,0.014,u)*(1.0-smoothstep(0.99,1.02,u));',
      '  float outerGlow=exp(-max(0.0,sd)*22.0)*smoothstep(-0.05,0.05,u)*(1.0-smoothstep(0.98,1.12,u));',
      '  float spar=smoothstep(0.0,0.015,u)*(1.0-smoothstep(0.36,0.40,u))*smoothstep(topY-wid*0.24,topY-wid*0.20,y)*body;',
      '  float normY=(y-botY)/max(0.001,topY-botY);',
      '  float microLines=smoothstep(0.70,0.96,sin(normY*52.0-uc*16.0));',
      '  float spineLine=exp(-abs(normY-0.64)*42.0)*body;',
      '  float pw=exp(-pow((uc-fract(t*0.36+phase))*6.0,2.0));',
      '  float pw2=exp(-pow((uc-fract(t*0.36+phase+0.5))*7.5,2.0))*0.55;',
      '  vec3 deepJade=vec3(0.02,0.24,0.23), brightMint=vec3(0.28,0.98,0.82), champGold=vec3(0.96,0.78,0.44), emberTip=vec3(0.96,0.48,0.26);',
      '  vec3 bladeTint=mix(deepJade,brightMint*0.42,pow(uc,1.25)*0.62+(1.0-abs(normY-0.5)*2.0)*0.22);',
      '  bladeTint=mix(bladeTint,champGold*0.52,smoothstep(0.68,1.0,uc)*0.65);',
      '  vec3 col=bladeTint*body*(0.46+0.34*microLines);',
      '  col+=mix(brightMint,champGold,0.58)*spineLine*(0.48+0.92*pw);',
      '  col+=mix(brightMint,champGold,smoothstep(0.42,0.95,uc))*body*(pw+pw2)*0.58;',
      '  vec3 edgeCol=mix(mix(brightMint,champGold,smoothstep(0.60,0.94,uc)),emberTip,smoothstep(0.86,1.0,uc)*0.68);',
      '  col+=edgeCol*edge*(1.35+0.55*pw);',
      '  col+=mix(vec3(0.16,0.88,0.74),champGold,uc*0.40)*outerGlow*0.13;',
      '  vec3 sparCol=vec3(0.86,0.90,0.89)*(0.68+0.38*normY-0.18*uc)+brightMint*edge*0.32;',
      '  cv=max(cv,clamp(body*0.90+edge*0.85+outerGlow*0.12,0.0,1.0)); sh=max(sh,outerGlow);',
      '  return mix(col,sparCol,spar*0.95);',
      '}',
      'vec3 evalHoloRing(vec3 ro,vec3 rd,float yaw,float pitch,float rad,float thick,float t,vec3 tint,inout float cv){',
      '  vec3 o=ro,d=rd;',
      '  o.xz*=rot(-yaw); d.xz*=rot(-yaw); o.yz*=rot(-pitch); d.yz*=rot(-pitch);',
      '  if(abs(d.z)<0.0005) return vec3(0.0);',
      '  float dist=-o.z/d.z;',
      '  if(dist<0.2||dist>18.0) return vec3(0.0);',
      '  vec2 q=(o+d*dist).xy; float r=length(q), ang=atan(q.y,q.x);',
      '  float ring=exp(-abs(r-rad)/thick);',
      '  float ticks=smoothstep(0.78,0.96,cos(ang*40.0+t*0.5));',
      '  float seg=smoothstep(0.0,0.25,sin(ang*3.0-t*0.45));',
      '  float a=ring*(0.12+0.44*seg+0.42*ticks); cv=max(cv,clamp(a*1.5,0.0,1.0));',
      '  return tint*a;',
      '}',
      'void main(){',
      '  vec2 uv=v;',
      '  float ar=u_res.x/max(u_res.y,1.0);',
      '  float isMob=step(ar,1.35);',
      '  vec2 ctr=mix(vec2(0.74,0.50), vec2(0.76,0.74), isMob);',
      '  vec2 p=(uv-ctr)*vec2(ar,1.0);',
      '  float t=u_t;',
      '  float mx=(u_mouse.x-0.5)*0.50, my=(u_mouse.y-0.5)*0.34;',
      '  vec3 ro=vec3(0.0,0.06,mix(3.60,4.85,isMob));',
      '  vec3 rd=normalize(vec3(p,-1.85));',
      '  float ry=-0.28+mx+sin(t*0.35)*0.05, rx=0.14+my+cos(t*0.28)*0.035;',
      '  ro.xz*=rot(ry); rd.xz*=rot(ry); ro.yz*=rot(rx); rd.yz*=rot(rx);',
      '  vec3 col=vec3(0.0); float cv=0.0, sh=0.0;',
      '  float coreAng=atan(p.y,p.x);',
      '  float shafts=pow(0.5+0.5*sin(coreAng*6.0-t*0.35),3.0)*exp(-length(p)*1.55);',
      '  float haze=exp(-dot(p,p)*1.85);',
      '  col+=vec3(0.07,0.30,0.26)*haze*0.55+vec3(0.14,0.44,0.38)*shafts*0.14;',
      '  if(rd.y<-0.02){',
      '    float tf=(-0.96-ro.y)/rd.y;',
      '    if(tf>0.0&&tf<14.0){',
      '      vec3 fp=ro+rd*tf; float fade=exp(-length(fp.xz)*0.44);',
      '      vec2 grid=abs(fract(fp.xz*1.5-0.5)-0.5);',
      '      float gline=smoothstep(0.022+tf*0.007,0.0,min(grid.x,grid.y));',
      '      float pool=exp(-dot(fp.xz,fp.xz)*0.65);',
      '      col+=vec3(0.22,0.88,0.74)*(gline*0.055*fade+pool*0.14); cv=max(cv,gline*0.18*fade);',
      '      col+=vec3(0.94,0.74,0.40)*exp(-dot(fp.xz-vec2(0.22,0.0),fp.xz-vec2(0.22,0.0))*1.8)*0.08;',
      '    }',
      '  }',
      '  col+=evalHoloRing(ro,rd,0.22,1.04,1.06,0.0042,t,vec3(0.30,0.94,0.80),cv);',
      '  col+=evalHoloRing(ro,rd,-0.34,-0.84,0.78,0.0032,-t*1.2,vec3(0.94,0.76,0.44),cv);',
      '  float br=sin(t*1.15)*0.04;',
      '  col+=evalTechBlade(ro,rd,vec3(0.16,0.09,-0.06),0.15,0.07,0.48+br,2.05,0.36,1.0,0.00,t,cv,sh);',
      '  col+=evalTechBlade(ro,rd,vec3(0.18,-0.01,0.02),0.04,-0.05,0.16+br*0.7,1.82,0.30,1.0,0.25,t,cv,sh);',
      '  col+=evalTechBlade(ro,rd,vec3(0.15,-0.13,0.09),-0.08,-0.12,-0.18-br*0.5,1.42,0.24,1.0,0.52,t,cv,sh);',
      '  col+=evalTechBlade(ro,rd,vec3(-0.16,0.09,-0.12),-0.34,0.08,-0.45-br,1.54,0.30,-1.0,0.14,t,cv,sh);',
      '  col+=evalTechBlade(ro,rd,vec3(-0.18,-0.01,-0.04),-0.22,-0.04,-0.13-br*0.6,1.30,0.24,-1.0,0.42,t,cv,sh);',
      '  col+=evalTechBlade(ro,rd,vec3(-0.14,-0.13,0.04),-0.12,-0.10,0.20+br*0.5,1.00,0.18,-1.0,0.70,t,cv,sh);',
      '  float td=0.0,matId=-1.0; bool hit=false;',
      '  for(int i=0;i<44;i++){vec3 cp=ro+rd*td;vec2 h=mapScene(cp);if(h.x<0.0012){hit=true;matId=h.y;break;}if(td>8.0)break;td+=h.x;}',
      '  if(hit){',
      '    vec3 cp=ro+rd*td,N=calcNormal(cp),V=-rd;',
      '    vec3 L1=normalize(vec3(0.70,0.85,0.75)),L2=normalize(vec3(-0.80,-0.20,0.55));',
      '    vec3 H1=normalize(L1+V),H2=normalize(L2+V);',
      '    float diff1=max(dot(N,L1),0.0),diff2=max(dot(N,L2),0.0);',
      '    float spec1=pow(max(dot(N,H1),0.0),80.0),spec2=pow(max(dot(N,H2),0.0),40.0);',
      '    float fres=pow(1.0-max(dot(N,V),0.0),2.8);',
      '    vec3 surf;',
      '    if(matId<0.5){',
      '      float slit=exp(-abs(cp.x)*28.0)*exp(-abs(cp.y)*5.0);',
      '      float fe=pow(1.0-abs(dot(N,V)),2.4);',
      '      surf=vec3(0.010,0.044,0.052)*(0.24+0.88*diff1)+vec3(0.24,0.98,0.82)*(fres*1.12+fe*0.32+spec2*0.60)+vec3(1.0,0.84,0.48)*(slit*1.28+spec1*2.05)+vec3(0.95,0.52,0.25)*diff2*0.20;',
      '    } else if(matId<1.5){',
      '      surf=vec3(0.42,0.33,0.16)*(0.4+1.0*diff1)+vec3(1.0,0.90,0.66)*(spec1*1.7+fres*0.75);',
      '    } else {',
      '      surf=vec3(0.10,0.14,0.16)*(0.4+0.9*diff1)+vec3(0.45,0.98,0.86)*(spec1*1.4+fres*0.9);',
      '    }',
      '    col=mix(col,surf,0.98); cv=1.0;',
      '  }',
      '  col+=vec3(0.28,0.96,0.80)*exp(-dot(p,p)*32.0)*0.26+vec3(1.0,0.84,0.50)*exp(-dot(p,p)*140.0)*0.38; cv=max(cv,clamp(exp(-dot(p,p)*32.0)*0.5,0.0,1.0));',
      '  float mobScrim=clamp(0.60*smoothstep(0.66,0.16,uv.y)+0.30*smoothstep(0.58,0.10,uv.x),0.0,0.88);',
      '  float leftScrim=mix(smoothstep(0.50,0.12,uv.x)*0.90, mobScrim, isMob);',
      '  cv*=1.0-leftScrim;',
      '  col=(col*(2.51*col+0.03))/(col*(2.43*col+0.59)+0.14);',
      '  vec3 sc=pow(clamp(col,0.0,1.0),vec3(0.92));',
      '  vec3 bg=mix(vec3(0.965,0.953,0.925),vec3(0.918,0.953,0.937),smoothstep(0.15,0.95,uv.x));',
      '  bg=mix(bg,vec3(0.80,0.93,0.89),haze*0.55*(1.0-leftScrim));',
      '  bg=mix(bg,vec3(0.12,0.55,0.47),clamp(sh,0.0,1.0)*0.38*(1.0-leftScrim));',
      '  gl_FragColor=vec4(mix(bg,sc,cv),1.0);',
      '}'
    ].join('\n');
    const compile = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
    };
    const vs = compile(gl.VERTEX_SHADER, vsSrc), fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    if(!vs || !fs) return null;
    const prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if(!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    gl.useProgram(prog);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const uT = gl.getUniformLocation(prog, 'u_t'), uRes = gl.getUniformLocation(prog, 'u_res'), uMouse = gl.getUniformLocation(prog, 'u_mouse');
    return {
      resize(w, h){
        const dpr = Math.min(1.5, devicePixelRatio || 1);
        canvas.width = Math.max(1, Math.round(w * dpr));
        canvas.height = Math.max(1, Math.round(h * dpr));
        gl.viewport(0, 0, canvas.width, canvas.height);
      },
      render(t, mx, my){
        gl.uniform1f(uT, t);
        gl.uniform2f(uRes, canvas.width, canvas.height);
        gl.uniform2f(uMouse, mx, 1.0 - my);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      },
      destroy(){ try{ gl.getExtension('WEBGL_lose_context')?.loseContext(); }catch(e){} }
    };
  }

  /* ================= 頁首 3D 互動視差 × 角色專屬環境粒子 × 流螢純程式 3D 光翼引擎 ================= */
  let heroCleanup = null;
  function initHeroStage(style){
    if(heroCleanup){ heroCleanup(); heroCleanup = null; }
    const hero = document.querySelector('.hero, [data-hero]');
    const card3d = hero && hero.querySelector('.hero-3d');
    const cv = hero && hero.querySelector('.hero-ambient');
    if(!hero) return;

    const isFF = (style || document.documentElement.getAttribute('data-style') || 'firefly') === 'firefly';
    let shaderCv = null, glShader = null, scrollRail = null, scrollBar = null, ambField = null, ambOrbs = null, teleDock = null;

    if(isFF){
      shaderCv = document.createElement('canvas');
      shaderCv.className = 'hero-shader';
      shaderCv.setAttribute('aria-hidden', 'true');
      hero.insertBefore(shaderCv, hero.firstChild);
      glShader = createFireflyWebGL(shaderCv);
      if(!glShader){ shaderCv.remove(); shaderCv = null; }

      ambField = document.createElement('div');
      ambField.className = 'ff-ambient-field';
      ambField.setAttribute('aria-hidden', 'true');
      ambField.innerHTML = '<i class="orb-a"></i><i class="orb-b"></i><i class="orb-c"></i>';
      document.body.insertBefore(ambField, document.body.firstChild);
      ambOrbs = [...ambField.children];

      scrollRail = document.createElement('div');
      scrollRail.className = 'ff-scroll-rail';
      scrollRail.setAttribute('aria-hidden', 'true');
      scrollBar = document.createElement('i');
      scrollRail.appendChild(scrollBar);
      document.body.appendChild(scrollRail);

      teleDock = document.createElement('div');
      teleDock.className = 'ff-tele';
      teleDock.setAttribute('aria-live', 'polite');
      teleDock.hidden = true;
      teleDock.innerHTML = '<span class="ff-tele-dot"></span><span class="ff-tele-lbl">填報進度</span><b class="ff-tele-num mono">0 / 0</b>';
      document.body.appendChild(teleDock);
    }

    let raf = 0, alive = true, visible = true;
    let tx = 0, ty = 0, rx = 0, ry = 0, hover = false;
    let mxNorm = 0.50, myNorm = 0.50, smx = 0.50, smy = 0.50;

    const onMove = e => {
      if(e.pointerType !== 'mouse') return;
      const r = hero.getBoundingClientRect();
      mxNorm = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
      myNorm = Math.max(0, Math.min(1, (e.clientY - r.top) / Math.max(1, r.height)));
      tx = (mxNorm - 0.5) * 2;
      ty = (myNorm - 0.5) * 2;
      hover = true;
    };
    const onLeave = () => { hover = false; tx = 0; ty = 0; mxNorm = 0.50; myNorm = 0.50; };
    hero.addEventListener('pointermove', onMove, {passive:true});
    hero.addEventListener('pointerleave', onLeave, {passive:true});

    /* 手機沒有滑鼠：依手機左右歪、前後傾帶動光翼（拿手機的角度當中間點，慢慢跟著校正；歪 18 度就轉到底）。
       iPhone 要使用者點一下才拿得到感測器權限：第一次點頁面任何地方時問 */
    let tiltBase = null, tiltOn = false;
    const onTilt = e => {
      if(e.gamma == null || e.beta == null) return;
      tiltBase = tiltBase == null ? e.beta : tiltBase + (e.beta - tiltBase) * 0.004;
      const gx = Math.max(-1, Math.min(1, e.gamma / 18)), gy = Math.max(-1, Math.min(1, (e.beta - tiltBase) / 18));
      mxNorm = 0.5 + gx * 0.5; myNorm = 0.5 + gy * 0.5; tx = gx; ty = gy; hover = true;
    };
    const startTilt = () => { if(tiltOn) return; tiltOn = true; window.addEventListener('deviceorientation', onTilt, {passive:true}); };
    const askTilt = () => {
      document.removeEventListener('touchend', askTilt);
      try{ DeviceOrientationEvent.requestPermission().then(s => { if(s === 'granted') startTilt(); }).catch(() => {}); }catch(e){}
    };
    const touchDev = window.matchMedia && matchMedia('(hover: none), (pointer: coarse)').matches;
    if(touchDev && 'DeviceOrientationEvent' in window){
      if(typeof DeviceOrientationEvent.requestPermission === 'function') document.addEventListener('touchend', askTilt, {passive:true});
      else startTilt();
    }

    /* 流螢專屬：卡片與步驟模組滑鼠追蹤光澤邊框 ＋ 3D 鍛金防偽收據卡傾角反光 */
    let cardRaf = 0, lastPtr = null;
    const onDocMove = e => {
      if(!isFF || e.pointerType !== 'mouse') return;
      lastPtr = e;
      if(cardRaf) return;
      cardRaf = requestAnimationFrame(() => {
        cardRaf = 0;
        const ev = lastPtr; if(!ev) return;
        const targets = document.querySelectorAll('.card, .steps li');
        for(let i = 0; i < targets.length; i++){
          const el = targets[i], r = el.getBoundingClientRect();
          if(ev.clientY >= r.top - 160 && ev.clientY <= r.bottom + 160 && ev.clientX >= r.left - 160 && ev.clientX <= r.right + 160){
            el.style.setProperty('--cx', (ev.clientX - r.left).toFixed(1) + 'px');
            el.style.setProperty('--cy', (ev.clientY - r.top).toFixed(1) + 'px');
            el.setAttribute('data-lit', '1');
          } else if(el.hasAttribute('data-lit')){
            el.removeAttribute('data-lit');
          }
        }
        const tk = document.querySelector('.ticket');
        if(tk && tk.offsetParent){
          const r = tk.getBoundingClientRect();
          if(ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom){
            const nx = (ev.clientX - r.left) / Math.max(1, r.width);
            const ny = (ev.clientY - r.top) / Math.max(1, r.height);
            tk.style.setProperty('--tx', (nx * 100).toFixed(1) + '%');
            tk.style.setProperty('--ty', (ny * 100).toFixed(1) + '%');
            tk.style.transform = 'perspective(820px) rotateY(' + ((nx - 0.5) * 7.5).toFixed(2) + 'deg) rotateX(' + ((0.5 - ny) * 6.5).toFixed(2) + 'deg)';
            tk.setAttribute('data-holo', '1');
          } else if(tk.hasAttribute('data-holo')){
            tk.removeAttribute('data-holo');
            tk.style.transform = '';
          }
        }
      });
    };

    /* 流螢專屬：點選選項卡時從指尖／游標處擴散青金光學波紋 */
    const onChoiceDown = e => {
      if(!isFF) return;
      const ch = e.target.closest && e.target.closest('.choice');
      if(!ch) return;
      const r = ch.getBoundingClientRect();
      const sp = document.createElement('span');
      sp.className = 'ff-ripple';
      const sz = Math.max(r.width, r.height) * 1.15;
      sp.style.width = sp.style.height = sz + 'px';
      sp.style.left = (e.clientX - r.left - sz / 2) + 'px';
      sp.style.top = (e.clientY - r.top - sz / 2) + 'px';
      ch.appendChild(sp);
      sp.addEventListener('animationend', () => sp.remove(), {once:true});
      setTimeout(() => sp.remove(), 650);
    };

    /* 捲動連動：深景光團視差（讓深色毛玻璃折射流動光影）＋ 頂部進度條與浮動進度膠囊 */
    let hasFormProgress = false;
    const onScroll = () => {
      const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
      const p = Math.max(0, Math.min(1, scrollY / max));
      if(scrollBar && !hasFormProgress){
        scrollBar.style.transform = 'scaleX(' + p.toFixed(4) + ')';
      }
      if(ambOrbs && innerWidth > 720){
        ambOrbs[0].style.transform = 'translate3d(' + (Math.sin(p * 3.1) * 34).toFixed(1) + 'px,' + (-p * 110).toFixed(1) + 'px,0)';
        ambOrbs[1].style.transform = 'translate3d(' + (-Math.sin(p * 2.6) * 42).toFixed(1) + 'px,' + (p * 95).toFixed(1) + 'px,0)';
        ambOrbs[2].style.transform = 'translate3d(' + (Math.cos(p * 2.2) * 28).toFixed(1) + 'px,' + (-p * 70).toFixed(1) + 'px,0)';
      }
      if(teleDock && hasFormProgress){
        const formEl = document.getElementById('form');
        const show = !!formEl && !formEl.hidden && scrollY > 220;
        teleDock.hidden = !show;
      }
    };
    if(isFF){
      document.addEventListener('pointermove', onDocMove, {passive:true});
      document.addEventListener('pointerdown', onChoiceDown, {passive:true});
      window.addEventListener('scroll', onScroll, {passive:true});
      onScroll();
    }

    /* 資料驅動：即時計算必填完成度與章節點亮狀態（完全跟著 form.json DOM 走） */
    function isFldFilled(fld){
      const choices = fld.querySelector('.choices');
      if(choices) return !!choices.querySelector('input:checked');
      const conf = fld.querySelector('.confirm input[type="checkbox"]');
      if(conf) return conf.checked;
      const sel = fld.querySelector('select');
      if(sel){
        if(!sel.value) return false;
        const other = fld.querySelector('input[id$="-other"]');
        if(other && !other.hidden) return other.value.trim().length > 0;
        return true;
      }
      const inp = fld.querySelector('input, textarea');
      return inp ? inp.value.trim().length > 0 : false;
    }

    let formObs = null, formBound = null;
    function syncFormProgress(){
      if(!isFF) return;
      const form = document.getElementById('form');
      if(!form) return;
      const secs = [...form.querySelectorAll(':scope > section')];
      let total = 0, done = 0;
      secs.forEach(sec => {
        const reqFlds = [...sec.querySelectorAll('.fld')].filter(f => f.querySelector('.req'));
        let sTot = 0, sDone = 0;
        reqFlds.forEach(fld => {
          sTot++; total++;
          const ok = isFldFilled(fld);
          fld.classList.toggle('is-filled', ok);
          if(ok){ sDone++; done++; }
        });
        const complete = sTot > 0 && sDone === sTot;
        const wasDone = sec.getAttribute('data-sec-done') === '1';
        sec.setAttribute('data-sec-done', complete ? '1' : '0');
        if(complete && !wasDone){
          const idx = sec.querySelector('.sec-h .idx');
          if(idx){ idx.classList.remove('ignite'); void idx.offsetWidth; idx.classList.add('ignite'); }
        }
      });
      hasFormProgress = total > 0;
      if(hasFormProgress && scrollBar){
        scrollBar.style.transform = 'scaleX(' + (done / total).toFixed(4) + ')';
        scrollRail.classList.toggle('is-ready', done === total);
      }
      if(teleDock && hasFormProgress){
        teleDock.classList.toggle('is-ready', done === total);
        teleDock.querySelector('.ff-tele-lbl').textContent = done === total ? '表單已就緒' : '必填進度';
        teleDock.querySelector('.ff-tele-num').textContent = done + ' / ' + total;
        const show = !form.hidden && scrollY > 220;
        teleDock.hidden = !show;
      }
    }

    const onFormChange = () => requestAnimationFrame(syncFormProgress);
    function bindFormProgress(){
      if(!isFF) return;
      const form = document.getElementById('form');
      if(!form || form === formBound) return;
      formBound = form;
      form.addEventListener('input', onFormChange, {passive:true});
      form.addEventListener('change', onFormChange, {passive:true});
      form.addEventListener('reset', () => setTimeout(syncFormProgress, 30));
      formObs = new MutationObserver(() => requestAnimationFrame(syncFormProgress));
      formObs.observe(form, {attributes:true, attributeFilter:['hidden'], childList:true, subtree:false});
      syncFormProgress();
    }

    // 環境微光粒子設定（流螢採三層景深散景螢光，其餘風格維持原配置）
    const PAL = {
      firefly:  ['#66E6C4', '#9BF5DC', '#DFB371', '#E66D42', '#FFF1C2'],
      sage:     ['#F2B44A', '#EB5C44', '#D4DCE6', '#FFD98A', '#C93B27'],
      sixpaths: ['#F3C754', '#7CE0D3', '#E8EEF5', '#D9A32A', '#FFF6D6']
    };
    const cols = PAL[style] || PAL.firefly;
    let g = null, W = 0, H = 0, ps = [];

    function resize(){
      const r = hero.getBoundingClientRect();
      W = Math.max(1, r.width); H = Math.max(1, r.height);
      if(cv){
        const dpr = Math.min(2, devicePixelRatio || 1);
        cv.width = W * dpr; cv.height = H * dpr;
        g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      if(glShader) glShader.resize(W, H);
    }
    if(cv || glShader){
      resize();
      const count = isFF ? 38 : 26;
      ps = Array.from({length: count}, (_, idx) => {
        const z = isFF ? (idx < 6 ? 1.15 : idx < 22 ? 0.72 : 0.36) : 0.65;
        return {
          x: W * (0.36 + Math.random() * 0.64),
          y: Math.random() * H,
          z: z,
          vx: (Math.random() - 0.5) * (0.24 * z),
          vy: -(0.14 + Math.random() * 0.36) * z,
          r: isFF ? (z > 1 ? 3.2 + Math.random() * 3.0 : z > 0.5 ? 1.3 + Math.random() * 1.8 : 0.8 + Math.random() * 1.0) : (1.1 + Math.random() * 2.1),
          c: cols[Math.random() * cols.length | 0],
          ph: Math.random() * Math.PI * 2,
          sp: 0.65 + Math.random() * 1.35
        };
      });
    }
    window.addEventListener('resize', resize, {passive:true});

    let heroIO = null;
    if('IntersectionObserver' in window){
      heroIO = new IntersectionObserver(es => { visible = es[0].isIntersecting; }, {threshold: 0.02});
      heroIO.observe(hero);
    }

    function tick(now){
      if(!alive) return;
      raf = requestAnimationFrame(tick);
      if(!visible || document.hidden) return;

      const t = now * 0.001;
      const goalX = hover ? tx : Math.sin(t * 0.52) * 0.24;
      const goalY = hover ? ty : Math.cos(t * 0.40) * 0.18;
      rx += (goalX - rx) * 0.07;
      ry += (goalY - ry) * 0.07;
      smx += ((hover ? mxNorm : 0.50 + Math.sin(t * 0.45) * 0.05) - smx) * 0.06;
      smy += ((hover ? myNorm : 0.50 + Math.cos(t * 0.38) * 0.04) - smy) * 0.06;

      if(card3d){
        card3d.style.transform =
          'perspective(960px) rotateY(' + (rx * 12).toFixed(2) + 'deg) rotateX(' + (-ry * 9).toFixed(2) + 'deg) translate3d(' + (rx * 8).toFixed(1) + 'px,' + (ry * 5).toFixed(1) + 'px,0)';
      }
      if(glShader) glShader.render(t, smx, smy);

      if(g && ps.length){
        g.clearRect(0, 0, W, H);
        for(let i = 0; i < ps.length; i++){
          const p = ps[i];
          p.x += p.vx + Math.sin(t * p.sp + p.ph) * 0.24;
          p.y += p.vy;
          if(p.y < -18){ p.y = H + 14; p.x = W * (0.36 + Math.random() * 0.64); }
          if(p.x < W * 0.22 || p.x > W + 18){ p.x = W * (0.42 + Math.random() * 0.56); }
          const px = p.x + (isFF ? rx * p.z * 16 : 0);
          const py = p.y + (isFF ? ry * p.z * 10 : 0);
          const tw = 0.28 + 0.72 * (0.5 + 0.5 * Math.sin(t * (1.7 * p.sp) + p.ph));
          g.save();
          if(isFF && p.z > 1){
            /* 前景柔焦大散景光斑 */
            const gr = g.createRadialGradient(px, py, 0, px, py, p.r * 4.2);
            gr.addColorStop(0, p.c);
            gr.addColorStop(1, 'rgba(0,0,0,0)');
            g.globalAlpha = tw * 0.24;
            g.fillStyle = gr;
            g.beginPath(); g.arc(px, py, p.r * 4.2, 0, Math.PI * 2); g.fill();
          } else {
            g.globalAlpha = tw * 0.26;
            g.fillStyle = p.c;
            g.beginPath(); g.arc(px, py, p.r * 3.1, 0, Math.PI * 2); g.fill();
            g.globalAlpha = tw * 0.90;
            g.beginPath(); g.arc(px, py, p.r, 0, Math.PI * 2); g.fill();
          }
          g.restore();
        }
      }
    }
    raf = requestAnimationFrame(tick);

    /* 提供外部在表單渲染／載入草稿／LIFF 帶入後同步呼叫 */
    FX._syncForm = () => { bindFormProgress(); syncFormProgress(); };
    if(isFF) setTimeout(FX._syncForm, 60);

    heroCleanup = () => {
      alive = false; cancelAnimationFrame(raf);
      if(cardRaf) cancelAnimationFrame(cardRaf);
      hero.removeEventListener('pointermove', onMove);
      hero.removeEventListener('pointerleave', onLeave);
      document.removeEventListener('touchend', askTilt);
      window.removeEventListener('deviceorientation', onTilt);
      window.removeEventListener('resize', resize);
      if(isFF){
        document.removeEventListener('pointermove', onDocMove);
        document.removeEventListener('pointerdown', onChoiceDown);
        window.removeEventListener('scroll', onScroll);
      }
      if(formBound){
        formBound.removeEventListener('input', onFormChange);
        formBound.removeEventListener('change', onFormChange);
      }
      if(formObs) formObs.disconnect();
      if(heroIO) heroIO.disconnect();
      if(glShader) glShader.destroy();
      if(shaderCv) shaderCv.remove();
      if(ambField) ambField.remove();
      if(scrollRail) scrollRail.remove();
      if(teleDock) teleDock.remove();
      FX._syncForm = null;
    };
  }

  function initFormCraft(){ FX._syncForm && FX._syncForm(); }

  window.FX = {enhanceAll, reveal, burst, burstAt, scramble, shake, updateThemeBtns, toggleTheme, applyStyle, initHeroStage, initFormCraft};
})();
