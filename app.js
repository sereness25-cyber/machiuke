'use strict';
/* まちうけ — 待ち受け画像をつくるアプリ */
const $ = s => document.querySelector(s);
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- 保存場所 (IndexedDB) ---------- */
const DB = {
  db: null,
  open() {
    if (this.db) return Promise.resolve(this.db);
    return new Promise((ok, ng) => {
      const r = indexedDB.open('machiuke', 1);
      r.onupgradeneeded = () => { const db = r.result; db.createObjectStore('designs', { keyPath: 'id' }); db.createObjectStore('images', { keyPath: 'id' }); };
      r.onsuccess = () => { this.db = r.result; ok(this.db); };
      r.onerror = () => ng(r.error);
    });
  },
  async tx(store, mode, fn) {
    const db = await this.open();
    return new Promise((ok, ng) => { const t = db.transaction(store, mode), s = t.objectStore(store), r = fn(s); t.oncomplete = () => ok(r && r.result); t.onerror = () => ng(t.error); });
  },
  put(store, v) { return this.tx(store, 'readwrite', s => s.put(v)); },
  get(store, id) { return this.tx(store, 'readonly', s => s.get(id)); },
  all(store) { return this.tx(store, 'readonly', s => s.getAll()); },
  del(store, id) { return this.tx(store, 'readwrite', s => s.delete(id)); },
};

/* ---------- 部品のデータ ---------- */
const autoSize = () => {
  const dpr = window.devicePixelRatio || 1, w = Math.round(Math.min(screen.width, screen.height) * dpr), h = Math.round(Math.max(screen.width, screen.height) * dpr);
  return h / w > 1.7 && w >= 640 ? { w, h } : { w: 1179, h: 2556 };
};
const DEVICES = [
  { k: 'auto', n: 'この端末に合わせる', ...autoSize() },
  { k: 'se', n: 'iPhone SE (第2・3世代)', w: 750, h: 1334 },
  { k: 'std', n: 'iPhone 12・13・14', w: 1170, h: 2532 },
  { k: '15', n: 'iPhone 15・16', w: 1179, h: 2556 },
  { k: '16p', n: 'iPhone 16 Pro', w: 1206, h: 2622 },
  { k: 'max', n: 'iPhone 14 Plus・15 Plus・Pro Max', w: 1290, h: 2796 },
  { k: '16pm', n: 'iPhone 16 Pro Max', w: 1320, h: 2868 },
];
const devOf = d => DEVICES.find(x => x.k === d.device) || DEVICES[0];

const COLORS = ['#ffffff', '#fff5f8', '#ffe1ea', '#ffb3cc', '#ff8fb0', '#e8547f', '#ff9a7a', '#ffd36e', '#fff1b8', '#d9f2c9', '#9fdcb8', '#c6e8ff', '#8cbcff', '#4f6bc8', '#e3d6ff', '#b39cff', '#efe6da', '#cdb9a4', '#8a6a55', '#4a2a38', '#2e2f45', '#111111'];
const GRADS = [['#ffd6e5', '#d8c8ff'], ['#fff1b8', '#ffb3cc'], ['#c6e8ff', '#e3d6ff'], ['#d9f2c9', '#c6e8ff'], ['#ffe1ea', '#fff5f8'], ['#ff9a7a', '#ffd36e'], ['#8cbcff', '#ffb3cc'], ['#2e2f45', '#b39cff'], ['#efe6da', '#cdb9a4'], ['#111111', '#4a2a38'], ['#ffffff', '#c6e8ff'], ['#b39cff', '#ff8fb0']];
const SOFTS = [['#fff5f8', '#ffb3cc', '#c6e8ff'], ['#fffaf0', '#ffd36e', '#ff8fb0'], ['#f5f0ff', '#b39cff', '#9fdcb8'], ['#f0f8ff', '#8cbcff', '#ffe1ea'], ['#fffdf5', '#d9f2c9', '#fff1b8'], ['#1c1d33', '#b39cff', '#ff8fb0']];
const SKIES = [{ n: '夜空', c: ['#070b24', '#1d2357', '#3b3a7a'] }, { n: '夕焼け', c: ['#24204f', '#a04f8a', '#ff9a7a'] }, { n: '明け方', c: ['#2b3a73', '#8a8fd0', '#ffd2c2'] }, { n: 'ラベンダー', c: ['#1b1440', '#5b3f9a', '#d7a6e8'] }, { n: '深い青', c: ['#020611', '#0b2447', '#19376d'] }];
const PATTERNS = [['dot', 'ドット'], ['check', 'チェック'], ['gingham', 'ギンガム'], ['stripe', 'ストライプ'], ['heart', 'ハート'], ['star', 'ほし'], ['flower', 'お花'], ['cloud', 'くも'], ['wave', 'なみなみ'], ['grid', '方眼']];
const FONTS = [['Zen Maru Gothic', 'まるゴシック'], ['Mochiy Pop One', 'ポップ'], ['Hachi Maru Pop', 'まるもじ'], ['Yomogi', '手書き'], ['Klee One', 'えんぴつ'], ['Kaisei Decol', 'デコ'], ['Zen Old Mincho', '明朝'], ['DotGothic16', 'ドット'], ['Dela Gothic One', 'ふとじ'], ['Caveat', 'Caveat'], ['Pacifico', 'Pacifico'], ['Playfair Display', 'Playfair']];
const FILTERS = [['none', 'そのまま'], ['film', 'フィルム'], ['fade', 'ふんわり'], ['warm', 'あたたか'], ['cool', 'すずしげ'], ['pink', 'ピンク'], ['vivid', 'くっきり'], ['mono', 'モノクロ'], ['sepia', 'セピア']];
const FRAMES = [['none', 'なし'], ['white', '白ふち'], ['polaroid', 'チェキ風'], ['round', '角まる'], ['circle', 'まる'], ['heart', 'ハート']];
const TSTYLES = [['plain', 'なし'], ['outline', 'ふちどり'], ['shadow', 'かげ'], ['label', 'ラベル'], ['marker', 'マーカー']];
const STAMPS = {
  'かわいい': '💖 💕 💗 🎀 🌸 🌷 🌼 🍓 🍒 🧸 🐰 🐻 🐱 🐶 🦄 🍰 🧁 🍩 🍭 🫧 🩷',
  '空': '⭐ 🌟 ✨ 🌙 ☀️ 🌈 ☁️ ❄️ 💫 🪐 ⚡ 🌠 🌕 🌤️',
  '自然': '🌿 🍀 🌻 🌹 🍁 🍂 🌊 🐚 🦋 🐝 🍋 🍑 🌵 🍄',
  'もの': '🎈 🎁 🎵 🎧 📷 💌 ☕ 🍵 👑 💎 🕊️ 🪄 🎂 🧃',
  'きもち': '😊 🥰 😍 😆 🥺 😎 🤍 🖤 💜 💙 💚 💛 🧡 ❤️',
};
const WORDS = ['今日もいい日になる', 'ゆっくりでいい', 'がんばりすぎない', '笑顔でいこう', '好きなものに囲まれて', 'Good vibes only', 'stay happy', 'love myself', 'Keep going', 'Today is my day', 'Sweet dreams', 'Dream big'];

/* ---------- 小さな道具 ---------- */
const toastEl = $('#toast');
let toastT;
const toast = msg => { toastEl.textContent = msg; toastEl.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), 2600); };
const busy = (on, msg) => { $('#busyMsg').textContent = msg || 'つくっています…'; $('#busy').classList.toggle('on', !!on); };
const rng = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pickFile = () => new Promise(ok => { const f = $('#file'); f.value = ''; f.onchange = () => ok(f.files[0] || null); f.click(); });

