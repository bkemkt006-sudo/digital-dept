/* 共用：自製下拉選單＋動畫效果（前台、後台都載入） */
(function(){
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
      v.innerHTML = o ? esc(o.textContent) + (o.dataset.tag ? '<em class="cs-tag">' + esc(o.dataset.tag) + '</em>' : '') : '';
      btn.classList.toggle('placeholder', !o || o.value === '');
      btn.disabled = sel.disabled;
      wrap.classList.toggle('bad', sel.classList.contains('bad'));
      wrap.classList.toggle('disabled', sel.disabled);
    }
    function build(filter){
      const q = (filter || '').trim().toLowerCase();
      items = opts().filter(o => !q || (o.textContent + ' ' + (o.dataset.tag || '')).toLowerCase().includes(q));
      list.innerHTML = items.length ? items.map((o,i) => '<li role="option" id="' + id + '-o' + i + '" data-i="' + i + '" aria-selected="' + (o.selected) + '" class="' + (o.value === '' ? 'ph ' : '') + (o.selected ? 'sel' : '') + '" style="--d:' + Math.min(i, 12) * 22 + 'ms"><span>' + esc(o.textContent) + (o.dataset.tag ? '<em class="cs-tag">' + esc(o.dataset.tag) + '</em>' : '') + '</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></li>').join('')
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
      (many ? search : list).focus({preventScroll:true});
    }
    function close(focusBtn){
      if(pop.hidden) return;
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
    btn.addEventListener('click', () => pop.hidden ? open() : close(true));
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
  document.addEventListener('pointerdown', e => { if(openOne && !e.target.closest('.cs.open')) openOne.close(false); });
  window.addEventListener('resize', () => openOne && openOne.close(false));
  function enhanceAll(root){ (root || document).querySelectorAll('select').forEach(enhance); }
  new MutationObserver(ms => { for(const m of ms) for(const n of m.addedNodes) if(n.nodeType === 1){ if(n.tagName === 'SELECT') enhance(n); else if(n.querySelector) enhanceAll(n); } })
    .observe(document.documentElement, {childList:true, subtree:true});
  document.addEventListener('DOMContentLoaded', () => enhanceAll());

  /* ================= 動畫 ================= */
  // 按鈕、選項的點擊漣漪
  document.addEventListener('pointerdown', e => {
    const t = e.target.closest('button,.btn,.choice,.confirm,.cs-btn');
    if(!t || t.disabled) return;
    const r = t.getBoundingClientRect(), s = Math.max(r.width, r.height) * 2.2;
    const w = document.createElement('span'); w.className = 'ripple';
    w.style.cssText = 'width:' + s + 'px;height:' + s + 'px;left:' + (e.clientX - r.left - s/2) + 'px;top:' + (e.clientY - r.top - s/2) + 'px';
    t.appendChild(w); setTimeout(() => w.remove(), 650);
  });
  // 卡片跟著滑鼠的光
  document.addEventListener('pointermove', e => {
    if(e.pointerType !== 'mouse') return;
    const c = e.target.closest('.card,.sect,.steps li');
    if(!c) return;
    const r = c.getBoundingClientRect();
    c.style.setProperty('--mx', (e.clientX - r.left) + 'px'); c.style.setProperty('--my', (e.clientY - r.top) + 'px');
  }, {passive:true});
  // 捲動進場
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(en => { if(en.isIntersecting){ en.target.classList.add('in'); io.unobserve(en.target); } }), {rootMargin:'0px 0px -8% 0px'}) : null;
  function reveal(root){
    (root || document).querySelectorAll('[data-reveal]:not(.in)').forEach((el, i) => {
      el.style.setProperty('--rd', (i % 8) * 60 + 'ms');
      if(io){ el.classList.add('rv'); io.observe(el); } else el.classList.add('in');
    });
  }
  // 粒子爆發
  function burst(x, y, n){
    const cv = document.createElement('canvas'), dpr = Math.min(2, devicePixelRatio || 1);
    cv.className = 'fx-canvas'; cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; document.body.appendChild(cv);
    const g = cv.getContext('2d'); g.scale(dpr, dpr);
    const cols = ['#5B8CFF','#2DD4EF','#A78BFA','#FFFFFF','#34D399'];
    const ps = Array.from({length: n || 70}, () => { const a = Math.random() * Math.PI * 2, v = 3 + Math.random() * 7;
      return {x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 3, s: 2 + Math.random() * 4, c: cols[Math.random() * cols.length | 0], r: Math.random() * 6, vr: (Math.random() - .5) * .4, sq: Math.random() > .5}; });
    const t0 = performance.now();
    (function f(t){
      const k = (t - t0) / 1100; g.clearRect(0, 0, innerWidth, innerHeight);
      if(k >= 1){ cv.remove(); return; }
      ps.forEach(p => { p.x += p.vx; p.y += p.vy; p.vy += .22; p.vx *= .985; p.r += p.vr;
        g.globalAlpha = 1 - k; g.fillStyle = p.c; g.save(); g.translate(p.x, p.y); g.rotate(p.r);
        if(p.sq) g.fillRect(-p.s/2, -p.s/2, p.s, p.s * .5); else { g.beginPath(); g.arc(0, 0, p.s/2, 0, 7); g.fill(); } g.restore(); });
      requestAnimationFrame(f);
    })(t0);
  }
  function burstAt(el, n){ const r = el.getBoundingClientRect(); burst(r.left + r.width/2, r.top + r.height/2, n); }
  // 文字解碼效果（單號）
  function scramble(el, text, ms){
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#@%&';
    const t0 = performance.now(); ms = ms || 700;
    (function f(t){
      const k = Math.min(1, (t - t0) / ms), n = Math.floor(k * text.length);
      el.textContent = text.slice(0, n) + Array.from(text.slice(n), ch => ch === '-' ? '-' : chars[Math.random() * chars.length | 0]).join('');
      if(k < 1) requestAnimationFrame(f);
    })(t0);
  }
  // 錯誤欄位抖動
  function shake(els){ els.forEach(el => { const t = el.closest('.cs') || el; t.classList.remove('shake'); void t.offsetWidth; t.classList.add('shake'); }); }

  window.FX = {enhanceAll, reveal, burst, burstAt, scramble, shake};
})();
