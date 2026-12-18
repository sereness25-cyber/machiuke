/* ゲーム風の画面(フォトアトリエ・ムービーアトリエ共通)
   GS.draw(ctx, W, H, 種類, 時間(秒), { name, txt, photo, still })
   still: true なら止まった絵(点滅はつけっぱなし、文字は全部出す) */
(() => {
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  const rnd = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const DC = new Map(); let ready = null, onReady = null;
  const load = () => ready || (ready = !document.fonts ? Promise.resolve() : Promise.race([
    Promise.all([document.fonts.load('32px "DotGothic16"', 'あアA！▶'), document.fonts.load('16px "Press Start 2P"', 'A!')]),
    new Promise(r => setTimeout(r, 5000)),
  ]).catch(() => { }).then(() => { DC.clear(); if (onReady) onReady(); }));
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

  /* 文字を、にじまないドットにする(しきい値で白黒に) */
  const glyph = (str, font, fs, col, outline) => {
    const key = [str, font, fs, col, outline].join('|'); let c = DC.get(key); if (c) return c;
    const m = mk(4, 4).getContext('2d'); m.font = `${fs}px ${font}`; const pad = outline ? Math.max(2, fs / 8) * 2 : fs / 4, w = Math.ceil(m.measureText(str).width) + pad * 2;
    c = mk(w, fs * 1.5 + pad * 2); const x = c.getContext('2d'); x.font = m.font; x.textBaseline = 'middle'; x.fillStyle = '#fff'; x.fillText(str, pad, c.height / 2);
    const d = x.getImageData(0, 0, c.width, c.height), a = d.data, W = c.width, H = c.height, on = new Uint8Array(W * H);
    for (let i = 0; i < on.length; i++) on[i] = a[i * 4 + 3] > 127 ? 1 : 0;
    const fg = rgb(col), ol = [23, 22, 27], o = outline ? Math.max(1, Math.round(fs / 8)) : 0;
    for (let i = 0; i < on.length; i++) {
      let r = 0, al = 0;
      if (on[i]) { r = 1; al = 255; }
      else if (o) { const y = (i / W) | 0, xx = i % W; for (let dy = -o; dy <= o + 1 && !al; dy++) for (let dx = -o; dx <= o + 1; dx++) { const yy = y - dy, x2 = xx - dx; if (yy >= 0 && yy < H && x2 >= 0 && x2 < W && on[yy * W + x2]) { al = 255; break; } } }
      const cc = r ? fg : ol; a[i * 4] = cc[0]; a[i * 4 + 1] = cc[1]; a[i * 4 + 2] = cc[2]; a[i * 4 + 3] = al;
    }
    x.putImageData(d, 0, 0); if (DC.size > 300) DC.clear(); DC.set(key, c); return c;
  };
  const put = (ctx, g, x, y, k, align, maxW) => {
    if (g.width * k > maxW) k = maxW / g.width;
    const w = g.width * k, h = g.height * k, dx = align === 'left' ? x : align === 'right' ? x - w : x - w / 2;
    ctx.save(); ctx.imageSmoothingEnabled = k < 1; ctx.drawImage(g, Math.round(dx), Math.round(y - h / 2), Math.round(w), Math.round(h)); ctx.restore(); return w;
  };
  // 日本語も書けるドット文字(y は文字の まん中)
  const dot = (ctx, str, x, y, px, col = '#ffffff', align = 'left', maxW = 1e9, outline = false) => { const g = glyph(str, '"DotGothic16", monospace', 32, col, outline); return put(ctx, g, x, y, px / 32 * 1.0, align, maxW); };
  // 英語の大きなゲーム文字(ふちどり)
  const big = (ctx, str, x, y, px, col = '#ffffff', maxW = 1e9, align = 'center') => { const g = glyph(str, '"Press Start 2P", monospace', 16, col, true); return put(ctx, g, x, y, px / 16, align, maxW); };

  const win = (ctx, x, y, w, h, b) => {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    ctx.fillStyle = 'rgba(0,0,0,.93)'; ctx.fillRect(x + b, y, w - 2 * b, h); ctx.fillRect(x, y + b, w, h - 2 * b);
    ctx.fillStyle = '#fff'; ctx.fillRect(x + 2 * b, y + b, w - 4 * b, b); ctx.fillRect(x + 2 * b, y + h - 2 * b, w - 4 * b, b); ctx.fillRect(x + b, y + 2 * b, b, h - 4 * b); ctx.fillRect(x + w - 2 * b, y + 2 * b, b, h - 4 * b);
  };
  const SPR = {
    heart: ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'],
    star: ['...X...', '...X...', '.XXXXX.', 'XXXXXXX', '.XXXXX.', '.XX.XX.', 'X.....X'],
    chest: ['.OOOOOO.', 'OYYYYYYO', 'OOOOOOOO', 'OYYWWYYO', 'OYYWWYYO', 'OYYYYYYO', 'OOOOOOOO'],
    open: ['.OOOOOO.', 'O......O', 'OOOOOOOO', 'OYYWWYYO', 'OYYWWYYO', 'OYYYYYYO', 'OOOOOOOO'],
  };
  const sprite = (ctx, rows, x, y, b, col) => { const pal = { X: col, O: '#7a4a00', Y: '#ffd23a', W: '#fff8c0', K: '#111' }; rows.forEach((r, j) => [...r].forEach((ch, i) => { if (ch === '.') return; ctx.fillStyle = pal[ch] || col; ctx.fillRect(Math.round(x + (i - r.length / 2) * b), Math.round(y + (j - rows.length / 2) * b), Math.ceil(b), Math.ceil(b)); })); };
  const cover = (ctx, img, x, y, w, h, fx = 0.5, fy = 0.4, zoom = 1) => {
    if (!img) { ctx.fillStyle = '#334'; ctx.fillRect(x, y, w, h); return; }
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, k = Math.max(w / iw, h / ih) * zoom, sw = w / k, sh = h / k;
    ctx.drawImage(img, clamp(iw * fx - sw / 2, 0, iw - sw), clamp(ih * fy - sh / 2, 0, ih - sh), sw, sh, x, y, w, h);
  };
  const flash = (ctx, W, H, a = 1) => { ctx.save(); ctx.globalAlpha *= a; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); ctx.restore(); };

  /* 下のメッセージの窓。lines は 文字 か [出ている文字, 全部の文字] */
  const msg = (ctx, W, H, lines, t, still, tri = true) => {
    const u = Math.min(W, H), b = Math.max(2, Math.round(u / 160)), px = u * 0.062, x = W * 0.04, w = W * 0.92, h = px * 4.1, y = H - h - u * 0.05;
    win(ctx, x, y, w, h, b);
    const m = mk(4, 4).getContext('2d'); m.font = '32px "DotGothic16", monospace';
    const full = lines.map(l => Array.isArray(l) ? l[1] : l), wf = Math.max(1, ...full.map(l => m.measureText(l).width + 16)), fit = Math.min(px, (w - px * 2.2) / wf * 32);
    lines.forEach((l, i) => dot(ctx, still && Array.isArray(l) ? l[1] : Array.isArray(l) ? l[0] : l, x + px * 1.1, y + px * 1.25 + i * px * 1.35, fit, '#ffffff', 'left', w - px * 2.2));
    if (tri && (still || Math.floor(t * 2.5) % 2 === 0)) dot(ctx, '▼', x + w - px * 1.2, y + h - px * 0.75, px * 0.7, '#ffffff', 'center');
    return y;
  };
  const typed = (str, t, cps = 14, still) => still ? str : str.slice(0, Math.max(0, Math.floor(t * cps)));
  const seq = (list, t) => { let t0 = 0; for (let i = 0; i < list.length; i++) { if (t < t0 + list[i] || i === list.length - 1) return { i, l: t - t0 }; t0 += list[i]; } };
  const status = (ctx, W, H, nm, lv, hp) => {
    const u = Math.min(W, H), b = Math.max(2, Math.round(u / 160)), px = u * 0.062, x = W * 0.04, y = u * 0.05, w = Math.max(px * 6.5, W * 0.3);
    win(ctx, x, y, w, px * 6.4, b); dot(ctx, nm, x + w / 2, y + px * 1.2, px, '#ffffff', 'center', w - px * 1.2); ctx.fillStyle = '#fff'; ctx.fillRect(x + 2 * b, y + px * 2.1, w - 4 * b, b);
    [['H', hp], ['M', 12], ['Lv', lv]].forEach(([a, v], i) => { dot(ctx, a, x + px * 0.8, y + px * (3.0 + i * 1.15), px * 0.9); dot(ctx, String(v), x + w - px * 0.8, y + px * (3.0 + i * 1.15), px * 0.9, '#ffffff', 'right'); });
  };

  /* 格闘ゲーム風の体力ゲージ */
  const fgHud = (ctx, W, H, o, p1, p2, t, f1, f2, timer) => {
    const u = Math.min(W, H), b = Math.max(2, Math.round(u / 180)), bw = W * 0.36, bh = Math.round(u * 0.045), y = Math.round(H * 0.045), cx = W / 2, gap = W * 0.09;
    const bar = (x0, dir, hp, fl) => {
      const x = Math.round(x0), w0 = Math.round(bw); ctx.fillStyle = '#000'; ctx.fillRect(x - b * 2, y - b * 2, w0 + b * 4, bh + b * 4); ctx.fillStyle = '#fff'; ctx.fillRect(x - b, y - b, w0 + b * 2, bh + b * 2);
      ctx.fillStyle = '#c8102e'; ctx.fillRect(x, y, w0, bh);
      const w = Math.round(w0 * clamp(hp, 0, 1)), xs = dir > 0 ? x : x + w0 - w; ctx.fillStyle = fl ? '#ffffff' : '#ffd23a'; ctx.fillRect(xs, y, w, bh); ctx.fillStyle = 'rgba(255,255,255,.4)'; ctx.fillRect(xs, y, w, Math.max(1, Math.round(bh / 4)));
    };
    bar(cx - gap - bw, -1, p1, f1); bar(cx + gap, 1, p2, f2);
    const px = u * 0.045;
    dot(ctx, o.name || 'YOU', cx - gap - bw, y + bh + b * 3 + px * 0.7, px, '#ffffff', 'left', bw, true); dot(ctx, o.txt2 || 'RIVAL', cx + gap + bw, y + bh + b * 3 + px * 0.7, px, '#ffffff', 'right', bw, true);
    big(ctx, String(timer).padStart(2, '0'), cx, y + bh / 2, u * 0.06, '#ffffff', gap * 1.7);
  };
  const TINTS = ['', '#ff3b3b', '#3b7bff', '#3bd16a', '#ffd23a', '#b04bff', '#ff8a3b', '#38e0e0'];
  const tile = (ctx, img, x, y, w, h, ti, zoom) => {
    const c = mk(w, h), cx2 = c.getContext('2d'); cover(cx2, img, 0, 0, c.width, c.height, 0.5, 0.35, zoom);
    if (TINTS[ti]) { cx2.globalCompositeOperation = 'color'; cx2.globalAlpha = 0.75; cx2.fillStyle = TINTS[ti]; cx2.fillRect(0, 0, c.width, c.height); }
    ctx.drawImage(c, Math.round(x), Math.round(y));
  };

  const D = {
    /* ---- RPG ---- */
    rpgbattle: (c, W, H, t, o) => {
      const nm = o.name || 'ゆうしゃ', u = Math.min(W, H), b = Math.max(2, Math.round(u / 160)), px = u * 0.062, s = o.still ? { i: 1, l: 9 } : seq([1.8, 99], t);
      status(c, W, H, nm, 5, s.i && t > 3.2 && !o.still ? 26 : 34);
      const a = 'まものの むれが あらわれた！', q = `${nm}は どうする？`, y = msg(c, W, H, [[typed(s.i ? q : a, s.l, 14, o.still), a]], t, o.still, s.i === 0);
      if (s.i) {
        const cw = Math.max(px * 11, W * 0.62), ch = px * 3.7, cx = W * 0.04, cy = y - ch - u * 0.02, cur = o.still ? 0 : Math.floor(s.l / 0.9) % 4; win(c, cx, cy, cw, ch, b);
        ['たたかう', 'まほう', 'どうぐ', 'にげる'].forEach((m, i) => { const xx = cx + px * 1.6 + (i >> 1) * cw * 0.48, yy = cy + px * 1.2 + (i & 1) * px * 1.35; dot(c, m, xx, yy, px, '#ffffff', 'left', cw * 0.46); if (i === cur && (o.still || Math.floor(t * 3) % 3)) dot(c, '▶', xx - px * 1.05, yy, px); });
      }
    },
    rpgattack: (c, W, H, t, o) => {
      const nm = o.name || 'ゆうしゃ', u = Math.min(W, H), b = Math.max(2, Math.round(u / 160)), s = o.still ? { i: 2, l: 9 } : seq([1.2, 0.5, 99], t);
      if (s.i === 1) { if (s.l < 0.15 && Math.floor(s.l * 30) % 2 === 0) flash(c, W, H); const L = u * 0.5, e = Math.min(1, s.l / 0.15); c.strokeStyle = '#fff'; c.lineWidth = b * 2; c.beginPath(); c.moveTo(W / 2 + L / 2, H * 0.3); c.lineTo(W / 2 + L / 2 - L * e, H * 0.3 + L * e); c.stroke(); }
      status(c, W, H, nm, 5, 34);
      const a = `${nm}の こうげき！`, d = 'まものに 32の ダメージ！';
      msg(c, W, H, s.i === 2 ? [a, [typed(d, s.l, 14, o.still), d]] : [[typed(a, s.i ? 9 : s.l), d]], t, o.still, s.i === 2);
    },
    rpglvup: (c, W, H, t, o) => {
      const nm = o.name || 'ゆうしゃ', s = o.still ? { i: 2, l: 9 } : seq([1.4, 1.0, 99], t);
      if (s.i === 2) { const sb = Math.max(3, Math.round(W / 110)); for (let i = 0; i < 10; i++) if (o.still || Math.sin(t * 5 + i * 2) > 0) sprite(c, SPR.star, rnd(i) * W, rnd(i + 30) * H * 0.6, sb, i % 2 ? '#ffe14a' : '#ffffff'); }
      status(c, W, H, nm, s.i === 2 ? 6 : 5, 34);
      const L = [['まものを やっつけた！'], ['まものを やっつけた！', 'けいけんちを 120 かくとく！'], [`${nm}は レベルが あがった！`, 'ちからが 2 あがった！']][s.i];
      msg(c, W, H, L.map((l, i) => i === L.length - 1 ? [typed(l, s.l, 14, o.still), l] : l), t, o.still, o.still || s.l > 1.5);
    },
    rpgstatus: (c, W, H, t, o) => {
      const u = Math.min(W, H), b = Math.max(2, Math.round(u / 160)), px = u * 0.062, w = Math.max(px * 10, W * 0.62), x = (W - w) / 2, y = H * 0.12;
      const rows = [['なまえ', o.name || 'ゆうしゃ'], ['レベル', '5'], ['HP', '34/34'], ['MP', '12/12'], ['ちから', '18'], ['すばやさ', '11'], ['ゴールド', '250']], h = px * (1.6 + rows.length * 1.35);
      const n = o.still ? rows.length : Math.min(rows.length, Math.floor(t / 0.12) + 1); win(c, x, y, w, h, b);
      rows.slice(0, n).forEach(([a, v], i) => { dot(c, a, x + px * 1.1, y + px * 1.3 + i * px * 1.35, px); dot(c, v, x + w - px * 1.1, y + px * 1.3 + i * px * 1.35, px, '#ffffff', 'right', w * 0.5); });
    },
    rpgtalk: (c, W, H, t, o) => {
      const all = String(o.txt || 'ここは はじまりの むら です。\nゆっくり していってね！').split('\n').slice(0, 2); let rest = o.still ? 99 : t; const out = [];
      for (const l of all) { out.push(l.slice(0, Math.max(0, Math.floor(rest * 12)))); rest -= l.length / 12 + 0.3; if (rest < 0) break; }
      msg(c, W, H, all.map((l, i) => [out[i] || '', l]), t, o.still, rest > 0);
    },
    rpgtreasure: (c, W, H, t, o) => {
      const nm = o.name || 'ゆうしゃ', sb = Math.max(4, Math.round(W / 70)), op = o.still || t > 0.8;
      sprite(c, op ? SPR.open : SPR.chest, W / 2, H * 0.45, sb, '#ffd23a');
      if (op) sprite(c, SPR.star, W / 2, H * (0.42 - (o.still ? 1 : Math.min(1, (t - 0.8) / 0.5)) * 0.1), sb * 0.9, '#ffe14a');
      const s = o.still ? { i: 1, l: 9 } : seq([1.6, 99], t), a = `${nm}は たからばこを あけた！`, g = `${(o.txt || 'ひかる いし').split('\n')[0]}を 手に入れた！`;
      msg(c, W, H, s.i ? [a, [typed(g, s.l, 14, o.still), g]] : [[typed(a, s.l), a], ['', g]], t, o.still, s.i === 1);
    },
    rpgchoice: (c, W, H, t, o) => { const k = o.still ? 0 : Math.floor(t / 1.2) % 2, q = o.txt || 'ぼうけんに でかけますか？'; msg(c, W, H, [q, k ? '　はい　　▶いいえ' : '▶はい　　　いいえ'], t, o.still, false); },
    /* ---- 格闘ゲーム風 ---- */
    fghud: (c, W, H, t, o) => {
      const u = Math.min(W, H), h2 = o.still ? 6 : Math.floor(t / 0.9), p2 = Math.max(0.12, 1 - h2 * 0.09), p1 = o.still ? 0.76 : Math.max(0.3, 1 - Math.floor(t / 2.3) * 0.12), f2 = !o.still && t % 0.9 < 0.12 && t > 0.9;
      fgHud(c, W, H, o, p1, p2, t, false, f2, o.still ? 57 : Math.max(0, 99 - Math.floor(t)));
      if (h2 >= 2 && (o.still || (t % 0.9) / 0.9 < 0.7)) big(c, `${h2} HITS`, W * 0.06, H * 0.2, u * 0.06, '#ffd23a', W * 0.5, 'left');
    },
    fground: (c, W, H, t, o) => { const u = Math.min(W, H); fgHud(c, W, H, o, 1, 1, t, false, false, 99); big(c, 'ROUND 1', W / 2, H * 0.45, u * 0.1, '#ffffff', W * 0.9); },
    fgfight: (c, W, H, t, o) => { const u = Math.min(W, H); fgHud(c, W, H, o, 1, 1, t, false, false, 99); if (!o.still && t < 0.1) flash(c, W, H, 0.6); big(c, 'FIGHT!', W / 2, H * 0.45, u * 0.14, '#ff3b5c', W * 0.9); },
    fgko: (c, W, H, t, o) => {
      const u = Math.min(W, H); if (!o.still && t < 0.12) flash(c, W, H);
      fgHud(c, W, H, o, 0.62, 0, t, false, false, 47); if (o.still || Math.floor(t * 5) % 2 === 0) big(c, 'K.O.', W / 2, H * 0.45, u * 0.2, '#ff3b5c', W * 0.9);
    },
    fgwin: (c, W, H, t, o) => { const u = Math.min(W, H); fgHud(c, W, H, o, 0.62, 0, t, false, false, 47); big(c, 'YOU WIN!', W / 2, H * 0.42, u * 0.1, '#ffd23a', W * 0.92); dot(c, o.name || 'YOU', W / 2, H * 0.52, u * 0.08, '#ffffff', 'center', W * 0.9, true); },
    fgperfect: (c, W, H, t, o) => {
      const u = Math.min(W, H), sb = Math.max(3, Math.round(W / 110)); fgHud(c, W, H, o, 1, 0, t, false, false, 62);
      for (let i = 0; i < 12; i++) if (o.still || Math.sin(t * 5 + i * 2.1) > 0) sprite(c, SPR.star, W * (0.1 + rnd(i) * 0.8), H * (0.3 + rnd(i + 20) * 0.35), sb, i % 2 ? '#ffd23a' : '#ffffff');
      big(c, 'PERFECT!', W / 2, H * 0.47, u * 0.11, o.still || Math.floor(t * 4) % 2 ? '#ffd23a' : '#ffffff', W * 0.92);
    },
    fgspecial: (c, W, H, t, o) => {
      const u = Math.min(W, H); if (!o.still && t < 0.1) return flash(c, W, H);
      c.fillStyle = 'rgba(10,0,30,.6)'; c.fillRect(0, 0, W, H);
      c.save(); c.strokeStyle = 'rgba(255,255,255,.75)'; for (let i = 0; i < 26; i++) { const yy = rnd(i) * H, len = W * (0.2 + rnd(i + 5) * 0.4), xx = ((t * (2 + rnd(i + 9) * 2) + rnd(i + 3)) % 1.6 - 0.3) * W; c.lineWidth = Math.max(1, u * 0.004 * (1 + rnd(i + 7) * 2)); c.beginPath(); c.moveTo(xx, yy); c.lineTo(xx - len, yy); c.stroke(); } c.restore();
      const sl = o.still ? 1 : Math.min(1, (t - 0.1) / 0.25), bh = H * 0.26, by = H * 0.37, sk = W * 0.12, off = (1 - sl) * W * 1.2;
      c.save(); c.beginPath(); c.moveTo(sk - off, by); c.lineTo(W + sk - off, by); c.lineTo(W - sk - off, by + bh); c.lineTo(-sk - off, by + bh); c.closePath();
      c.save(); c.clip(); cover(c, o.photo, -off, by - bh * 0.4, W, bh * 1.8, 0.5, 0.35, 1.3); c.fillStyle = 'rgba(255,120,0,.15)'; c.fillRect(0, 0, W, H); c.restore();
      c.lineWidth = Math.max(3, u * 0.012); c.strokeStyle = '#ffd23a'; c.stroke(); c.restore();
      if (o.still || t > 0.35) dot(c, o.txt || 'ひっさつ パンチ！', W / 2, by + bh + H * 0.07, u * 0.1, '#ffd23a', 'center', W * 0.92, true);
    },
    fgvs: (c, W, H, t, o) => {
      const u = Math.min(W, H), sl = o.still ? 0 : 1 - Math.min(1, t / 0.3), sk = W * 0.1;
      c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
      const path = side => { const of = side * sl * W * 0.6; c.beginPath(); if (side < 0) { c.moveTo(of, 0); c.lineTo(W / 2 + sk + of, 0); c.lineTo(W / 2 - sk + of, H); c.lineTo(of, H); } else { c.moveTo(W / 2 + sk + 6 + of, 0); c.lineTo(W + of, 0); c.lineTo(W + of, H); c.lineTo(W / 2 - sk + 6 + of, H); } c.closePath(); return of; };
      for (const side of [-1, 1]) {
        c.save(); const of = path(side); c.clip();
        if (side < 0) cover(c, o.photo, of, 0, W * 0.62, H, 0.5, 0.4); else { c.translate(W + of, 0); c.scale(-1, 1); cover(c, o.photo2 || o.photo, 0, 0, W * 0.62, H, 0.5, 0.4); }
        c.restore(); c.save(); c.globalCompositeOperation = 'multiply'; c.fillStyle = side < 0 ? '#ff7878' : '#78a0ff'; path(side); c.fill(); c.restore();
      }
      if (o.still || t > 0.3) { big(c, 'VS', W / 2, H * 0.5, u * 0.2, '#ffd23a', W * 0.6); dot(c, o.name || 'YOU', W * 0.04, H * 0.88, u * 0.08, '#ffffff', 'left', W * 0.45, true); dot(c, o.txt2 || 'RIVAL', W * 0.96, H * 0.88, u * 0.08, '#ffffff', 'right', W * 0.45, true); }
    },
    fgselect: (c, W, H, t, o) => {
      const u = Math.min(W, H), port = W <= H * 1.15, g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0b1a4a'); g.addColorStop(1, '#2a0b3a'); c.fillStyle = g; c.fillRect(0, 0, W, H);
      const lb = Math.max(2, Math.round(u / 200)); c.fillStyle = 'rgba(255,255,255,.06)'; for (let y = 0; y < H; y += lb * 3) c.fillRect(0, y, W, lb);
      big(c, 'PLAYER SELECT', W / 2, H * 0.055, u * 0.06, '#ffffff', W * 0.9);
      const order = [0, 1, 2, 3, 7, 6, 5, 4], landed = o.still || t > 1.8, cur = landed ? 0 : order[Math.floor(t / 0.2) % 8];
      const P0 = port ? { x: W * 0.1, y: H * 0.1, w: W * 0.8, h: H * 0.46 } : { x: W * 0.05, y: H * 0.15, w: W * 0.4, h: H * 0.74 };
      const A = port ? { x: W * 0.05, y: H * 0.62, w: W * 0.9, h: H * 0.3 } : { x: W * 0.5, y: H * 0.22, w: W * 0.46, h: H * 0.6 };
      // 大きな顔
      const fb = Math.max(3, Math.round(u / 120)); c.fillStyle = '#ffd23a'; c.fillRect(P0.x - fb, P0.y - fb, P0.w + fb * 2, P0.h + fb * 2);
      tile(c, o.photo, P0.x, P0.y, P0.w, P0.h, cur, 1);
      if (landed && !o.still && t < 2.1 && Math.floor(t * 20) % 2) flash(c, W, H, 0.5);
      const nb = u * 0.1; c.fillStyle = 'rgba(0,0,0,.6)'; c.fillRect(P0.x, P0.y + P0.h - nb, P0.w, nb); dot(c, o.name || 'YOU', P0.x + P0.w / 2, P0.y + P0.h - nb / 2, u * 0.075, '#ffffff', 'center', P0.w * 0.9, true);
      // ならんだ顔
      const ts = Math.min(A.w / 4, A.h / 2) * 0.92, gx = A.x + (A.w - ts * 4 / 0.92) / 2, gy = A.y + (A.h - ts * 2 / 0.92) / 2;
      for (let i = 0; i < 8; i++) {
        const x = gx + (i % 4) * ts / 0.92 + ts * 0.04, y = gy + Math.floor(i / 4) * ts / 0.92 + ts * 0.04; c.fillStyle = '#000'; c.fillRect(x - lb * 2, y - lb * 2, ts + lb * 4, ts + lb * 4);
        tile(c, o.photo, x, y, ts, ts, i, 1.6);
        if (i === cur && (!landed || o.still || Math.floor(t * 8) % 2 === 0)) { const cb = Math.max(3, Math.round(ts / 14)); c.strokeStyle = '#ff2a3a'; c.lineWidth = cb; c.strokeRect(x - cb / 2, y - cb / 2, ts + cb, ts + cb); big(c, '1P', x + ts / 2, y - cb * 2.2, ts * 0.22, '#ff2a3a', ts); }
      }
      if (landed && (o.still || t > 2.0)) big(c, 'OK!', P0.x + P0.w / 2, P0.y + P0.h * 0.12, u * 0.08, '#ffd23a', P0.w);
    },
    /* ---- ゲームの表示 ---- */
    title: (c, W, H, t, o) => {
      const u = Math.min(W, H); c.fillStyle = 'rgba(0,0,30,.35)'; c.fillRect(0, 0, W, H);
      dot(c, o.txt || 'わたしの ぼうけん', W / 2, H * 0.3, u * 0.13, '#ffd23a', 'center', W * 0.92, true);
      if (o.still || Math.floor(t * 1.6) % 2 === 0) big(c, 'PRESS START', W / 2, H * 0.72, u * 0.06, '#ffffff', W * 0.9);
      big(c, '1 PLAYER', W / 2, H * 0.82, u * 0.04, '#ffffff', W * 0.9);
    },
    score: (c, W, H, t, o) => {
      const u = Math.min(W, H), sc = o.still ? 14770 : Math.floor(t * 1230) * 10;
      if (o.still || Math.floor(t * 2) % 2 === 0) big(c, '1UP', W * 0.2, H * 0.045, u * 0.045, '#ff3b5c');
      big(c, String(sc).padStart(6, '0'), W * 0.2, H * 0.095, u * 0.05); big(c, 'HI-SCORE', W * 0.68, H * 0.045, u * 0.045, '#ff3b5c'); big(c, String(Math.max(50000, sc)).padStart(6, '0'), W * 0.68, H * 0.095, u * 0.05);
      big(c, 'CREDIT 01', W * 0.72, H * 0.95, u * 0.04);
    },
    life: (c, W, H, t, o) => { const u = Math.min(W, H), b = Math.max(3, Math.round(W / 100)), lost = o.still ? 2 : Math.min(4, Math.floor(t / 1.5)); big(c, 'LIFE', W * 0.04, H * 0.05, u * 0.045, '#ffffff', W, 'left'); for (let i = 0; i < 5; i++) sprite(c, SPR.heart, W * 0.3 + i * b * 9, H * 0.05, b, i < 5 - lost ? '#ff3b5c' : '#444'); },
    timer: (c, W, H, t, o) => { const u = Math.min(W, H), n = o.still ? 30 : Math.max(0, 99 - Math.floor(t)); big(c, 'TIME', W * 0.84, H * 0.045, u * 0.04, '#ffe14a'); big(c, String(n).padStart(2, '0'), W * 0.84, H * 0.11, u * 0.08, n < 10 ? '#ff3b5c' : '#ffffff'); },
    hpbar: (c, W, H, t, o) => {
      const u = Math.min(W, H), b = Math.max(2, Math.round(W / 150)), x0 = W * 0.06, y0 = H * 0.06, bw = W * 0.4, bh = b * 6, hp = o.still ? 0.6 : Math.max(0.08, 1 - t / 5 * 0.85), col = hp > 0.5 ? '#5ad17a' : hp > 0.25 ? '#ffd23a' : '#ff3b5c';
      c.fillStyle = '#fff'; c.fillRect(x0 - b * 2, y0 - b * 2, bw + b * 4, bh + b * 4); c.fillStyle = '#17161b'; c.fillRect(x0 - b, y0 - b, bw + b * 2, bh + b * 2); c.fillStyle = col; c.fillRect(x0, y0, Math.round(bw * hp), bh);
      big(c, 'HP', x0 + bw + b * 5, y0 + bh / 2, u * 0.05, '#ffffff', W, 'left');
    },
    pause: (c, W, H, t, o) => { const u = Math.min(W, H); c.fillStyle = 'rgba(0,0,0,.5)'; c.fillRect(0, 0, W, H); if (o.still || Math.floor(t * 1.6) % 2 === 0) big(c, 'PAUSE', W / 2, H * 0.47, u * 0.09); },
    gameover: (c, W, H, t, o) => { const u = Math.min(W, H); c.save(); c.globalCompositeOperation = 'saturation'; c.fillStyle = '#808080'; c.fillRect(0, 0, W, H); c.restore(); c.fillStyle = 'rgba(0,0,0,.5)'; c.fillRect(0, 0, W, H); big(c, 'GAME OVER', W / 2, H * 0.47, u * 0.1, '#ff3b5c', W * 0.9); if (o.still || Math.floor(t * 1.6) % 2 === 0) big(c, 'CONTINUE?', W / 2, H * 0.6, u * 0.05, '#ffffff', W * 0.9); },
    stageclear: (c, W, H, t, o) => {
      const u = Math.min(W, H), b = Math.max(3, Math.round(W / 110));
      for (let j = 0; j < 3; j++) { const ph = o.still ? 0.45 : ((t + j * 0.4) % 1.2) / 1.2, sd = j * 101 + (o.still ? 0 : Math.floor((t + j * 0.4) / 1.2) * 13), x = W * (0.2 + rnd(sd) * 0.6), y = H * (0.15 + rnd(sd + 1) * 0.3); c.save(); c.globalAlpha *= 1 - ph * 0.7; for (let i = 0; i < 22; i++) { const a = rnd(sd + i) * Math.PI * 2, r = ph * u * 0.32 * (0.4 + rnd(sd + i + 50) * 0.6); c.fillStyle = [['#ffe14a', '#fff'], ['#ff5a7a', '#ffb35a'], ['#4ac7ff', '#b88cff']][j][i % 2]; c.fillRect(Math.round((x + Math.cos(a) * r) / b) * b, Math.round((y + Math.sin(a) * r) / b) * b, b, b); } c.restore(); }
      big(c, 'STAGE CLEAR!', W / 2, H * 0.5, u * 0.08, '#ffe14a', W * 0.92);
    },
    levelup: (c, W, H, t, o) => { const u = Math.min(W, H), b = Math.max(3, Math.round(W / 110)); for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 + t, r = W * (0.2 + 0.06 * Math.sin(t * 6 + i)); sprite(c, SPR.star, W / 2 + Math.cos(a) * r, H * 0.45 + Math.sin(a) * r * 0.6, b, i % 2 ? '#ffe14a' : '#ffffff'); } big(c, 'LEVEL UP!', W / 2, H * 0.45, u * 0.09, '#ffe14a', W * 0.9); },
    itemget: (c, W, H, t, o) => {
      const u = Math.min(W, H), b = Math.max(3, Math.round(W / 90));
      c.save(); c.globalAlpha *= 0.55; c.translate(W / 2, H * 0.42); c.rotate(t * 0.8); c.fillStyle = '#fff6c8'; for (let i = 0; i < 12; i++) { c.rotate(Math.PI / 6); c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.max(W, H), -W * 0.05); c.lineTo(Math.max(W, H), W * 0.05); c.fill(); } c.restore();
      sprite(c, SPR.chest, W / 2, H * 0.56, b * 1.6, '#ffd23a'); sprite(c, SPR.star, W / 2, H * 0.38, b * 1.4, '#ffe14a'); big(c, 'ITEM GET!', W / 2, H * 0.7, u * 0.07, '#ffffff', W * 0.9);
    },
  };
  const LIST = [
    ['rpgbattle', 'バトル画面', 'rpg'], ['rpgattack', 'こうげき', 'rpg'], ['rpglvup', 'レベルアップ', 'rpg'], ['rpgstatus', 'つよさ', 'rpg'], ['rpgtalk', 'はなす', 'rpg'], ['rpgtreasure', 'たからばこ', 'rpg'], ['rpgchoice', 'はい/いいえ', 'rpg'],
    ['fgselect', 'キャラ選択', 'fg'], ['fgvs', 'VS画面', 'fg'], ['fghud', '対戦画面', 'fg'], ['fground', 'ROUND 1', 'fg'], ['fgfight', 'FIGHT!', 'fg'], ['fgspecial', '必殺技', 'fg'], ['fgko', 'K.O.', 'fg'], ['fgwin', 'YOU WIN', 'fg'], ['fgperfect', 'パーフェクト', 'fg'],
    ['title', 'タイトル画面', 'arc'], ['score', 'スコア', 'arc'], ['life', 'ライフ', 'arc'], ['timer', 'タイマー', 'arc'], ['hpbar', 'たいりょく', 'arc'], ['pause', 'ポーズ', 'arc'], ['levelup', 'LEVEL UP', 'arc'], ['itemget', 'アイテムゲット', 'arc'], ['stageclear', 'ステージクリア', 'arc'], ['gameover', 'ゲームオーバー', 'arc'],
  ];
  const GROUPS = [['rpg', 'RPG風'], ['fg', '格闘ゲーム風'], ['arc', 'ゲームの表示']];
  // 名前・文字の入れる所(n: 名前, t: 文字, t2: 2Pの名前)
  const FIELDS = { rpgbattle: 'n', rpgattack: 'n', rpglvup: 'n', rpgstatus: 'n', rpgtalk: 't', rpgtreasure: 'nt', rpgchoice: 't', fgselect: 'n', fgvs: 'n2', fghud: 'n2', fground: 'n2', fgfight: 'n2', fgko: 'n2', fgwin: 'n2', fgperfect: 'n2', fgspecial: 't', title: 't' };
  const PHOTO = { fgselect: 1, fgvs: 1, fgspecial: 1 };
  window.GS = {
    LIST, GROUPS, FIELDS, PHOTO, load, set onReady(f) { onReady = f; },
    draw: (ctx, W, H, k, t, o = {}) => { const f = D[k]; if (!f) return; load(); ctx.save(); f(ctx, W, H, t, o); ctx.restore(); },
  };
})();