/* シート */
const sheet = $('#sheet'), sheetIn = $('#sheetIn'), shade = $('#shade');
let sheetH = {};
const openSheet = (html, handlers = {}, light = false) => {
  sheetIn.innerHTML = html; sheetH = handlers;
  sheet.classList.toggle('light', light); sheet.classList.add('on'); shade.classList.add('on');
};
const refillSheet = html => { const y = sheetIn.scrollTop; sheetIn.innerHTML = html; sheetIn.scrollTop = y; };
const closeSheet = () => { sheet.classList.remove('on'); shade.classList.remove('on'); sheetH = {}; };
shade.onclick = closeSheet;
sheetIn.addEventListener('click', ev => { const b = ev.target.closest('[data-a]'); if (b && sheetH[b.dataset.a]) sheetH[b.dataset.a](b.dataset.v, b); });
sheetIn.addEventListener('input', ev => { const b = ev.target.closest('[data-i]'); if (b && sheetH[b.dataset.i]) sheetH[b.dataset.i](b.value, b); });
const actions = (title, list) => openSheet(`<div class="sh">${esc(title)}</div><div class="list">${list.map((x, i) => `<button data-a="act" data-v="${i}" class="${x.danger ? 'danger' : ''}">${esc(x.n)}${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</button>`).join('')}</div>`, { act: v => { closeSheet(); list[+v].f(); } }, true);
const confirmAsk = (title, yes) => new Promise(ok => openSheet(`<div class="sh">${esc(title)}</div><button class="btn" data-a="y">${esc(yes)}</button><button class="btn sub" data-a="n">やめる</button>`, { y: () => { closeSheet(); ok(true); }, n: () => { closeSheet(); ok(false); } }, true));

const swatches = (act, cur, extra = '') => COLORS.map(c => `<button class="sw ${c === cur ? 'on' : ''}" style="background:${c}" data-a="${act}" data-v="${c}" aria-label="${c}"></button>`).join('')
  + `<label class="sw pick" aria-label="ほかの色"><input type="color" value="${/^#[0-9a-f]{6}$/i.test(cur) ? cur : '#ff8fb0'}" data-i="${act}"></label>${extra}`;
const chips = (act, list, cur) => list.map(([k, n]) => `<button class="chip ${k === cur ? 'on' : ''}" data-a="${act}" data-v="${k}">${esc(n)}</button>`).join('');

/* ---------- 画像 ---------- */
const imgs = new Map();     // id -> HTMLImageElement
const fcache = new Map();   // id|filter -> canvas
const loadImg = async id => {
  if (!id) return null;
  if (imgs.has(id)) return imgs.get(id);
  const rec = await DB.get('images', id);
  if (!rec) return null;
  const im = new Image(); im.src = URL.createObjectURL(rec.blob);
  try { await im.decode(); } catch { await new Promise(r => { im.onload = r; im.onerror = r; }); }
  imgs.set(id, im); return im;
};
const importPhoto = async file => {
  const url = URL.createObjectURL(file), im = new Image(); im.src = url;
  await im.decode();
  const k = Math.min(1, 2400 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
  c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92)), id = uid();
  await DB.put('images', { id, blob });
  const im2 = new Image(); im2.src = URL.createObjectURL(blob); await im2.decode(); imgs.set(id, im2);
  return { id, w: c.width, h: c.height };
};
// 色のフィルター: 画素を直接いじる(どの端末でも同じに写る)
const filtered = (id, f) => {
  const im = imgs.get(id); if (!im) return null;
  if (!f || f === 'none') return im;
  const key = id + '|' + f; if (fcache.has(key)) return fcache.get(key);
  const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
  const x = c.getContext('2d'); x.drawImage(im, 0, 0);
  const D = x.getImageData(0, 0, c.width, c.height), p = D.data, W = c.width, H = c.height, rnd = rng(7);
  for (let i = 0; i < p.length; i += 4) {
    let r = p[i], g = p[i + 1], b = p[i + 2]; const l = 0.3 * r + 0.59 * g + 0.11 * b;
    if (f === 'mono') r = g = b = clamp((l - 128) * 1.1 + 128, 0, 255);
    else if (f === 'sepia') { r = l * 1.07 + 20; g = l * 0.92 + 8; b = l * 0.72; }
    else if (f === 'film') { r = r * 0.86 + l * 0.1 + 22; g = g * 0.84 + l * 0.1 + 16; b = b * 0.78 + l * 0.1 + 10; const n = (rnd() - 0.5) * 22; r += n; g += n; b += n; }
    else if (f === 'fade') { r = r * 0.8 + 45; g = g * 0.8 + 42; b = b * 0.8 + 48; }
    else if (f === 'warm') { r = r * 1.06 + 12; g = g * 1.0 + 4; b = b * 0.88; }
    else if (f === 'cool') { r = r * 0.9; g = g * 0.98 + 4; b = b * 1.08 + 14; }
    else if (f === 'pink') { r = r * 0.95 + 30; g = g * 0.88 + 8; b = b * 0.95 + 22; }
    else if (f === 'vivid') { r = l + (r - l) * 1.4; g = l + (g - l) * 1.4; b = l + (b - l) * 1.4; r = (r - 128) * 1.08 + 128; g = (g - 128) * 1.08 + 128; b = (b - 128) * 1.08 + 128; }
    if (f === 'film' || f === 'fade') { const px = (i / 4) % W, py = (i / 4 / W) | 0, dx = px / W - 0.5, dy = py / H - 0.5, v = 1 - Math.min(0.35, (dx * dx + dy * dy) * (f === 'film' ? 0.9 : 0.4)); r *= v; g *= v; b *= v; }
    p[i] = clamp(r, 0, 255); p[i + 1] = clamp(g, 0, 255); p[i + 2] = clamp(b, 0, 255);
  }
  x.putImageData(D, 0, 0); fcache.set(key, c); return c;
};
// ぼかし: 小さく縮めてから広げる
const blurred = (src, amt, W, H) => {
  const k = Math.max(0.012, 1 / (1 + amt * 60)), c1 = document.createElement('canvas');
  c1.width = Math.max(2, Math.round(W * k)); c1.height = Math.max(2, Math.round(H * k));
  const x1 = c1.getContext('2d'); x1.imageSmoothingQuality = 'high'; x1.drawImage(src, 0, 0, c1.width, c1.height);
  const c2 = document.createElement('canvas'); c2.width = Math.max(2, Math.round(W * Math.min(1, k * 4))); c2.height = Math.max(2, Math.round(H * Math.min(1, k * 4)));
  const x2 = c2.getContext('2d'); x2.imageSmoothingQuality = 'high'; x2.drawImage(c1, 0, 0, c2.width, c2.height);
  return c2;
};
const drawCover = (ctx, src, x, y, w, h) => {
  const sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height, k = Math.max(w / sw, h / sh), dw = sw * k, dh = sh * k;
  ctx.drawImage(src, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
};

/* ---------- 形 ---------- */
const heartPath = (ctx, cx, cy, s) => {   // s: 幅
  const w = s / 2; ctx.beginPath();
  ctx.moveTo(cx, cy + w * 0.95);
  ctx.bezierCurveTo(cx - w * 1.25, cy + w * 0.1, cx - w * 0.95, cy - w * 0.95, cx, cy - w * 0.35);
  ctx.bezierCurveTo(cx + w * 0.95, cy - w * 0.95, cx + w * 1.25, cy + w * 0.1, cx, cy + w * 0.95);
  ctx.closePath();
};
const starPath = (ctx, cx, cy, r, rot = 0) => {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) { const a = rot - Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
  ctx.closePath();
};
const rrect = (ctx, x, y, w, h, r) => { r = Math.min(r, w / 2, h / 2); ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); };
const cloudPath = (ctx, cx, cy, s) => { ctx.beginPath(); ctx.arc(cx - s * 0.3, cy + s * 0.05, s * 0.25, 0, 7); ctx.arc(cx, cy - s * 0.1, s * 0.33, 0, 7); ctx.arc(cx + s * 0.32, cy + s * 0.05, s * 0.24, 0, 7); ctx.rect(cx - s * 0.3, cy + s * 0.05, s * 0.62, s * 0.25); };

