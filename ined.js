/* 画面の上で、そのまま文字を打つ(フォトアトリエ・ムービーアトリエ共通)
   INED.open({ x, y, align, px, font, weight, color, bg, stroke, shadow, rot, multi, value, placeholder, minW, maxW, onInput, onDone })
   x, y: 画面上の位置(align が left なら左はし、center ならまん中、right なら右はし。y は文字のまん中) */
(() => {
  let cur = null;
  const css = document.createElement('style');
  css.textContent = `#ined{position:fixed;z-index:9000;margin:0;padding:2px 4px;border:2px dashed #3d6df2;border-radius:6px;outline:none;resize:none;overflow:hidden;white-space:pre;line-height:1.3;background:transparent;caret-color:#3d6df2;min-height:0!important;min-width:0;max-width:none;font-feature-settings:normal;box-sizing:content-box;transform-origin:center center;-webkit-user-select:text;user-select:text}
#ined::placeholder{color:rgba(160,160,170,.85)}
#inedBar{position:fixed;z-index:9001;right:10px;display:flex;gap:6px}
#inedBar button{font:700 15px/1 system-ui,sans-serif;padding:10px 16px;border-radius:999px;border:0;background:#3d6df2;color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.3)}
#inedBar button.sub{background:#fff;color:#333}`;
  document.head.appendChild(css);
  const meas = document.createElement('canvas').getContext('2d');
  const size = (ta, o) => {
    const lines = (ta.value || o.placeholder || ' ').split('\n'); meas.font = `${o.weight || 400} ${o.px}px ${o.font}`;
    let w = Math.max(...lines.map(l => meas.measureText(l || ' ').width)) + o.px * 0.4; w = Math.max(o.minW || o.px * 2, Math.min(o.maxW || 1e9, w));
    const h = o.px * 1.3 * Math.max(1, lines.length);
    ta.style.width = w + 'px'; ta.style.height = h + 'px';
    const left = o.align === 'left' ? o.x - 6 : o.align === 'right' ? o.x - w - 6 : o.x - w / 2 - 6;
    ta.style.left = left + 'px'; ta.style.top = (o.y - h / 2 - 4 + (o.shift || 0)) + 'px';
  };
  const keepVisible = () => {   // キーボードにかくれたら、上へずらす
    if (!cur) return; const vv = window.visualViewport, ta = cur.ta, o = cur.o; if (!vv) return;
    const bottom = vv.offsetTop + vv.height - 70, r = ta.getBoundingClientRect();
    if (r.bottom > bottom) { o.shift = (o.shift || 0) - (r.bottom - bottom); size(ta, o); }
    else if (o.shift && r.bottom - o.shift < bottom) { o.shift = Math.min(0, o.shift + (bottom - r.bottom)); size(ta, o); }
    cur.bar.style.top = (vv.offsetTop + 10) + 'px';
  };
  const close = cancel => {
    if (!cur) return; const { ta, bar, o } = cur; cur = null;
    const v = ta.value; ta.remove(); bar.remove();
    if (window.visualViewport) { visualViewport.removeEventListener('resize', keepVisible); visualViewport.removeEventListener('scroll', keepVisible); }
    if (o.onDone) o.onDone(cancel ? o.value0 : v, !!cancel);
  };
  window.INED = {
    get on() { return !!cur; },
    close,
    open: o => {
      if (cur) close();
      const ta = document.createElement('textarea'); ta.id = 'ined'; ta.value = o.value || ''; ta.placeholder = o.placeholder || ''; ta.setAttribute('autocapitalize', 'off'); ta.setAttribute('autocomplete', 'off'); ta.spellcheck = false;
      o.value0 = o.value || '';
      Object.assign(ta.style, { font: `${o.weight || 400} ${o.px}px ${o.font}`, color: o.color || '#fff', textAlign: o.align === 'right' ? 'right' : o.align === 'left' ? 'left' : 'center', background: o.bg || 'transparent', transform: o.rot ? `rotate(${o.rot}rad)` : '' }); ta.style.lineHeight = '1.3';
      if (o.stroke) ta.style.textShadow = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 2], [2, 0], [0, -2], [-2, 0]].map(([a, b]) => `${a * Math.max(1, o.px * 0.05)}px ${b * Math.max(1, o.px * 0.05)}px 0 ${o.stroke}`).join(',');
      else if (o.shadow) ta.style.textShadow = `0 ${o.px * 0.06}px ${o.px * 0.2}px rgba(0,0,0,.45)`;
      const bar = document.createElement('div'); bar.id = 'inedBar'; bar.innerHTML = '<button class="sub" data-x="c">やめる</button><button data-x="ok">完了</button>';
      bar.addEventListener('pointerdown', e => e.preventDefault());
      bar.addEventListener('click', e => { const b = e.target.closest('[data-x]'); if (b) close(b.dataset.x === 'c'); });
      document.body.append(ta, bar); cur = { ta, bar, o }; size(ta, o); bar.style.top = ((window.visualViewport ? visualViewport.offsetTop : 0) + 10) + 'px';
      ta.addEventListener('input', () => { if (!o.multi && ta.value.includes('\n')) { ta.value = ta.value.replace(/\n/g, ''); size(ta, o); return close(); } size(ta, o); keepVisible(); if (o.onInput) o.onInput(ta.value); });
      ta.addEventListener('keydown', e => { if (e.key === 'Escape') close(true); if (e.key === 'Enter' && !o.multi && !e.isComposing) { e.preventDefault(); close(); } });
      const t0 = performance.now();
      ta.addEventListener('blur', () => setTimeout(() => { if (!cur || cur.ta !== ta || document.activeElement === ta) return; if (performance.now() - t0 < 600) { ta.focus({ preventScroll: true }); return; } close(); }, 150));
      // 開いたタップのあとに来るマウスのまね(iPhone)で、文字を打つ所が閉じないように
      const eat = e => { if (e.target !== ta && !bar.contains(e.target)) e.preventDefault(); };
      document.addEventListener('touchend', eat, { capture: true, passive: false }); setTimeout(() => document.removeEventListener('touchend', eat, true), 400);
      ta.addEventListener('pointerdown', e => e.stopPropagation());
      if (window.visualViewport) { visualViewport.addEventListener('resize', keepVisible); visualViewport.addEventListener('scroll', keepVisible); }
      ta.focus({ preventScroll: true }); if (o.selectAll) ta.select(); else ta.setSelectionRange(ta.value.length, ta.value.length);
      setTimeout(keepVisible, 350);
      return ta;
    },
  };
})();