/* ---------- 背景 ---------- */
const drawPattern = (ctx, W, H, bg) => {
  const u = W * 0.11 * (bg.scale || 1), c = bg.pc || '#ffffff', R = rng(11);
  ctx.fillStyle = c; ctx.strokeStyle = c;
  const each = (stepX, stepY, fn, offset = true) => { let row = 0; for (let y = -stepY; y < H + stepY; y += stepY, row++) for (let x = -stepX; x < W + stepX; x += stepX) fn(x + (offset && row % 2 ? stepX / 2 : 0), y, row); };
  const k = bg.pattern;
  if (k === 'dot') each(u, u * 0.87, (x, y) => { ctx.beginPath(); ctx.arc(x, y, u * 0.17, 0, 7); ctx.fill(); });
  else if (k === 'check') { for (let y = 0, r = 0; y < H; y += u * 0.7, r++) for (let x = (r % 2) * u * 0.7; x < W; x += u * 1.4) ctx.fillRect(x, y, u * 0.7, u * 0.7); }
  else if (k === 'gingham') { ctx.globalAlpha = 0.45; for (let x = 0; x < W; x += u) ctx.fillRect(x, 0, u / 2, H); for (let y = 0; y < H; y += u) ctx.fillRect(0, y, W, u / 2); ctx.globalAlpha = 1; }
  else if (k === 'stripe') { ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(-Math.PI / 4); const L = Math.hypot(W, H); for (let x = -L; x < L; x += u * 0.7) ctx.fillRect(x, -L, u * 0.28, L * 2); ctx.restore(); }
  else if (k === 'heart') each(u * 1.1, u * 0.95, (x, y) => { heartPath(ctx, x, y, u * 0.42); ctx.fill(); });
  else if (k === 'star') each(u * 1.1, u * 0.95, (x, y) => { starPath(ctx, x, y, u * 0.2, R() * 1.2); ctx.fill(); });
  else if (k === 'flower') each(u * 1.2, u * 1.05, (x, y) => { for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5; ctx.beginPath(); ctx.arc(x + Math.cos(a) * u * 0.14, y + Math.sin(a) * u * 0.14, u * 0.11, 0, 7); ctx.fill(); } ctx.save(); ctx.fillStyle = 'rgba(255,230,120,.95)'; ctx.beginPath(); ctx.arc(x, y, u * 0.08, 0, 7); ctx.fill(); ctx.restore(); });
  else if (k === 'cloud') each(u * 1.6, u * 1.2, (x, y) => { cloudPath(ctx, x, y, u * 0.6); ctx.fill(); });
  else if (k === 'wave') { ctx.lineWidth = u * 0.08; ctx.lineCap = 'round'; for (let y = 0; y < H + u; y += u * 0.55) { ctx.beginPath(); for (let x = -10; x <= W + 10; x += 6) ctx.lineTo(x, y + Math.sin(x / u * Math.PI * 1.4) * u * 0.12); ctx.stroke(); } }
  else if (k === 'grid') { ctx.lineWidth = Math.max(1, W / 500); ctx.globalAlpha = 0.6; for (let x = 0; x < W; x += u * 0.5) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); } for (let y = 0; y < H; y += u * 0.5) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); } ctx.globalAlpha = 1; }
};
const drawBg = (ctx, W, H, bg) => {
  const c = bg.colors || ['#ffffff'];
  if (bg.kind === 'grad') {
    const a = (bg.angle ?? 160) * Math.PI / 180, L = Math.abs(W * Math.sin(a)) + Math.abs(H * Math.cos(a)), dx = Math.sin(a) * L / 2, dy = -Math.cos(a) * L / 2;
    const g = ctx.createLinearGradient(W / 2 - dx, H / 2 - dy, W / 2 + dx, H / 2 + dy); c.forEach((col, i) => g.addColorStop(i / Math.max(1, c.length - 1), col));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  } else if (bg.kind === 'soft') {
    ctx.fillStyle = c[0]; ctx.fillRect(0, 0, W, H);
    [[0.2, 0.25, c[1]], [0.85, 0.55, c[2] || c[1]], [0.3, 0.85, c[1]]].forEach(([x, y, col]) => { const g = ctx.createRadialGradient(x * W, y * H, 0, x * W, y * H, W * 0.75); g.addColorStop(0, col); g.addColorStop(1, col + '00'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); });
  } else if (bg.kind === 'sky') {
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, c[0]); g.addColorStop(0.6, c[1] || c[0]); g.addColorStop(1, c[2] || c[1] || c[0]);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const R = rng(42), n = Math.round(160 * (bg.stars ?? 1));
    for (let i = 0; i < n; i++) { const x = R() * W, y = R() * H * 0.85, s = (R() * R()) * W * 0.006 + W * 0.0012; ctx.globalAlpha = 0.4 + R() * 0.6; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, s, 0, 7); ctx.fill(); }
    ctx.globalAlpha = 1;
    for (let i = 0; i < Math.round(6 * (bg.stars ?? 1)); i++) { const x = R() * W, y = R() * H * 0.7; ctx.fillStyle = '#fff'; starPath(ctx, x, y, W * (0.008 + R() * 0.008)); ctx.fill(); }
    if (bg.moon) { const mx = W * 0.75, my = H * 0.13, mr = W * 0.07; ctx.save(); ctx.shadowColor = 'rgba(255,240,200,.8)'; ctx.shadowBlur = W * 0.06; ctx.fillStyle = '#fff6d8'; ctx.beginPath(); ctx.arc(mx, my, mr, 0, 7); ctx.arc(mx + mr * 0.55, my - mr * 0.25, mr * 0.85, 0, 7, true); ctx.fill('evenodd'); ctx.restore(); }
  } else if (bg.kind === 'photo' && bg.photo && imgs.get(bg.photo)) {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    let src = filtered(bg.photo, bg.filter);
    if (bg.blur > 0) { const tmp = document.createElement('canvas'); tmp.width = W; tmp.height = H; drawCover(tmp.getContext('2d'), src, 0, 0, W, H); ctx.drawImage(blurred(tmp, bg.blur, W, H), 0, 0, W, H); }
    else drawCover(ctx, src, 0, 0, W, H);
    if (bg.dim) { ctx.fillStyle = bg.dim > 0 ? `rgba(0,0,0,${bg.dim * 0.6})` : `rgba(255,255,255,${-bg.dim * 0.6})`; ctx.fillRect(0, 0, W, H); }
  } else {
    ctx.fillStyle = c[0]; ctx.fillRect(0, 0, W, H);
    if (bg.kind === 'pattern') drawPattern(ctx, W, H, bg);
  }
};

/* ---------- カレンダー ---------- */
const calInfo = e => {
  const now = new Date(), m = new Date(now.getFullYear(), now.getMonth() + (e.month || 0), 1), y = m.getFullYear(), mo = m.getMonth();
  const first = (m.getDay() - (e.start || 0) + 7) % 7, days = new Date(y, mo + 1, 0).getDate(), weeks = Math.ceil((first + days) / 7);
  return { y, mo, first, days, weeks };
};
const drawCal = (ctx, W, e) => {
  const w = e.s * W, cell = w / 7, I = calInfo(e), small = e.style === 'mini', card = e.style === 'card';
  const headH = cell * (small ? 0.9 : 1.25), wdH = cell * 0.62, rowH = cell * (small ? 0.62 : 0.78), pad = card ? cell * 0.35 : 0;
  const h = headH + wdH + rowH * I.weeks, bw = w + pad * 2, bh = h + pad * 2, x0 = -w / 2, y0 = -h / 2, col = e.color || '#4a2a38';
  const font = n => `700 ${n}px "${e.font || 'Zen Maru Gothic'}", "Zen Maru Gothic", sans-serif`;
  if (card) { ctx.save(); ctx.fillStyle = e.cardColor || 'rgba(255,255,255,.78)'; rrect(ctx, -bw / 2, -bh / 2, bw, bh, cell * 0.5); ctx.fill(); ctx.restore(); }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = col;
  const title = e.lang === 'en' ? new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(new Date(I.y, I.mo, 1)) : `${I.y}年 ${I.mo + 1}月`;
  ctx.font = font(cell * (small ? 0.42 : 0.55)); ctx.fillText(title, 0, y0 + headH * 0.45);
  const WD = e.lang === 'en' ? ['S', 'M', 'T', 'W', 'T', 'F', 'S'] : ['日', '月', '火', '水', '木', '金', '土'];
  const dayCol = wd => (e.colorful !== false ? (wd === 0 ? '#e0506a' : wd === 6 ? '#4a78d0' : col) : col);
  ctx.font = font(cell * 0.3);
  for (let i = 0; i < 7; i++) { const wd = (i + (e.start || 0)) % 7; ctx.fillStyle = dayCol(wd); ctx.globalAlpha = 0.8; ctx.fillText(WD[wd], x0 + cell * (i + 0.5), y0 + headH + wdH * 0.45); }
  ctx.globalAlpha = 1;
  const marks = new Set(e.marks || []);
  for (let d = 1; d <= I.days; d++) {
    const k = I.first + d - 1, cx = x0 + cell * (k % 7 + 0.5), cy = y0 + headH + wdH + rowH * ((k / 7 | 0) + 0.5), wd = (k + (e.start || 0)) % 7;
    if (marks.has(d)) { ctx.fillStyle = e.markColor || '#ff8fb0'; heartPath(ctx, cx, cy + rowH * 0.02, Math.min(cell, rowH) * 0.95); ctx.fill(); }
    ctx.fillStyle = marks.has(d) ? '#ffffff' : dayCol(wd); ctx.font = font(cell * (small ? 0.3 : 0.34)); ctx.fillText(String(d), cx, cy);
  }
  return [bw, bh];
};

/* ---------- 文字 ---------- */
const drawText = (ctx, W, e) => {
  const size = e.s * W, lines = String(e.text || ' ').split('\n');
  ctx.font = `${e.bold === false ? 500 : 700} ${size}px "${e.font}", "Zen Maru Gothic", sans-serif`; ctx.textBaseline = 'middle';
  const lh = size * 1.3, sub = e.sub || '#ffffff';
  let bw, bh, items = [];
  if (e.vert) {   // 縦書き: 右の列から
    const cols = lines.map(l => [...l]), n = Math.max(...cols.map(c => c.length), 1), colW = size * 1.25;
    bw = colW * cols.length; bh = size * 1.12 * n;
    cols.forEach((cs, ci) => cs.forEach((ch, i) => items.push({ ch: ch === 'ー' || ch === '-' ? '｜' : ch, x: bw / 2 - colW * (ci + 0.5), y: -bh / 2 + size * 1.12 * (i + 0.5), center: true })));
  } else {
    const ws = lines.map(l => ctx.measureText(l).width); bw = Math.max(...ws, size); bh = lh * lines.length;
    lines.forEach((l, i) => { const x = e.align === 'left' ? -bw / 2 : e.align === 'right' ? bw / 2 - ws[i] : -ws[i] / 2; items.push({ ch: l, x, y: -bh / 2 + lh * (i + 0.5), w: ws[i] }); });
  }
  const padX = size * 0.5, padY = size * 0.3;
  if (e.style === 'label') { ctx.save(); ctx.fillStyle = sub; ctx.globalAlpha = 0.9; rrect(ctx, -bw / 2 - padX, -bh / 2 - padY, bw + padX * 2, bh + padY * 2, size * 0.5); ctx.fill(); ctx.restore(); }
  ctx.textAlign = 'left';
  items.forEach(it => {
    const x = it.center ? it.x : it.x;
    if (it.center) ctx.textAlign = 'center';
    if (e.style === 'marker' && !it.center) { ctx.save(); ctx.fillStyle = sub; ctx.globalAlpha = 0.7; ctx.fillRect(x - size * 0.1, it.y, it.w + size * 0.2, size * 0.5); ctx.restore(); }
    if (e.style === 'outline') { ctx.save(); ctx.strokeStyle = sub; ctx.lineWidth = size * 0.2; ctx.lineJoin = 'round'; ctx.strokeText(it.ch, x, it.y); ctx.restore(); }
    ctx.save();
    if (e.style === 'shadow') { ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = size * 0.18; ctx.shadowOffsetY = size * 0.06; }
    ctx.fillStyle = e.color || '#4a2a38'; ctx.fillText(it.ch, x, it.y); ctx.restore();
  });
  const ex = e.style === 'label' ? 2 : e.style === 'outline' ? 0.4 : 0;
  return [bw + padX * ex, bh + padY * ex];
};

/* ---------- 写真 ---------- */
const drawPhoto = (ctx, W, e) => {
  const w = e.s * W, fr = e.frame || 'none', sq = fr === 'circle' || fr === 'heart';
  const h = sq ? w : w * (e.aspect || 1), src = filtered(e.img, e.filter);
  const pad = fr === 'white' ? w * 0.045 : fr === 'polaroid' ? w * 0.06 : 0, padB = fr === 'polaroid' ? w * 0.24 : pad;
  const bw = w + pad * 2, bh = h + pad + padB, x0 = -bw / 2, y0 = -bh / 2;
  if (fr === 'white' || fr === 'polaroid') { ctx.save(); ctx.shadowColor = 'rgba(60,20,40,.25)'; ctx.shadowBlur = w * 0.05; ctx.shadowOffsetY = w * 0.015; ctx.fillStyle = '#fff'; ctx.fillRect(x0, y0, bw, bh); ctx.restore(); }
  ctx.save();
  const ix = x0 + pad, iy = y0 + pad;
  if (fr === 'round') { rrect(ctx, ix, iy, w, h, w * 0.09); ctx.clip(); }
  else if (fr === 'circle') { ctx.beginPath(); ctx.arc(0, iy + h / 2, w / 2, 0, 7); ctx.clip(); }
  else if (fr === 'heart') { heartPath(ctx, 0, iy + h / 2 + h * 0.04, w * 1.02); ctx.clip(); }
  else { ctx.beginPath(); ctx.rect(ix, iy, w, h); ctx.clip(); }
  if (src) drawCover(ctx, src, ix, iy, w, h); else { ctx.fillStyle = '#eee'; ctx.fillRect(ix, iy, w, h); }
  ctx.restore();
  if (fr === 'polaroid' && e.cap) { ctx.fillStyle = '#4a2a38'; ctx.font = `700 ${w * 0.075}px "Caveat", "Yomogi", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(e.cap, 0, y0 + pad + h + padB / 2); }
  return [bw, bh];
};

/* ---------- ぜんぶ描く ---------- */
const drawEl = (ctx, W, H, e) => {
  ctx.save(); ctx.translate(e.x * W, e.y * H); ctx.rotate(e.r || 0);
  let b = [0, 0];
  if (e.t === 'photo') b = drawPhoto(ctx, W, e);
  else if (e.t === 'text') b = drawText(ctx, W, e);
  else if (e.t === 'stamp') { const s = e.s * W; ctx.font = `${s}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(e.k, 0, s * 0.06); b = [s * 1.15, s * 1.15]; }
  else if (e.t === 'cal') b = drawCal(ctx, W, e);
  ctx.restore();
  e._bw = b[0] / W; e._bh = b[1] / W;   // 当たり判定用(幅に対する割合)
};
const render = (ctx, W, H, d, opt = {}) => {
  ctx.save(); ctx.clearRect(0, 0, W, H); drawBg(ctx, W, H, d.bg);
  if (!opt.bgOnly) [...d.els].sort((a, b) => (a.z || 0) - (b.z || 0)).forEach(e => drawEl(ctx, W, H, e));
  ctx.restore();
};
const ensureAssets = async d => {
  const ids = [d.bg.kind === 'photo' ? d.bg.photo : null, ...d.els.filter(e => e.t === 'photo').map(e => e.img)].filter(Boolean);
  await Promise.all(ids.map(loadImg));
  const fonts = new Set([...d.els.filter(e => e.t === 'text' || e.t === 'cal').map(e => e.font || 'Zen Maru Gothic'), 'Zen Maru Gothic', 'Caveat']);
  if (document.fonts) await Promise.race([Promise.all([...fonts].map(f => document.fonts.load(`700 40px "${f}"`, 'あAa1').catch(() => null))), sleep(2500)]);
};

/* ---------- テンプレート ---------- */
const baseBg = () => ({ kind: 'solid', colors: ['#ffffff'], angle: 160, pattern: 'dot', pc: '#ffffff', scale: 1, photo: null, filter: 'none', blur: 0, dim: 0, stars: 1, moon: true });
const T = (props) => ({ id: uid(), name: '', device: 'auto', bg: { ...baseBg(), ...props.bg }, els: props.els || [], updated: Date.now() });
const tx = (o) => ({ id: uid(), t: 'text', x: 0.5, y: 0.7, s: 0.075, r: 0, z: 5, font: 'Zen Maru Gothic', color: '#4a2a38', sub: '#ffffff', style: 'plain', align: 'center', vert: false, bold: true, text: '', ...o });
const TEMPLATES = [
  { n: '白紙', f: () => T({ bg: { kind: 'solid', colors: ['#ffffff'] } }) },
  { n: 'パステル', f: () => T({ bg: { kind: 'grad', colors: ['#ffd6e5', '#d8c8ff'] }, els: [tx({ text: 'stay happy', font: 'Pacifico', color: '#ffffff', style: 'shadow', y: 0.72, s: 0.09 })] }) },
  { n: 'ドット', f: () => T({ bg: { kind: 'pattern', colors: ['#ffe1ea'], pattern: 'dot', pc: '#ffffff' } }) },
  { n: 'ギンガム', f: () => T({ bg: { kind: 'pattern', colors: ['#ffffff'], pattern: 'gingham', pc: '#ffb3cc' }, els: [{ id: uid(), t: 'stamp', k: '🎀', x: 0.5, y: 0.66, s: 0.22, r: 0, z: 4 }] }) },
  { n: '星空', f: () => T({ bg: { kind: 'sky', colors: SKIES[0].c, moon: true }, els: [tx({ text: 'Sweet dreams', font: 'Pacifico', color: '#ffffff', y: 0.78, s: 0.085 })] }) },
  { n: 'カレンダー', f: () => T({ bg: { kind: 'soft', colors: SOFTS[0] }, els: [{ id: uid(), t: 'cal', x: 0.5, y: 0.64, s: 0.78, r: 0, z: 3, style: 'card', lang: 'ja', month: 0, start: 0, color: '#4a2a38', colorful: true, marks: [], font: 'Zen Maru Gothic' }] }) },
  { n: 'ことば', f: () => T({ bg: { kind: 'solid', colors: ['#fff6e0'] }, els: [tx({ text: '今日もいい日になる', font: 'Klee One', vert: true, x: 0.72, y: 0.58, s: 0.085 })] }) },
  { n: 'ハート', f: () => T({ bg: { kind: 'pattern', colors: ['#ffd6e5'], pattern: 'heart', pc: '#ffffff', scale: 0.8 } }) },
  { n: 'ふんわり', f: () => T({ bg: { kind: 'soft', colors: SOFTS[2] } }) },
  { n: '夕焼け', f: () => T({ bg: { kind: 'sky', colors: SKIES[1].c, moon: false, stars: 0.5 } }) },
  { n: 'くも', f: () => T({ bg: { kind: 'pattern', colors: ['#c6e8ff'], pattern: 'cloud', pc: '#ffffff', scale: 1.1 } }) },
  { n: '写真から', photo: true, f: () => T({ bg: { kind: 'photo', filter: 'film' } }) },
];

/* ---------- ホーム ---------- */
const show = id => document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === id));
const renderHome = async () => {
  const list = (await DB.all('designs')).sort((a, b) => b.updated - a.updated);
  $('#grid').innerHTML = list.map(d => `<div class="card" data-id="${d.id}"><img src="${d.thumb || ''}" alt="待ち受け"><button class="more" data-more="${d.id}" aria-label="メニュー">⋯</button></div>`).join('');
  $('#empty').style.display = list.length ? 'none' : 'block';
};
$('#grid').onclick = async ev => {
  const more = ev.target.closest('[data-more]');
  if (more) {
    const d = await DB.get('designs', more.dataset.more);
    return actions('この待ち受け', [
      { n: '開く', f: () => openEditor(d) },
      { n: '複製する', f: async () => { const c = JSON.parse(JSON.stringify(d)); c.id = uid(); c.updated = Date.now(); await DB.put('designs', c); renderHome(); toast('複製しました'); } },
      { n: '削除する', danger: true, f: async () => { if (await confirmAsk('この待ち受けを削除しますか?', '削除する')) { await DB.del('designs', d.id); renderHome(); } } },
    ]);
  }
  const card = ev.target.closest('.card'); if (card) openEditor(await DB.get('designs', card.dataset.id));
};
const tplThumb = async t => {
  const d = t.f(), c = document.createElement('canvas'); c.width = 180; c.height = 320;
  if (t.photo) { const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 0, 320); g.addColorStop(0, '#cdb9a4'); g.addColorStop(1, '#8a6a55'); x.fillStyle = g; x.fillRect(0, 0, 180, 320); x.font = '64px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('🖼️', 90, 160); return c.toDataURL(); }
  render(c.getContext('2d'), 180, 320, d); return c.toDataURL();
};
let tplCache = null;
$('#newBtn').onclick = async () => {
  if (!tplCache) { await ensureAssets({ bg: baseBg(), els: [tx({ font: 'Pacifico' }), tx({ font: 'Klee One' })] }); tplCache = await Promise.all(TEMPLATES.map(tplThumb)); }
  openSheet(`<div class="sh">どれから始める?</div><div class="tpl">${TEMPLATES.map((t, i) => `<button data-a="tpl" data-v="${i}"><i style="background-image:url(${tplCache[i]})"></i>${esc(t.n)}</button>`).join('')}</div>`, {
    tpl: async v => {
      const t = TEMPLATES[+v], d = t.f(); closeSheet();
      if (t.photo) { const f = await pickFile(); if (!f) return; busy(true, '写真を読みこみ中…'); const p = await importPhoto(f); d.bg.photo = p.id; busy(false); }
      openEditor(d);
    },
  });
};
$('#hmMenu').onclick = () => actions('まちうけ', [
  { n: '待ち受けに設定するには', sub: '保存した画像を壁紙にする方法', f: howTo },
  { n: 'このアプリについて', f: () => openSheet(`<div class="sh">まちうけ</div><p class="note">写真・柄・文字・スタンプ・カレンダーで、iPhoneの待ち受けを作るアプリです。作ったものはこの端末の中だけに保存されます。インターネットに送ることはありません。</p>`, {}, true) },
]);
const howTo = () => openSheet(`<div class="sh">待ち受けに設定するには</div><p class="note" style="font-size:14px;color:var(--ink)">
1. 編集画面の「保存」を押す<br>2. 出てきたメニューで「画像を保存」を選ぶ(写真アプリに入ります)<br>3. 写真アプリでその画像を開き、左下の共有ボタン →「壁紙に設定」<br>4. ロック画面かホーム画面を選んで完了<br><br>
ロック画面とホーム画面を別々にしたいときは、「2枚まとめて保存」を使って、それぞれ設定してください。</p>`, {}, true);

/* ---------- 編集 ---------- */
const E = { d: null, sel: null, hist: [], hi: -1, guide: 'lock', W: 0, H: 0, cssW: 0, cssH: 0 };
const cv = $('#cv'), cx = cv.getContext('2d'), stage = $('#stage'), selBox = $('#sel');
const elOf = id => E.d.els.find(e => e.id === id);
const layout = () => {
  const dev = devOf(E.d), wrap = $('#stageWrap'), aw = wrap.clientWidth - 20, ah = wrap.clientHeight - 20, ar = dev.h / dev.w;
  let w = aw, h = aw * ar; if (h > ah) { h = ah; w = ah / ar; }
  E.cssW = Math.floor(w); E.cssH = Math.floor(h); stage.style.width = E.cssW + 'px'; stage.style.height = E.cssH + 'px';
  const dpr = Math.min(3, window.devicePixelRatio || 1); E.W = cv.width = Math.round(E.cssW * dpr); E.H = cv.height = Math.round(E.cssH * dpr);
  drawGuide();
};
let raf = 0;
const draw = () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; render(cx, E.W, E.H, E.d); updateSel(); }); };
const drawNow = () => { render(cx, E.W, E.H, E.d); updateSel(); };
const drawGuide = () => {
  const g = $('#guide'), W = E.cssW, H = E.cssH, box = (x, y, w, h, label, cls = '') => `<div class="g ${cls}" style="left:${x * W}px;top:${y * H}px;width:${w * W}px;height:${h * H}px">${label}</div>`;
  if (E.guide === 'lock') g.innerHTML = box(0.2, 0.065, 0.6, 0.04, '日付') + box(0.12, 0.11, 0.76, 0.12, '<span class="clk">9:41</span>') + box(0.08, 0.235, 0.84, 0.07, 'ウィジェット')
    + box(0.07, 0.875, 0.13, 0.13 * W / H * (W / W), '🔦', 'round') + box(0.8, 0.875, 0.13, 0.13 * W / H, '📷', 'round');
  else if (E.guide === 'home') { let s = ''; for (let r = 0; r < 6; r++) for (let c = 0; c < 4; c++) s += box(0.07 + c * 0.225, 0.075 + r * 0.115, 0.17, 0.17 * W / H, ''); s += box(0.04, 0.875, 0.92, 0.1, 'ドック'); g.innerHTML = s; }
  else g.innerHTML = '';
  $('#edGuide').textContent = 'ガイド: ' + ({ lock: 'ロック', home: 'ホーム', none: 'なし' }[E.guide]);
};
$('#edGuide').onclick = () => { E.guide = { lock: 'home', home: 'none', none: 'lock' }[E.guide]; drawGuide(); };

const snap = () => JSON.stringify({ ...E.d, thumb: undefined }, (k, v) => (k.startsWith('_') ? undefined : v));
const commit = () => { E.hist = E.hist.slice(0, E.hi + 1); E.hist.push(snap()); if (E.hist.length > 60) E.hist.shift(); E.hi = E.hist.length - 1; saveSoon(); };
const restore = s => { const keep = E.d.id; E.d = JSON.parse(s); E.d.id = keep; if (E.sel && !elOf(E.sel)) E.sel = null; ensureAssets(E.d).then(() => { layout(); drawNow(); setBars(); }); saveSoon(); };
$('#edUndo').onclick = () => { if (E.hi > 0) restore(E.hist[--E.hi]); };
$('#edRedo').onclick = () => { if (E.hi < E.hist.length - 1) restore(E.hist[++E.hi]); };
let saveT;
const saveSoon = () => { clearTimeout(saveT); saveT = setTimeout(saveNow, 700); };
const saveNow = async () => {
  clearTimeout(saveT); if (!E.d) return;
  const c = document.createElement('canvas'), dev = devOf(E.d); c.width = 240; c.height = Math.round(240 * dev.h / dev.w);
  render(c.getContext('2d'), c.width, c.height, E.d); render(cx, E.W, E.H, E.d);   // 当たり判定を画面の大きさに戻す
  const rec = JSON.parse(snap()); rec.updated = Date.now(); rec.thumb = c.toDataURL('image/jpeg', 0.8);
  await DB.put('designs', rec);
};
const openEditor = async d => {
  E.d = JSON.parse(JSON.stringify(d)); E.sel = null; E.hist = []; E.hi = -1;
  show('editor'); busy(true, 'ひらいています…'); await ensureAssets(E.d); busy(false);
  layout(); drawNow(); setBars(); commit();
};
$('#edBack').onclick = async () => { await saveNow(); E.d = null; closeSheet(); show('home'); renderHome(); };
window.addEventListener('resize', () => { if (E.d) { layout(); drawNow(); } });

/* 選択の枠 */
const updateSel = () => {
  const e = E.sel && elOf(E.sel);
  if (!e) { selBox.style.display = 'none'; return; }
  const w = e._bw * E.cssW, h = e._bw ? e._bh * E.cssW : 0;
  Object.assign(selBox.style, { display: 'block', width: w + 8 + 'px', height: h + 8 + 'px', left: e.x * E.cssW + 'px', top: e.y * E.cssH + 'px', transform: `translate(-50%,-50%) rotate(${e.r || 0}rad)` });
};
const select = id => { E.sel = id; updateSel(); setBars(); };
const hit = (px, py) => {   // px,py: 画面の点(CSS)
  const list = [...E.d.els].sort((a, b) => (b.z || 0) - (a.z || 0));
  for (const e of list) {
    const dx = px - e.x * E.cssW, dy = py - e.y * E.cssH, r = -(e.r || 0), lx = dx * Math.cos(r) - dy * Math.sin(r), ly = dx * Math.sin(r) + dy * Math.cos(r);
    if (Math.abs(lx) <= e._bw * E.cssW / 2 + 6 && Math.abs(ly) <= e._bh * E.cssW / 2 + 6) return e;
  }
  return null;
};

/* 指の操作: 1本で移動、2本で拡大・回転 */
const ptrs = new Map();
let g0 = null;
const local = ev => { const r = stage.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
const gesture = () => { const [a, b] = [...ptrs.values()]; return { d: Math.hypot(b.x - a.x, b.y - a.y), a: Math.atan2(b.y - a.y, b.x - a.x) }; };
stage.addEventListener('pointerdown', ev => {
  if (ev.target.closest('#sel i')) return;
  stage.setPointerCapture(ev.pointerId); ptrs.set(ev.pointerId, local(ev));
  if (ptrs.size === 1) {
    const p = local(ev), e = hit(p.x, p.y);
    if (e) { if (E.sel !== e.id) select(e.id); g0 = { kind: 'move', p, x: e.x, y: e.y, moved: false }; }
    else { if (E.sel) select(null); g0 = null; }
  } else if (ptrs.size === 2 && E.sel) { const e = elOf(E.sel), g = gesture(); g0 = { kind: 'pinch', d: g.d, a: g.a, s: e.s, r: e.r || 0, moved: false }; }
});
stage.addEventListener('pointermove', ev => {
  if (!ptrs.has(ev.pointerId)) return; ptrs.set(ev.pointerId, local(ev));
  const e = E.sel && elOf(E.sel); if (!e || !g0) return;
  if (g0.kind === 'move' && ptrs.size === 1) {
    const p = local(ev), dx = p.x - g0.p.x, dy = p.y - g0.p.y; if (Math.hypot(dx, dy) > 3) g0.moved = true;
    let nx = g0.x + dx / E.cssW; if (Math.abs(nx - 0.5) < 0.012) nx = 0.5;
    e.x = nx; e.y = g0.y + dy / E.cssH; draw();
  } else if (g0.kind === 'pinch' && ptrs.size === 2) {
    const g = gesture(); e.s = clamp(g0.s * g.d / g0.d, 0.02, 3); let r = g0.r + g.a - g0.a; if (Math.abs(r) < 0.05) r = 0; e.r = r; g0.moved = true; draw();
  }
});
const ptrEnd = ev => {
  if (!ptrs.has(ev.pointerId)) return; ptrs.delete(ev.pointerId);
  if (g0 && g0.moved && ptrs.size === 0) commit();
  if (ptrs.size === 0) g0 = null;
  else if (ptrs.size === 1 && E.sel) { const e = elOf(E.sel), p = [...ptrs.values()][0]; if (g0 && g0.moved) commit(); g0 = { kind: 'move', p, x: e.x, y: e.y, moved: false }; }
};
stage.addEventListener('pointerup', ptrEnd); stage.addEventListener('pointercancel', ptrEnd);
// 右下の丸: 1本指で大きさと向き
$('#hRs').addEventListener('pointerdown', ev => {
  ev.stopPropagation(); const e = elOf(E.sel); if (!e) return;
  const h = $('#hRs'); h.setPointerCapture(ev.pointerId);
  const r = stage.getBoundingClientRect(), c = { x: r.left + e.x * E.cssW, y: r.top + e.y * E.cssH }, d0 = Math.hypot(ev.clientX - c.x, ev.clientY - c.y), a0 = Math.atan2(ev.clientY - c.y, ev.clientX - c.x), s0 = e.s, r0 = e.r || 0;
  const mv = m => { const d = Math.hypot(m.clientX - c.x, m.clientY - c.y), a = Math.atan2(m.clientY - c.y, m.clientX - c.x); e.s = clamp(s0 * d / Math.max(1, d0), 0.02, 3); let rr = r0 + a - a0; if (Math.abs(rr) < 0.05) rr = 0; e.r = rr; draw(); };
  const up = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); commit(); };
  h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
});
$('#hDel').addEventListener('pointerdown', ev => { ev.stopPropagation(); delSel(); });
const delSel = () => { if (!E.sel) return; E.d.els = E.d.els.filter(e => e.id !== E.sel); E.sel = null; drawNow(); setBars(); commit(); };

/* 選んだものの操作バー */
const maxZ = () => Math.max(0, ...E.d.els.map(e => e.z || 0));
const setBars = () => {
  const e = E.sel && elOf(E.sel), bar = $('#selBar');
  if (!e) { bar.style.display = 'none'; return; }
  const own = { photo: [['photoEdit', 'フィルター・フレーム'], ['photoSwap', '写真を変える']], text: [['textEdit', '文字を直す']], stamp: [['stampSwap', 'ほかのスタンプ']], cal: [['calEdit', 'カレンダーの設定']] }[e.t] || [];
  const list = [...own, ['front', '前へ'], ['back', 'うしろへ'], ['dup', '複製'], ['straight', 'まっすぐ'], ['center', '真ん中'], ['del', '削除'], ['none', '選択をやめる']];
  bar.innerHTML = list.map(([k, n]) => `<button data-b="${k}">${n}</button>`).join(''); bar.style.display = 'flex';
};
$('#selBar').onclick = ev => {
  const b = ev.target.closest('[data-b]'); if (!b) return; const e = elOf(E.sel); if (!e) return;
  const k = b.dataset.b;
  if (k === 'front') { e.z = maxZ() + 1; drawNow(); commit(); }
  else if (k === 'back') { e.z = Math.min(0, ...E.d.els.map(x => x.z || 0)) - 1; drawNow(); commit(); }
  else if (k === 'dup') { const c = JSON.parse(JSON.stringify(e)); c.id = uid(); c.x = clamp(e.x + 0.04, 0, 1); c.y = clamp(e.y + 0.03, 0, 1); c.z = maxZ() + 1; E.d.els.push(c); select(c.id); drawNow(); commit(); }
  else if (k === 'straight') { e.r = 0; drawNow(); commit(); }
  else if (k === 'center') { e.x = 0.5; drawNow(); commit(); }
  else if (k === 'del') delSel();
  else if (k === 'none') select(null);
  else if (k === 'photoEdit') photoSheet(e);
  else if (k === 'photoSwap') swapPhoto(e);
  else if (k === 'textEdit') textSheet(e);
  else if (k === 'stampSwap') stampSheet(e);
  else if (k === 'calEdit') calSheet(e);
};
const addEl = e => { e.id = uid(); e.z = maxZ() + 1; E.d.els.push(e); E.sel = e.id; drawNow(); setBars(); commit(); };

/* ---------- 道具のシート ---------- */
$('#tools').onclick = ev => { const b = ev.target.closest('[data-t]'); if (!b) return; ({ bg: bgSheet, photo: addPhoto, text: () => textSheet(null), stamp: () => stampSheet(null), cal: () => { const c = E.d.els.find(e => e.t === 'cal'); calSheet(c || null); }, size: sizeSheet })[b.dataset.t](); };

/* 背景 */
const bgThumb = (bg, w = 62, h = 62) => { const c = document.createElement('canvas'); c.width = w * 2; c.height = h * 2; drawBg(c.getContext('2d'), c.width, c.height, { ...baseBg(), ...bg }); return c.toDataURL(); };
const bgSheet = () => {
  const bg = E.d.bg, set = (o, keep) => { Object.assign(bg, o); drawNow(); if (!keep) commit(); refillSheet(html()); };
  const kinds = [['solid', '単色'], ['grad', 'グラデ'], ['soft', 'ふんわり'], ['pattern', '柄'], ['sky', '星空'], ['photo', '写真']];
  const html = () => {
    let s = `<div class="sh">背景</div><div class="hs">${chips('kind', kinds, bg.kind)}</div>`;
    if (bg.kind === 'solid') s += `<div class="lab">色</div><div class="row">${swatches('c0', bg.colors[0])}</div>`;
    if (bg.kind === 'grad') s += `<div class="lab">組み合わせ</div><div class="hs">${GRADS.map((g, i) => `<button class="tile" data-a="grad" data-v="${i}" style="background:linear-gradient(160deg,${g[0]},${g[1]})"></button>`).join('')}</div>
      <div class="lab">上の色</div><div class="row">${swatches('c0', bg.colors[0])}</div><div class="lab">下の色</div><div class="row">${swatches('c1', bg.colors[1])}</div>
      <div class="lab">向き</div><input type="range" min="0" max="360" value="${bg.angle ?? 160}" data-i="angle">`;
    if (bg.kind === 'soft') s += `<div class="lab">組み合わせ</div><div class="hs">${SOFTS.map((g, i) => `<button class="tile" data-a="soft" data-v="${i}" style="background-image:url(${bgThumb({ kind: 'soft', colors: g })})"></button>`).join('')}</div>
      <div class="lab">地の色</div><div class="row">${swatches('c0', bg.colors[0])}</div><div class="lab">ふんわり色1</div><div class="row">${swatches('c1', bg.colors[1])}</div><div class="lab">ふんわり色2</div><div class="row">${swatches('c2', bg.colors[2])}</div>`;
    if (bg.kind === 'pattern') s += `<div class="lab">柄</div><div class="hs">${PATTERNS.map(([k, n]) => `<button class="tile ${bg.pattern === k ? 'on' : ''}" data-a="pat" data-v="${k}" style="background-image:url(${bgThumb({ kind: 'pattern', pattern: k, colors: [bg.colors[0]], pc: bg.pc, scale: 1.6 })})" aria-label="${n}"></button>`).join('')}</div>
      <div class="lab">地の色</div><div class="row">${swatches('c0', bg.colors[0])}</div><div class="lab">柄の色</div><div class="row">${swatches('pc', bg.pc)}</div>
      <div class="lab">柄の大きさ</div><input type="range" min="40" max="250" value="${Math.round((bg.scale || 1) * 100)}" data-i="scale">`;
    if (bg.kind === 'sky') s += `<div class="lab">空の色</div><div class="hs">${SKIES.map((k, i) => `<button class="tile" data-a="sky" data-v="${i}" style="background:linear-gradient(${k.c.join(',')})"></button>`).join('')}</div>
      <div class="lab">星の数</div><input type="range" min="0" max="250" value="${Math.round((bg.stars ?? 1) * 100)}" data-i="stars">
      <div class="lab">月</div><div class="row">${chips('moon', [['1', 'あり'], ['0', 'なし']], bg.moon ? '1' : '0')}</div>`;
    if (bg.kind === 'photo') s += `<button class="btn" data-a="pick">${bg.photo ? '写真を変える' : '写真を選ぶ'}</button>
      <div class="lab">色</div><div class="hs">${chips('filter', FILTERS, bg.filter || 'none')}</div>
      <div class="lab">ぼかし</div><input type="range" min="0" max="100" value="${Math.round((bg.blur || 0) * 100)}" data-i="blur">
      <div class="lab">明るさ (左: 明るく ／ 右: 暗く)</div><input type="range" min="-100" max="100" value="${Math.round((bg.dim || 0) * 100)}" data-i="dim">`;
    return s;
  };
  const color = i => v => { const c = [...bg.colors]; c[i] = v; set({ colors: c }); };
  let bgT;
  const live = (k, f) => v => { bg[k] = f(+v); draw(); clearTimeout(bgT); bgT = setTimeout(commit, 400); };
  openSheet(html(), {
    kind: async v => {
      if (v === 'photo' && !bg.photo) { const f = await pickFile(); if (!f) return; busy(true, '写真を読みこみ中…'); const p = await importPhoto(f); busy(false); return set({ kind: 'photo', photo: p.id }); }
      const fill = { solid: bg.colors.slice(0, 1), grad: bg.colors.length >= 2 && bg.kind !== 'sky' ? bg.colors.slice(0, 2) : GRADS[0], soft: SOFTS[0], pattern: [bg.kind === 'solid' ? bg.colors[0] : '#ffe1ea'], sky: SKIES[0].c, photo: bg.colors }[v];
      set({ kind: v, colors: [...fill] });
    },
    c0: color(0), c1: color(1), c2: color(2),
    grad: v => set({ colors: [...GRADS[+v]] }), soft: v => set({ colors: [...SOFTS[+v]] }), sky: v => set({ colors: [...SKIES[+v].c] }),
    pat: v => set({ pattern: v }), pc: v => set({ pc: v }), moon: v => set({ moon: v === '1' }), filter: v => set({ filter: v }),
    pick: async () => { const f = await pickFile(); if (!f) return; busy(true, '写真を読みこみ中…'); const p = await importPhoto(f); busy(false); set({ photo: p.id }); },
    angle: live('angle', v => v), scale: live('scale', v => v / 100), stars: live('stars', v => v / 100), dim: live('dim', v => v / 100),
    blur: v => { bg.blur = v / 100; clearTimeout(bgT); bgT = setTimeout(() => { drawNow(); commit(); }, 120); },
  }, true);
};
// input type=color は「input」で何度も来るので、まとめて受ける
sheetIn.addEventListener('change', ev => { const b = ev.target.closest('input[type=color]'); if (b && sheetH[b.dataset.i]) sheetH[b.dataset.i](b.value, b); });
sheetIn.addEventListener('input', ev => { if (ev.target.type === 'color') ev.stopImmediatePropagation(); }, true);

/* 写真 */
const addPhoto = async () => {
  const f = await pickFile(); if (!f) return;
  busy(true, '写真を読みこみ中…'); const p = await importPhoto(f); busy(false);
  addEl({ t: 'photo', img: p.id, aspect: p.h / p.w, x: 0.5, y: 0.55, s: 0.62, r: -0.04, frame: 'white', filter: 'none' });
  photoSheet(elOf(E.sel));
};
const swapPhoto = async e => { const f = await pickFile(); if (!f) return; busy(true, '写真を読みこみ中…'); const p = await importPhoto(f); busy(false); e.img = p.id; e.aspect = p.h / p.w; drawNow(); commit(); };
const photoSheet = e => {
  const html = () => `<div class="sh">写真</div><div class="lab">色</div><div class="hs">${chips('filter', FILTERS, e.filter || 'none')}</div>
    <div class="lab">フレーム</div><div class="hs">${chips('frame', FRAMES, e.frame || 'none')}</div>
    ${e.frame === 'polaroid' ? `<div class="lab">下のひとこと</div><input type="text" value="${esc(e.cap || '')}" placeholder="たとえば 2026.12.17" data-i="cap">` : ''}
    <p class="note">写真は指で動かせます。2本指で大きさと向きを変えられます。</p>`;
  let t;
  openSheet(html(), {
    filter: v => { e.filter = v; drawNow(); commit(); refillSheet(html()); },
    frame: v => { e.frame = v; drawNow(); commit(); refillSheet(html()); },
    cap: v => { e.cap = v; draw(); clearTimeout(t); t = setTimeout(commit, 500); },
  }, true);
};

/* 文字 */
const textSheet = e0 => {
  const editing = !!e0, e = e0 || tx({ text: '', x: 0.5, y: 0.4, color: E.d.bg.kind === 'sky' ? '#ffffff' : '#4a2a38' });
  let t;
  const html = () => `<div class="sh">${editing ? '文字を直す' : '文字を入れる'}</div>
    <textarea data-i="text" placeholder="ここに入力(改行もできます)">${esc(e.text)}</textarea>
    <div class="lab">ことばの例</div><div class="hs">${WORDS.map(w => `<button class="chip" data-a="word" data-v="${esc(w)}">${esc(w)}</button>`).join('')}</div>
    <div class="lab">書体</div><div class="hs">${FONTS.map(([f, n]) => `<button class="chip fontchip ${e.font === f ? 'on' : ''}" data-a="font" data-v="${f}" style="font-family:'${f}'">${n}</button>`).join('')}</div>
    <div class="lab">色</div><div class="row">${swatches('color', e.color)}</div>
    <div class="lab">かざり</div><div class="hs">${chips('style', TSTYLES, e.style)}</div>
    ${e.style !== 'plain' && e.style !== 'shadow' ? `<div class="lab">かざりの色</div><div class="row">${swatches('sub', e.sub)}</div>` : ''}
    <div class="lab">ならべかた</div><div class="hs">${chips('vert', [['0', '横書き'], ['1', '縦書き']], e.vert ? '1' : '0')}${e.vert ? '' : chips('align', [['left', '左'], ['center', '中央'], ['right', '右']], e.align)}${chips('bold', [['1', '太字'], ['0', 'ふつう']], e.bold === false ? '0' : '1')}</div>
    ${editing ? '<button class="btn" data-a="done">できた</button>' : '<button class="btn" data-a="add">入れる</button>'}`;
  const upd = (k, v, re = true) => { e[k] = v; if (editing) { drawNow(); clearTimeout(t); t = setTimeout(commit, 400); } if (re) refillSheet(html()); };
  openSheet(html(), {
    text: v => upd('text', v, false), word: v => { upd('text', v); },
    font: v => upd('font', v), color: v => upd('color', v), sub: v => upd('sub', v), style: v => upd('style', v),
    vert: v => upd('vert', v === '1'), align: v => upd('align', v), bold: v => upd('bold', v === '1'),
    add: async () => { if (!e.text.trim()) return toast('文字を入力してください'); closeSheet(); await ensureAssets({ bg: {}, els: [e] }); addEl(e); },
    done: () => { closeSheet(); commit(); },
  });
  if (editing) ensureAssets({ bg: {}, els: [e] }).then(drawNow);
};

/* スタンプ */
let stampTab = 'かわいい';
const stampSheet = e0 => {
  const html = () => `<div class="sh">スタンプ</div><div class="hs">${Object.keys(STAMPS).map(k => `<button class="chip ${k === stampTab ? 'on' : ''}" data-a="tab" data-v="${k}">${k}</button>`).join('')}</div>
    <div class="stamps" style="margin-top:10px">${STAMPS[stampTab].split(' ').map(s => `<button data-a="put" data-v="${s}">${s}</button>`).join('')}</div>
    <p class="note">${e0 ? 'えらんだスタンプと入れかえます。' : 'タップすると真ん中に置きます。'}</p>`;
  openSheet(html(), {
    tab: v => { stampTab = v; refillSheet(html()); },
    put: v => { if (e0) { e0.k = v; drawNow(); commit(); closeSheet(); } else { closeSheet(); addEl({ t: 'stamp', k: v, x: 0.5 + (Math.random() - 0.5) * 0.2, y: 0.5 + (Math.random() - 0.5) * 0.15, s: 0.16, r: (Math.random() - 0.5) * 0.4 }); } },
  }, true);
};

/* カレンダー */
const calSheet = e0 => {
  const editing = !!e0, e = e0 || { t: 'cal', x: 0.5, y: 0.62, s: 0.78, r: 0, style: 'card', lang: 'ja', month: 0, start: 0, color: E.d.bg.kind === 'sky' ? '#ffffff' : '#4a2a38', colorful: true, marks: [], font: 'Zen Maru Gothic', cardColor: E.d.bg.kind === 'sky' ? 'rgba(20,20,50,.45)' : 'rgba(255,255,255,.78)' };
  const html = () => {
    const I = calInfo(e), marks = new Set(e.marks || []);
    let g = ''; for (let i = 0; i < I.first; i++) g += '<span></span>';
    for (let dd = 1; dd <= I.days; dd++) g += `<button class="chip ${marks.has(dd) ? 'on' : ''}" style="height:34px;padding:0" data-a="mark" data-v="${dd}">${dd}</button>`;
    return `<div class="sh">カレンダー</div>
    <div class="lab">見た目</div><div class="hs">${chips('style', [['card', 'カード'], ['plain', 'そのまま'], ['mini', 'ちいさめ']], e.style)}</div>
    <div class="lab">月</div><div class="hs">${chips('month', [['0', '今月'], ['1', '来月']], String(e.month || 0))}</div>
    <div class="lab">ことば・週のはじめ</div><div class="hs">${chips('lang', [['ja', '日本語'], ['en', 'English']], e.lang)}${chips('start', [['0', '日曜から'], ['1', '月曜から']], String(e.start || 0))}${chips('colorful', [['1', '土日に色'], ['0', '色なし']], e.colorful === false ? '0' : '1')}</div>
    <div class="lab">文字の色</div><div class="row">${swatches('color', e.color)}</div>
    ${e.style === 'card' ? `<div class="lab">カードの色</div><div class="hs">${[['rgba(255,255,255,.78)', '白'], ['rgba(255,240,245,.85)', 'ピンク'], ['rgba(20,20,50,.45)', '暗め'], ['rgba(255,255,255,.35)', 'うすく']].map(([c, n]) => `<button class="chip ${e.cardColor === c ? 'on' : ''}" data-a="card" data-v="${c}">${n}</button>`).join('')}</div>` : ''}
    <div class="lab">記念日にハート (日付をタップ)</div><div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px">${g}</div>
    ${editing ? '<button class="btn" data-a="done">できた</button>' : '<button class="btn" data-a="add">入れる</button>'}`;
  };
  const upd = (k, v) => { e[k] = v; if (editing) { drawNow(); commit(); } refillSheet(html()); };
  openSheet(html(), {
    style: v => upd('style', v), month: v => upd('month', +v), lang: v => upd('lang', v), start: v => upd('start', +v), colorful: v => upd('colorful', v === '1'),
    color: v => upd('color', v), card: v => upd('cardColor', v),
    mark: v => { const m = new Set(e.marks || []); m.has(+v) ? m.delete(+v) : m.add(+v); upd('marks', [...m]); },
    add: () => { closeSheet(); addEl(e); }, done: closeSheet,
  }, true);
};

/* 機種 */
const sizeSheet = () => openSheet(`<div class="sh">機種(画像の大きさ)</div><div class="list">${DEVICES.map(d => `<button data-a="dev" data-v="${d.k}">${E.d.device === d.k ? '✓ ' : ''}${esc(d.n)}<small>${d.w} × ${d.h}</small></button>`).join('')}</div>
  <p class="note">「この端末に合わせる」がおすすめです。ほかのiPhone用に作るときは、その機種を選んでください。</p>`, {
  dev: v => { E.d.device = v; closeSheet(); layout(); drawNow(); commit(); },
});

/* ---------- 保存 ---------- */
const makeImage = async (d, mode = 'lock') => {
  const dev = devOf(d), c = document.createElement('canvas'); c.width = dev.w; c.height = dev.h;
  await ensureAssets(d); const ctx = c.getContext('2d');
  if (mode === 'homeBlur') { render(ctx, dev.w, dev.h, d); const b = blurred(c, 0.5, dev.w, dev.h); ctx.clearRect(0, 0, dev.w, dev.h); ctx.drawImage(b, 0, 0, dev.w, dev.h); ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.fillRect(0, 0, dev.w, dev.h); }
  else render(ctx, dev.w, dev.h, d, { bgOnly: mode === 'homeBg' });
  render(cx, E.W, E.H, E.d);   // 当たり判定を画面の大きさに戻す
  const photo = d.bg.kind === 'photo' || d.els.some(e => e.t === 'photo');
  const type = photo ? 'image/jpeg' : 'image/png', blob = await new Promise(r => c.toBlob(r, type, 0.95));
  return new File([blob], `machiuke-${mode}-${Date.now().toString(36)}.${photo ? 'jpg' : 'png'}`, { type });
};
const shareFiles = async files => {
  if (navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files }); toast('「画像を保存」を選ぶと写真に入ります'); return; }
    catch (err) { if (err && err.name === 'AbortError') return; }
  }
  files.forEach(f => { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); });
  toast('画像を保存しました');
};
let homeMode = 'homeBlur';
$('#edSave').onclick = () => {
  select(null); saveNow();
  const html = () => `<div class="sh">保存</div>
    <button class="btn" data-a="lock">ロック画面用を保存</button>
    <div class="lab">ホーム画面用は、アイコンが見やすいように</div><div class="hs">${chips('hm', [['homeBlur', 'ぼかす'], ['homeBg', '背景だけ'], ['lock', 'そのまま']], homeMode)}</div>
    <button class="btn sub" data-a="home">ホーム画面用を保存</button>
    <button class="btn sub" data-a="both">2枚まとめて保存</button>
    <p class="note">保存したら、写真アプリで画像を開き「壁紙に設定」を選んでください。<a href="#" data-a="how" style="color:var(--accent)">くわしく</a></p>`;
  const go = async modes => { busy(true, '画像をつくっています…'); try { const files = []; for (const m of modes) files.push(await makeImage(E.d, m)); busy(false); await shareFiles(files); } catch (err) { busy(false); toast('うまく保存できませんでした'); console.error(err); } };
  openSheet(html(), {
    lock: () => go(['lock']), home: () => go([homeMode]), both: () => go(['lock', homeMode]),
    hm: v => { homeMode = v; refillSheet(html()); }, how: howTo,
  }, true);
};

/* ---------- はじまり ---------- */
renderHome();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
