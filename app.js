'use strict';
/* フォトアトリエ — 写真を重ねる・切り抜く・直すアプリ */
const $ = s => document.querySelector(s);
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MAXSIDE = 2400;   // 読みこむ写真のいちばん長い辺

/* ---------- 保存場所 ---------- */
const DB = {
  db: null,
  open() {
    if (this.db) return Promise.resolve(this.db);
    return new Promise((ok, ng) => {
      const r = indexedDB.open('shashin-kobo', 3);
      r.onupgradeneeded = () => { const db = r.result; for (const n of ['projects', 'blobs', 'stickers', 'seals']) if (!db.objectStoreNames.contains(n)) db.createObjectStore(n, { keyPath: 'id' }); };
      r.onsuccess = () => { this.db = r.result; ok(this.db); };
      r.onerror = () => ng(r.error);
    });
  },
  async tx(store, mode, fn) { const db = await this.open(); return new Promise((ok, ng) => { const t = db.transaction(store, mode), r = fn(t.objectStore(store)); t.oncomplete = () => ok(r && r.result); t.onerror = () => ng(t.error); }); },
  put(s, v) { return this.tx(s, 'readwrite', o => o.put(v)); },
  get(s, id) { return this.tx(s, 'readonly', o => o.get(id)); },
  all(s) { return this.tx(s, 'readonly', o => o.getAll()); },
  del(s, id) { return this.tx(s, 'readwrite', o => o.delete(id)); },
};

/* ---------- 道具 ---------- */
const toastEl = $('#toast'); let toastT;
const toast = m => { toastEl.textContent = m; toastEl.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), 2600); };
const busy = (on, m) => { $('#busyMsg').innerHTML = m || 'しています…'; $('#busy').classList.toggle('on', !!on); };
const hintEl = $('#hint'); let hintT;
const hint = m => { hintEl.textContent = m; hintEl.classList.add('on'); clearTimeout(hintT); hintT = setTimeout(() => hintEl.classList.remove('on'), 2400); };
const pickFiles = (multi = true) => new Promise(ok => { const f = $('#file'); f.multiple = multi; f.value = ''; f.onchange = () => ok([...f.files]); f.click(); });
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const copyCanvas = src => { const c = mk(src.width, src.height); c.getContext('2d').drawImage(src, 0, 0); return c; };
const toBlob = (c, type = 'image/png', q = 0.95) => new Promise(r => c.toBlob(r, type, q));
const blobToCanvas = async blob => { const url = URL.createObjectURL(blob), im = new Image(); im.src = url; await im.decode(); const c = mk(im.naturalWidth, im.naturalHeight); c.getContext('2d').drawImage(im, 0, 0); URL.revokeObjectURL(url); return c; };
// ぼかし: 縮めてから広げる(どの端末でも動く)
const blurCanvas = (src, k) => {   // k: 0〜1 (大きいほど強い)
  const f = Math.max(0.01, 1 / (1 + k * 40)), a = mk(src.width * f, src.height * f), ax = a.getContext('2d');
  ax.imageSmoothingQuality = 'high'; ax.drawImage(src, 0, 0, a.width, a.height);
  const b = mk(src.width, src.height), bx = b.getContext('2d'); bx.imageSmoothingQuality = 'high'; bx.drawImage(a, 0, 0, b.width, b.height); return b;
};

/* シート */
const sheet = $('#sheet'), sheetIn = $('#sheetIn'), shade = $('#shade');
let sheetH = {}, sheetClose = null;
const openSheet = (html, handlers = {}, opt = {}) => {
  if (opt.light && typeof S !== 'undefined' && ['cut', 'fix', 'beauty'].includes(S.mode)) html = tgRow('data-tgs') + (S.mode === 'fix' && AREA_SUBS.includes(S.lastSub) ? areaRow() : '') + html;   // 直す写真をえらぶ
  sheetIn.innerHTML = html; sheetH = handlers; sheetClose = opt.onClose || null;
  sheet.classList.toggle('light', !!opt.light); shade.classList.toggle('clear', !!opt.light);
  sheet.classList.add('on'); shade.classList.add('on');
};
const refill = html => { const y = sheetIn.scrollTop; sheetIn.innerHTML = html; sheetIn.scrollTop = y; };
const closeSheet = () => { sheet.classList.remove('on'); shade.classList.remove('on'); sheetH = {}; const f = sheetClose; sheetClose = null; if (f) f(); };
shade.onclick = closeSheet;
const tgRow = attr => { if (typeof P === 'undefined' || !P) return ''; const imgs = [...P.layers].reverse().filter(l => l.t === 'img' && l.vis); return imgs.length > 1 ? `<div class="pens tg"><span>直すもの</span>${imgs.map(l => `<button ${attr}="${l.id}" class="${l.id === S.sel ? 'on' : ''}">${esc(l.draw ? (l.name || 'お絵かき') : (l.name || '写真'))}</button>`).join('')}</div>` : ''; };
const AREA_SUBS = ['adjust', 'filter', 'hsl'];
const areaRow = () => { const L = selL(); if (!L || L.t !== 'img') return ''; const k = (RT.get(L.id) || {}).area ? (L.areaKind || 'pick') : 'all';
  return `<div class="pens tg area"><span>かける所</span>${[['all', '全体'], ['person', '人'], ['bg', '人以外'], ['pick', 'えらぶ']].map(([v, n]) => `<button data-area="${v}" class="${(v === 'bg' ? k === 'person' && L.areaInv : v === 'person' ? k === 'person' && !L.areaInv : v === k && !(v === 'pick' && L.areaInv)) ? 'on' : ''}">${n}</button>`).join('')}${k === 'pick' ? `<button data-area="inv" class="${L.areaInv ? 'on' : ''}">その他</button>` : ''}</div>`; };
const setArea = (L, m, kind, inv = false) => { const rt = RT.get(L.id); rt.area = m; rt.areaSaved = false; L.areaKind = m ? kind : null; L.areaInv = inv; touch(L, true); paint(); commit(); };
const reopenSub = k => { const sb = $('#sub').querySelector(`[data-s="${k}"]`); if (sb) setTimeout(() => sb.click(), 0); };
sheetIn.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-area]'); if (!b) return;
  const L = selL(), v = b.dataset.area, k = S.lastSub; if (!L) return;
  if (v === 'all') { setArea(L, null); closeSheet(); toast('写真全体に修正をかけます'); return reopenSub(k); }
  if (v === 'inv') { L.areaInv = !L.areaInv; touch(L, true); paint(); commit(); closeSheet(); return reopenSub(k); }
  if (v === 'pick') { closeSheet(); S.areaFor = k; S.sub = 'areapick'; S.pick = null; showOpts(); paint(); return hint('修正したい人や物をタップしてください'); }
  const pre = RT.get(L.id).area && L.areaKind === 'person' ? RT.get(L.id).area : null;
  let m = pre;
  if (!m) { busy(true, '人を探しています…<br>(はじめては少し時間がかかります)'); try { m = await personMask(L); } catch (e) { console.error(e); } busy(false); }
  if (!m) return toast('人が見つかりませんでした。「えらぶ」でタップしてみてください');
  setArea(L, m, 'person', v === 'bg'); closeSheet(); toast(v === 'bg' ? '人以外にだけ修正をかけます' : '人にだけ修正をかけます'); reopenSub(k);
});
const pickTarget = id => { S.sel = id; S.tgPicked = id; S.pick = null; const l = selL(); toast(`「${l.name || '写真'}」を直します`); };
sheetIn.addEventListener('click', ev => { const t = ev.target.closest('[data-tgs]'); if (t) { const k = S.lastSub || S.sub; pickTarget(t.dataset.tgs); closeSheet(); paint(); const sb = $('#sub').querySelector(`[data-s="${k}"]`); if (sb) setTimeout(() => sb.click(), 0); return; } });
sheetIn.addEventListener('click', ev => { const b = ev.target.closest('[data-a]'); if (b && sheetH[b.dataset.a]) sheetH[b.dataset.a](b.dataset.v, b); });
sheetIn.addEventListener('input', ev => { const b = ev.target.closest('[data-i]'); if (!b || b.type === 'color') return; const o = b.parentElement.querySelector('output'); if (o) o.textContent = b.value; if (sheetH[b.dataset.i]) sheetH[b.dataset.i](b.value, b); });
sheetIn.addEventListener('change', ev => { const b = ev.target.closest('[data-i]'); if (!b) return; if (b.type === 'color' && sheetH[b.dataset.i]) sheetH[b.dataset.i](b.value, b); else if (sheetH[b.dataset.i + 'End']) sheetH[b.dataset.i + 'End'](b.value, b); });
const actions = (title, list) => openSheet(`<div class="sh">${esc(title)}</div><div class="list">${list.map((x, i) => `<button data-a="act" data-v="${i}" class="${x.danger ? 'danger' : ''}">${esc(x.n)}${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</button>`).join('')}</div>`, { act: v => { closeSheet(); list[+v].f(); } });
const confirmAsk = (title, yes) => new Promise(ok => openSheet(`<div class="sh">${esc(title)}</div><button class="btn" data-a="y">${esc(yes)}</button><button class="btn sub" data-a="n">やめる</button>`, { y: () => { closeSheet(); ok(true); }, n: () => { closeSheet(); ok(false); } }));
const chips = (act, list, cur) => list.map(([k, n]) => `<button class="chip ${String(k) === String(cur) ? 'on' : ''}" data-a="${act}" data-v="${k}">${esc(n)}</button>`).join('');
const COLORS = ['#ffffff', '#000000', '#2b2a33', '#7d7a86', '#e8547f', '#ff8fb0', '#ff9a5c', '#ffd36e', '#9fdcb8', '#3fae7a', '#8cbcff', '#3d6df2', '#b39cff', '#8a6a55'];
const swatches = (act, cur) => COLORS.map(c => `<button class="sw ${c === cur ? 'on' : ''}" style="background:${c}" data-a="${act}" data-v="${c}" aria-label="${c}"></button>`).join('') + `<label class="sw pick" aria-label="ほかの色"><input type="color" value="${/^#[0-9a-f]{6}$/i.test(cur) ? cur : '#ff8fb0'}" data-i="${act}"></label>`;
const slider = (key, label, v, min = -100, max = 100) => `<div class="sl"><span>${label}</span><input type="range" min="${min}" max="${max}" value="${v}" data-i="${key}"><output>${v}</output></div>`;

/* ---------- 色の調整 ---------- */
const ADJ0 = { exposure: 0, contrast: 0, highlights: 0, shadows: 0, saturation: 0, warmth: 0, tint: 0, sharp: 0, vignette: 0, blur: 0, filter: 'none' };
const ADJS = [['exposure', '明るさ'], ['contrast', 'コントラスト'], ['highlights', 'ハイライト'], ['shadows', 'シャドウ'], ['saturation', 'あざやかさ'], ['warmth', '色温度'], ['tint', '色かぶり'], ['sharp', 'シャープ', 0], ['vignette', '周辺を暗く', 0], ['blur', '全体ぼかし', 0]];
const FILTERS = [['none', 'なし'], ['film', 'フィルム'], ['fade', 'ふんわり'], ['warm', 'あたたか'], ['cool', 'すずしげ'], ['pink', 'ピンク'], ['vivid', 'くっきり'], ['mono', 'モノクロ'], ['sepia', 'セピア'], ['retro', 'レトロ']];
const neutral = a => !a || (!a.hsl && Object.keys(ADJ0).every(k => k === 'filter' ? (a.filter || 'none') === 'none' : !a[k]));
const applyAdj = (src, a) => {
  let base = src;
  if (a.blur > 0) base = blurCanvas(src, a.blur / 100 * 0.5);
  const c = copyCanvas(base), x = c.getContext('2d'), W = c.width, H = c.height, D = x.getImageData(0, 0, W, H), p = D.data;
  let bl = null; if (a.sharp > 0) bl = blurCanvas(base, 0.04).getContext('2d').getImageData(0, 0, W, H).data;
  const ex = a.exposure / 100, ct = 1 + a.contrast / 100, hi = a.highlights / 100, sh = a.shadows / 100, sat = 1 + a.saturation / 100, wm = a.warmth / 100, tn = a.tint / 100, sp = a.sharp / 100 * 1.5, vg = a.vignette / 100, f = a.filter || 'none';
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0, n = 0; i < p.length; i += 4, n++) {
    let r = p[i], g = p[i + 1], b = p[i + 2];
    if (bl) { r += (r - bl[i]) * sp; g += (g - bl[i + 1]) * sp; b += (b - bl[i + 2]) * sp; }
    if (ex) { const m = ex > 0 ? 1 + ex * 0.9 : 1 + ex * 0.7; r *= m; g *= m; b *= m; }
    let l = 0.3 * r + 0.59 * g + 0.11 * b;
    if (hi && l > 128) { const k = hi * (l - 128) / 127 * 55; r += k; g += k; b += k; }
    if (sh && l < 128) { const k = sh * (128 - l) / 128 * 55; r += k; g += k; b += k; }
    if (ct !== 1) { r = (r - 128) * ct + 128; g = (g - 128) * ct + 128; b = (b - 128) * ct + 128; }
    if (sat !== 1) { l = 0.3 * r + 0.59 * g + 0.11 * b; r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat; }
    if (wm) { r += wm * 28; b -= wm * 28; }
    if (tn) { g -= tn * 24; r += tn * 6; b += tn * 6; }
    if (a.hsl) [r, g, b] = hslAdj(r, g, b, a.hsl);   // 色ごとの調整
    if (f !== 'none') {
      l = 0.3 * r + 0.59 * g + 0.11 * b;
      if (f === 'mono') r = g = b = (l - 128) * 1.1 + 128;
      else if (f === 'sepia') { r = l * 1.07 + 20; g = l * 0.92 + 8; b = l * 0.72; }
      else if (f === 'film') { r = r * 0.86 + l * 0.1 + 22; g = g * 0.84 + l * 0.1 + 16; b = b * 0.78 + l * 0.1 + 10; const nn = (rnd() - 0.5) * 20; r += nn; g += nn; b += nn; }
      else if (f === 'fade') { r = r * 0.8 + 45; g = g * 0.8 + 42; b = b * 0.8 + 48; }
      else if (f === 'warm') { r = r * 1.06 + 12; b = b * 0.88; g += 4; }
      else if (f === 'cool') { r *= 0.9; g = g * 0.98 + 4; b = b * 1.08 + 14; }
      else if (f === 'pink') { r = r * 0.95 + 30; g = g * 0.88 + 8; b = b * 0.95 + 22; }
      else if (f === 'vivid') { r = l + (r - l) * 1.4; g = l + (g - l) * 1.4; b = l + (b - l) * 1.4; }
      else if (f === 'retro') { r = r * 0.9 + 30; g = g * 0.85 + 22; b = b * 0.7 + 18; r = (r - 128) * 0.9 + 128; }
    }
    if (vg || f === 'film') { const px = n % W, py = (n / W) | 0, dx = px / W - 0.5, dy = py / H - 0.5, v = 1 - Math.min(0.8, (dx * dx + dy * dy) * ((vg || 0) * 2.2 + (f === 'film' ? 0.8 : 0))); r *= v; g *= v; b *= v; }
    p[i] = r < 0 ? 0 : r > 255 ? 255 : r; p[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g; p[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
  }
  x.putImageData(D, 0, 0); return c;
};

/* ---------- 作品(プロジェクト) ---------- */
// P: { id, name, w, h, bg ('transparent' か 色), layers: [...] }
// 写真レイヤー: { id, t:'img', name, x, y, s, r, fx, fy, op, blend, vis, iw, ih, img, edit, mask, adj }
// 文字レイヤー: { id, t:'text', x, y, s, r, op, blend, vis, text, font, size, color, style, sub }
let P = null;
const RT = new Map();   // id -> { src, mask, out, fin, dirty, adjDirty, srcSaved, maskSaved }
const S = { mode: 'move', sub: 'erase', sel: null, view: { s: 1, x: 0, y: 0 }, brush: { size: 60, hard: 50, str: 70, tol: 32, dalpha: 100, gap: 4 }, color: '#e8547f', pen: 'pen', stab: true, psize: { pencil4b: 6, milli: 3, kabura: 6, brushpen: 10, calli: 14, wet: 50, gouache: 30, flat: 30, tone: 40, white: 12, dash: 6, outline: 14, glitter: 30, rainbow: 16, dots: 10, hearts: 16, pencil: 4, mech: 2, cpencil: 6, charcoal: 16, chalk: 24, pen: 6, gpen: 8, maru: 4, ball: 3, magic: 14, fude: 18, sumi: 26, water: 40, oil: 30, air: 60, crayon: 18, smudge: 30, marker: 24, neon: 10, spray: 40, sparkle: 30, eraser: 24 }, recent: (() => { try { return JSON.parse(localStorage.getItem('shashin-recent') || '[]'); } catch { return []; } })(), clone: null, cloneSet: false, crop: null, cropAR: 'free', hist: [], hi: -1, preview: false };
const layerOf = id => P && P.layers.find(l => l.id === id);
const selL = () => layerOf(S.sel);

const importBlob = async file => {   // 縮めて保存し、canvas を返す
  const url = URL.createObjectURL(file), im = new Image(); im.src = url;
  try { await im.decode(); } catch { URL.revokeObjectURL(url); return null; }
  const k = Math.min(1, MAXSIDE / Math.max(im.naturalWidth, im.naturalHeight)), c = mk(im.naturalWidth * k, im.naturalHeight * k);
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
  const id = uid(); await DB.put('blobs', { id, blob: await toBlob(c, 'image/jpeg', 0.93) });
  return { id, c };
};
const newImgLayer = (id, c, name) => {
  const k = Math.min(P.w / c.width, P.h / c.height, 1) * (P.layers.length ? 0.8 : 1);
  const L = { id: uid(), t: 'img', name: name || '写真', x: P.w / 2, y: P.h / 2, s: k, r: 0, fx: 1, fy: 1, op: 1, blend: 'source-over', vis: true, iw: c.width, ih: c.height, img: id, edit: null, mask: null, adj: { ...ADJ0 } };
  RT.set(L.id, { src: c, mask: null, out: null, fin: null, dirty: true, adjDirty: true, srcSaved: true, maskSaved: true });
  return L;
};
const loadRT = async L => {
  if (L.t !== 'img' || RT.has(L.id)) return;
  const bid = L.edit || L.img, b = bid ? await DB.get('blobs', bid) : null, m = L.mask ? await DB.get('blobs', L.mask) : null, ar = L.area ? await DB.get('blobs', L.area) : null;
  RT.set(L.id, { src: b ? await blobToCanvas(b.blob) : mk(L.iw, L.ih), mask: m ? await blobToCanvas(m.blob) : null, area: ar ? await blobToCanvas(ar.blob) : null, out: null, fin: null, dirty: true, adjDirty: true, srcSaved: true, maskSaved: true, areaSaved: true });
};
// 調整を「かける所」(rt.area)だけにする
const adjOf = (src, L) => {
  const out = applyAdj(src, L.adj), rt = RT.get(L.id); if (!rt || !rt.area) return out;
  const m = mk(src.width, src.height), mx = m.getContext('2d');
  if (L.areaInv) { mx.fillStyle = '#fff'; mx.fillRect(0, 0, m.width, m.height); mx.globalCompositeOperation = 'destination-out'; }
  mx.drawImage(rt.area, 0, 0, m.width, m.height);
  const t = out.getContext('2d'); t.globalCompositeOperation = 'destination-in'; t.drawImage(m, 0, 0);
  const r = copyCanvas(src); r.getContext('2d').drawImage(out, 0, 0); return r;
};
// できあがりのレイヤー画像: 調整 → マスク
const finOf = (L, fast) => {
  const rt = RT.get(L.id); if (!rt) return null;
  if (rt.prev) {   // 盛りのお試し表示
    const o = neutral(L.adj) ? copyCanvas(rt.prev) : adjOf(rt.prev, L);
    if (rt.mask) { const x = o.getContext('2d'); x.globalCompositeOperation = 'destination-in'; x.drawImage(rt.mask, 0, 0, o.width, o.height); }
    return o;
  }
  if (fast) {   // スライダーを動かしている間は小さい画像で
    const k = Math.min(1, 700 / Math.max(rt.src.width, rt.src.height)), sm = mk(rt.src.width * k, rt.src.height * k); sm.getContext('2d').drawImage(rt.src, 0, 0, sm.width, sm.height);
    const o = neutral(L.adj) ? sm : adjOf(sm, L);
    if (rt.mask) { const x = o.getContext('2d'); x.globalCompositeOperation = 'destination-in'; x.drawImage(rt.mask, 0, 0, o.width, o.height); }
    return o;
  }
  if (rt.dirty || !rt.fin) {
    if (rt.adjDirty || (!rt.out && !neutral(L.adj))) rt.out = neutral(L.adj) ? null : adjOf(rt.src, L);
    rt.adjDirty = false;
    const base = rt.out || rt.src;
    if (rt.mask) { const f = copyCanvas(base), x = f.getContext('2d'); x.globalCompositeOperation = 'destination-in'; x.drawImage(rt.mask, 0, 0); rt.fin = f; } else rt.fin = base;
    rt.dirty = false;
  }
  return rt.fin;
};
const touch = (L, adj = false) => { const rt = RT.get(L.id); if (!rt) return; rt.dirty = true; if (adj) rt.adjDirty = true; };

/* 文字 */
const FONTS = [['Zen Maru Gothic', 'まるゴシック'], ['Mochiy Pop One', 'ポップ'], ['Yomogi', '手書き'], ['Klee One', 'えんぴつ'], ['Zen Old Mincho', '明朝'], ['Dela Gothic One', 'ふとじ'], ['Caveat', 'Caveat'], ['Pacifico', 'Pacifico']];
const textBox = (ctx, L) => {
  ctx.font = `700 ${L.size}px "${L.font}", "Zen Maru Gothic", sans-serif`;
  const lines = String(L.text || ' ').split('\n'), ws = lines.map(l => ctx.measureText(l).width);
  return { lines, ws, w: Math.max(...ws, L.size * 0.5), h: L.size * 1.3 * lines.length };
};
const drawTextLayer = (ctx, L) => {
  const b = textBox(ctx, L), lh = L.size * 1.3; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  if (L.style === 'label') { ctx.save(); ctx.fillStyle = L.sub; const px = L.size * 0.45, py = L.size * 0.25, w = b.w + px * 2, h = b.h + py * 2, r = Math.min(L.size * 0.4, h / 2); ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(-w / 2, -h / 2, w, h, r); else ctx.rect(-w / 2, -h / 2, w, h); ctx.fill(); ctx.restore(); }
  if (BUBBLES[L.style]) drawBubble(ctx, L, b);
  if (typeof TEDIT !== 'undefined' && TEDIT === L) return;   // 画面の上で直している間は、文字だけ描かない
  b.lines.forEach((l, i) => {
    const y = -b.h / 2 + lh * (i + 0.5);
    if (L.style === 'outline') { ctx.save(); ctx.strokeStyle = L.sub; ctx.lineWidth = L.size * 0.18; ctx.lineJoin = 'round'; ctx.strokeText(l, 0, y); ctx.restore(); }
    ctx.save(); if (L.style === 'shadow') { ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = L.size * 0.2; ctx.shadowOffsetY = L.size * 0.06; }
    ctx.fillStyle = L.color; ctx.fillText(l, 0, y); ctx.restore();
  });
};
const sizeOf = (L, ctx) => { if (L.t === 'img') return { w: L.iw, h: L.ih }; const b = textBox(ctx || cx, L), bp = bubblePad(L); if (bp) return { w: b.w + bp.w, h: b.h + bp.h }; return { w: b.w + (L.style === 'label' ? L.size * 0.9 : 0), h: b.h + (L.style === 'label' ? L.size * 0.5 : 0) }; };

/* ---------- 描く ---------- */
const drawLayer = (ctx, L, fast) => {
  if (!L.vis) return;
  ctx.save(); ctx.globalAlpha = L.op ?? 1; ctx.globalCompositeOperation = L.blend || 'source-over';
  ctx.translate(L.x, L.y); ctx.rotate(L.r || 0); ctx.scale(L.s * (L.fx || 1), L.s * (L.fy || 1));
  if (L.t === 'img') { const f = finOf(L, fast); if (f) ctx.drawImage(f, -L.iw / 2, -L.ih / 2, L.iw, L.ih); }
  else drawTextLayer(ctx, L);
  ctx.restore();
};
const drawProject = (ctx, opt = {}) => {
  if (P.bg !== 'transparent') { ctx.fillStyle = P.bg; ctx.fillRect(0, 0, P.w, P.h); }
  P.layers.forEach(L => drawLayer(ctx, L, opt.fastId === L.id));
};
const cv = $('#cv'), cx = cv.getContext('2d'), stage = $('#stage');
let dpr = 1, SW = 0, SH = 0, raf = 0;
const resize = () => { dpr = Math.min(3, window.devicePixelRatio || 1); SW = stage.clientWidth; SH = stage.clientHeight; cv.width = SW * dpr; cv.height = SH * dpr; };
const fit = () => { const s = Math.min((SW - 24) / P.w, (SH - 24) / P.h); S.view = { s, x: (SW - P.w * s) / 2, y: (SH - P.h * s) / 2 }; };
let checker = null;
const checkerPat = () => { if (checker) return checker; const c = mk(16, 16), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 16, 16); x.fillStyle = '#d8d8de'; x.fillRect(0, 0, 8, 8); x.fillRect(8, 8, 8, 8); return (checker = cx.createPattern(c, 'repeat')); };
let cursor = null;   // ブラシの丸
const paint = () => {
  if (!P) return;
  const v = S.view; cx.setTransform(1, 0, 0, 1, 0, 0); cx.clearRect(0, 0, cv.width, cv.height);
  cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cx.save(); cx.fillStyle = checkerPat(); cx.fillRect(v.x, v.y, P.w * v.s, P.h * v.s); cx.restore();
  cx.save(); cx.translate(v.x, v.y); cx.scale(v.s, v.s); cx.beginPath(); cx.rect(0, 0, P.w, P.h); cx.clip();
  drawProject(cx, { fastId: S.preview ? S.sel : null });
  if (S.pick && S.pick.tint && (S.mode === 'cut' || S.sub === 'areapick')) { const L = S.pick.L; cx.save(); cx.translate(L.x, L.y); cx.rotate(L.r || 0); cx.scale(L.s * (L.fx || 1), L.s * (L.fy || 1)); cx.drawImage(S.pick.tint, -L.iw / 2, -L.ih / 2); cx.fillStyle = '#fff'; cx.strokeStyle = '#3d6df2'; cx.lineWidth = 3 / (S.view.s * L.s); S.pick.pts.forEach(([px, py]) => { cx.beginPath(); cx.arc((px - 0.5) * L.iw, (py - 0.5) * L.ih, 7 / (S.view.s * L.s), 0, 7); cx.fill(); cx.stroke(); }); cx.restore(); }
  if (ST && ST.rm) { const L = ST.L; cx.save(); cx.globalAlpha = 0.5; cx.translate(L.x, L.y); cx.rotate(L.r || 0); cx.scale(L.s * (L.fx || 1), L.s * (L.fy || 1)); cx.drawImage(ST.canvas, -L.iw / 2, -L.ih / 2); cx.restore(); }
  if (S.mirror && S.mode === 'draw' && (DRAWS.includes(S.sub) || S.sub === 'ruler')) { cx.save(); cx.setLineDash([12 / v.s, 10 / v.s]); cx.strokeStyle = 'rgba(61,109,242,.6)'; cx.lineWidth = 2 / v.s; cx.beginPath(); cx.moveTo(P.w / 2, 0); cx.lineTo(P.w / 2, P.h); cx.stroke(); cx.restore(); }
  cx.restore();
  cx.strokeStyle = 'rgba(255,255,255,.25)'; cx.lineWidth = 1; cx.strokeRect(v.x - 0.5, v.y - 0.5, P.w * v.s + 1, P.h * v.s + 1);
  if (S.mode === 'fix' && S.sub === 'clone' && S.clone && selL()) { const p = toScreen(selL(), S.clone.x, S.clone.y); cx.strokeStyle = '#fff'; cx.lineWidth = 2; cx.beginPath(); cx.arc(p.x, p.y, 10, 0, 7); cx.moveTo(p.x - 14, p.y); cx.lineTo(p.x + 14, p.y); cx.moveTo(p.x, p.y - 14); cx.lineTo(p.x, p.y + 14); cx.stroke(); }
  if (cursor) { cx.strokeStyle = 'rgba(255,255,255,.9)'; cx.lineWidth = 1.5; cx.beginPath(); cx.arc(cursor.x, cursor.y, curR(), 0, 7); cx.stroke(); cx.strokeStyle = 'rgba(0,0,0,.5)'; cx.beginPath(); cx.arc(cursor.x, cursor.y, curR() + 1.5, 0, 7); cx.stroke(); }
  updateSel(); updateCrop();
};
const draw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(); }); };

/* 座標: 画面 ⇄ 作品 ⇄ レイヤー */
const toProj = (sx, sy) => ({ x: (sx - S.view.x) / S.view.s, y: (sy - S.view.y) / S.view.s });
const toLocal = (L, px, py) => { const dx = px - L.x, dy = py - L.y, c = Math.cos(-L.r), s = Math.sin(-L.r); return { x: (dx * c - dy * s) / (L.s * (L.fx || 1)) + (L.t === 'img' ? L.iw / 2 : 0), y: (dx * s + dy * c) / (L.s * (L.fy || 1)) + (L.t === 'img' ? L.ih / 2 : 0) }; };
const toScreen = (L, lx, ly) => { const x0 = (lx - L.iw / 2) * L.s * (L.fx || 1), y0 = (ly - L.ih / 2) * L.s * (L.fy || 1), c = Math.cos(L.r), s = Math.sin(L.r); return { x: S.view.x + (L.x + x0 * c - y0 * s) * S.view.s, y: S.view.y + (L.y + x0 * s + y0 * c) * S.view.s }; };
const hitLayer = (sx, sy) => {
  const p = toProj(sx, sy);
  for (let i = P.layers.length - 1; i >= 0; i--) {
    const L = P.layers[i]; if (!L.vis) continue; const z = sizeOf(L), q = toLocal(L, p.x, p.y);
    if (L.t === 'img' ? (q.x >= 0 && q.y >= 0 && q.x <= L.iw && q.y <= L.ih) : (Math.abs(q.x) <= z.w / 2 + 10 && Math.abs(q.y) <= z.h / 2 + 10)) {
      if (L.t === 'img') { const f = finOf(L); if (f) { const a = f.getContext('2d').getImageData(Math.min(f.width - 1, Math.floor(q.x * f.width / L.iw)), Math.min(f.height - 1, Math.floor(q.y * f.height / L.ih)), 1, 1).data[3]; if (a < 20) continue; } }   // すけている所は下へ
      return L;
    }
  }
  return null;
};
const selBox = $('#sel');
const updateSel = () => {
  const L = selL();
  if (!L || !(S.mode === 'move' || S.mode === 'text')) { selBox.style.display = 'none'; return; }
  const z = sizeOf(L), k = L.s * S.view.s;
  Object.assign(selBox.style, { display: 'block', width: z.w * k + 'px', height: z.h * k + 'px', left: S.view.x + L.x * S.view.s - z.w * k / 2 + 'px', top: S.view.y + L.y * S.view.s - z.h * k / 2 + 'px', transform: `rotate(${L.r}rad)` });
};

/* ---------- 元に戻す ---------- */
// 画素は「書く前に複製して差しかえる」ので、古い canvas を覚えておくだけでよい
const snapState = () => ({ json: JSON.stringify(P), px: new Map([...RT].map(([id, r]) => [id, { src: r.src, mask: r.mask, area: r.area || null }])) });
const commit = () => {
  S.hist = S.hist.slice(0, S.hi + 1); S.hist.push(snapState());
  if (S.hist.length > 12) S.hist.shift();
  S.hi = S.hist.length - 1; saveSoon();
};
const restore = h => {
  P = JSON.parse(h.json);
  h.px.forEach((v, id) => { const r = RT.get(id); if (r) { if (r.src !== v.src) r.srcSaved = false; if (r.mask !== v.mask) r.maskSaved = false; if ((r.area || null) !== v.area) r.areaSaved = false; r.src = v.src; r.mask = v.mask; r.area = v.area; } });
  P.layers.forEach(L => touch(L, true)); if (!layerOf(S.sel)) S.sel = null;
  setMode(S.mode, true); paint(); saveSoon();
};
$('#edUndo').onclick = () => { if (S.hi > 0) restore(S.hist[--S.hi]); };
$('#edRedo').onclick = () => { if (S.hi < S.hist.length - 1) restore(S.hist[++S.hi]); };
$('#edFit').onclick = () => { fit(); paint(); };

/* ---------- 保存(端末の中) ---------- */
let saveT, saving = Promise.resolve();
const saveSoon = () => { clearTimeout(saveT); saveT = setTimeout(saveNow, 1200); };
const saveNow = () => { clearTimeout(saveT); saving = saving.then(saveWork).catch(e => console.error(e)); return saving; };
const saveWork = async () => {
  if (!P) return;
  const proj = P;
  for (const L of proj.layers) {
    const rt = RT.get(L.id); if (!rt) continue;
    if (!rt.srcSaved) { const id = uid(); rt.srcSaved = true; await DB.put('blobs', { id, blob: await toBlob(rt.src, L.png ? 'image/png' : 'image/jpeg', 0.95) }); L.edit = id; }
    if (!rt.maskSaved) { rt.maskSaved = true; if (rt.mask) { const id = uid(); await DB.put('blobs', { id, blob: await toBlob(rt.mask) }); L.mask = id; } else L.mask = null; }
    if (rt.areaSaved === false) { rt.areaSaved = true; if (rt.area) { const id = uid(); await DB.put('blobs', { id, blob: await toBlob(rt.area) }); L.area = id; } else L.area = null; }
  }
  const k = 300 / Math.max(proj.w, proj.h), t = mk(proj.w * k, proj.h * k), tx = t.getContext('2d');
  tx.fillStyle = '#fff'; tx.fillRect(0, 0, t.width, t.height); tx.scale(k, k); drawProject(tx);
  await DB.put('projects', { ...JSON.parse(JSON.stringify(proj)), updated: Date.now(), thumb: t.toDataURL('image/jpeg', 0.8) });
  if (S.hist[S.hi]) S.hist[S.hi].json = JSON.stringify(P);   // 保存で付いた id を履歴にも
};

/* ---------- 画面の切りかえ ---------- */
const show = id => document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === id));
const renderHome = async () => {
  const list = (await DB.all('projects')).sort((a, b) => b.updated - a.updated);
  $('#grid').innerHTML = list.map(d => `<div class="card" data-id="${d.id}"><img src="${d.thumb || ''}" alt="作品"><button class="more" data-more="${d.id}" aria-label="メニュー">⋯</button></div>`).join('');
  $('#empty').style.display = list.length ? 'none' : 'block';
};
$('#grid').onclick = async ev => {
  const m = ev.target.closest('[data-more]');
  if (m) { const d = await DB.get('projects', m.dataset.more); return actions('この作品', [{ n: '開く', f: () => openProject(d) }, { n: '複製する', f: async () => { const c = { ...d, id: uid(), updated: Date.now() }; await DB.put('projects', c); renderHome(); } }, { n: '削除する', danger: true, f: async () => { if (await confirmAsk('この作品を削除しますか?', '削除する')) { await DB.del('projects', d.id); renderHome(); } } }]); }
  const c = ev.target.closest('.card'); if (c) openProject(await DB.get('projects', c.dataset.id));
};
const openProject = async d => {
  busy(true, 'ひらいています…'); RT.clear(); P = JSON.parse(JSON.stringify(d)); delete P.thumb; delete P.updated;
  for (const L of P.layers) { await loadRT(L); if (L.game) await loadTiles(L.game).catch(() => 0); }
  await fontsFor(P); busy(false); startEditor();
};
const startEditor = () => { show('editor'); S.sel = null; S.hist = []; S.hi = -1; S.clone = null; resize(); fit(); setMode('move', true); paint(); commit(); };
const fontsFor = async proj => { if (!document.fonts) return; const fs = new Set(proj.layers.filter(l => l.t === 'text').map(l => l.font)); await Promise.race([Promise.all([...fs].map(f => document.fonts.load(`700 40px "${f}"`, 'あA').catch(() => 0))), sleep(2500)]); };
$('#newPhoto').onclick = async () => {
  const fs = await pickFiles(true); if (!fs.length) return;
  busy(true, '写真を読みこみ中…'); RT.clear();
  const first = await importBlob(fs[0]); if (!first) { busy(false); return toast('写真を読みこめませんでした'); }
  P = { id: uid(), name: '', w: first.c.width, h: first.c.height, bg: 'transparent', layers: [] };
  P.layers.push(newImgLayer(first.id, first.c, '写真1'));
  for (let i = 1; i < fs.length; i++) { const r = await importBlob(fs[i]); if (r) P.layers.push(newImgLayer(r.id, r.c, '写真' + (i + 1))); }
  busy(false); startEditor(); hint('「写真」で重ねる、「切り抜き」で消す、「修正」で直す');
};
const SIZES = [['1:1', '正方形', 2000, 2000], ['4:5', '縦長 4:5', 1600, 2000], ['3:4', '縦長 3:4', 1500, 2000], ['9:16', 'スマホ画面 9:16', 1125, 2000], ['16:9', '横長 16:9', 2000, 1125], ['4:3', '横長 4:3', 2000, 1500]];
$('#newBlank').onclick = () => openSheet(`<div class="sh">キャンバスの形</div><div class="list">${SIZES.map((s, i) => `<button data-a="sz" data-v="${i}">${s[1]}<small>${s[2]} × ${s[3]}</small></button>`).join('')}</div>`, {
  sz: v => { const s = SIZES[+v]; closeSheet(); RT.clear(); P = { id: uid(), name: '', w: s[2], h: s[3], bg: '#ffffff', layers: [] }; startEditor(); hint('「写真」から写真を重ねましょう'); },
});
$('#hmMenu').onclick = () => actions('フォトアトリエ', [
  { n: '使いかた', f: howTo },
  { n: 'このアプリについて', f: () => openSheet('<div class="sh">フォトアトリエ</div><p class="note">写真を重ねる(合成)、切り抜く、きれいに直すアプリです。作品はこの端末の中だけに保存され、インターネットには送りません。</p>') },
]);
const howTo = () => openSheet(`<div class="sh">使いかた</div><p class="note" style="font-size:14px;color:var(--ink);line-height:1.8">
<b>＋写真</b> 写真を重ねます(何枚でも)。<br><b>動かす</b> 指でずらす、2本指で大きさと向き。右下の丸でも変えられます。<br>
<b>切り抜き</b> 消しゴムで消す、もどすブラシで戻す、「色で消す」で背景をタップして消す、形で切る。<br>
<b>修正</b> 明るさや色の調整、フィルター、シミ消し、コピー、ぼかし、モザイク、明るく/暗くするブラシ。<br>
<b>文字</b> 文字を入れます。<b>トリミング</b> 全体を好きな形に切ります。<br>
<b>レイヤー</b> 重なりの順番、うすさ、重ね方(乗算・スクリーンなど)を変えます。<br>
ブラシの間は、2本指で画面を拡大・移動できます。</p>`);

$('#edBack').onclick = async () => { busy(true, '保存しています…'); await saveNow(); busy(false); P = null; RT.clear(); S.hist = []; closeSheet(); show('home'); renderHome(); };
// 下のバーの高さが変わったら、絵がゆがまないよう描き直す
new ResizeObserver(() => { if (!P || !$('#editor').classList.contains('on')) return; const oh = SH, ow = SW; resize(); if (!ow) fit(); else { S.view.x += (SW - ow) / 2; S.view.y += (SH - oh) / 2; } paint(); }).observe(stage);

/* ---------- モード ---------- */
const CUT_SUBS = [['pickobj', 'えらんで取り出す'], ['bgclear', '背景を透明に'], ['person', '人だけ残す'], ['erase', '消しゴム'], ['restore', 'もどす'], ['wand', '色で消す'], ['shape', '形で切る'], ['feather', 'ふちをぼかす'], ['invert', '反転'], ['reset', '全部もどす']];
const FIX_SUBS = [['adjust', '調整'], ['filter', 'フィルター'], ['hsl', '色ごと'], ['bokeh', '背景ぼかし'], ['remove', '物を消す'], ['sky', '空'], ['art', 'イラスト風'], ['pixel', 'ドット絵'], ['heal', 'シミ消し'], ['clone', 'コピー'], ['blurb', 'ぼかし'], ['mosaic', 'モザイク'], ['dodge', '明るく'], ['burn', '暗く']];
const BEAUTY_SUBS = [['auto', 'おまかせ盛り'], ['face', '顔を整える'], ['warp', 'ゆがみ'], ['heal', 'ニキビ消し'], ['dodge', '明るく']];
const DRAW_SUBS = [['brush', 'ペン'], ['eraserD', '消しゴム'], ['ruler', '定規'], ['fill', 'ぬりつぶし'], ['pick', 'スポイト'], ['newDraw', '＋新しい紙'], ['clearD', '全部消す']];
const DRAWS = ['brush', 'eraserD'];
const PENS = [['pencil', 'えんぴつ'], ['pencil4b', '濃いえんぴつ'], ['mech', 'シャーペン'], ['cpencil', '色えんぴつ'], ['charcoal', '木炭'], ['chalk', 'パステル'], ['pen', 'ペン'], ['milli', 'ミリペン'], ['ball', 'ボールペン'], ['gpen', 'Gペン'], ['maru', '丸ペン'], ['kabura', 'カブラペン'], ['brushpen', '筆ペン'], ['fude', '筆'], ['sumi', '墨(かすれ)'], ['calli', 'カリグラフィー'], ['magic', 'マジック'], ['water', '水彩'], ['wet', 'にじみ水彩'], ['gouache', 'ガッシュ'], ['oil', '油絵'], ['flat', '平筆'], ['air', 'エアブラシ'], ['crayon', 'クレヨン'], ['smudge', 'ぼかし指'], ['tone', 'トーン'], ['white', 'ホワイト'], ['dash', '点線'], ['marker', 'マーカー'], ['outline', 'ふちどり'], ['neon', 'ネオン'], ['glitter', 'ラメ'], ['rainbow', 'にじ'], ['dots', '水玉'], ['hearts', 'ハート'], ['spray', 'スプレー'], ['sparkle', 'キラキラ']];
const BRUSHES = ['remove', 'erase', 'restore', 'heal', 'clone', 'blurb', 'mosaic', 'dodge', 'burn', 'warp', ...DRAWS];
const BMODES = ['cut', 'fix', 'beauty', 'draw'];
const curR = () => (DRAWS.includes(S.sub) ? S.psize[penKind()] : S.brush.size) / 2;
// お絵かき用の透明な紙(レイヤー)
const newDrawLayer = () => {
  const k = Math.min(1, 1600 / Math.max(P.w, P.h)), w = Math.round(P.w * k), h = Math.round(P.h * k);
  const L = { id: uid(), t: 'img', draw: true, png: true, name: 'お絵かき', x: P.w / 2, y: P.h / 2, s: 1 / k, r: 0, fx: 1, fy: 1, op: 1, blend: 'source-over', vis: true, iw: w, ih: h, img: null, edit: null, mask: null, adj: { ...ADJ0 } };
  RT.set(L.id, { src: mk(w, h), mask: null, out: null, fin: null, dirty: true, adjDirty: true, srcSaved: false, maskSaved: true });
  P.layers.push(L); S.sel = L.id; commit(); return L;
};
const ensureDraw = () => { let L = selL(); if (L && L.draw) return L; L = [...P.layers].reverse().find(l => l.draw && l.vis); if (L) { S.sel = L.id; return L; } return newDrawLayer(); };
const needImg = () => {
  let L = selL();
  // 描いた紙ではなく、写真をえらぶ(写真がないときだけ紙)
  if (!L || L.t !== 'img' || (L.draw && S.tgPicked !== L.id)) { const imgs = [...P.layers].reverse().filter(l => l.t === 'img' && l.vis); L = imgs.find(l => !l.draw) || (L && L.t === 'img' ? L : imgs[0]); if (L) S.sel = L.id; }
  if (!L) { toast('先に写真を入れてください'); return null; }
  return L;
};
const setMode = (m, quiet) => {
  S.mode = m; cursor = null;
  document.querySelectorAll('#tools [data-m]').forEach(b => b.classList.toggle('on', b.dataset.m === m));
  const sub = $('#sub'), opts = $('#opts'); sub.innerHTML = ''; opts.classList.remove('on');
  if (m === 'move') {
    sub.innerHTML = [['fx', '左右反転'], ['fy', '上下反転'], ['straight', 'まっすぐ'], ['center', '真ん中'], ['fill', 'いっぱいに'], ['dup', '複製'], ['sealSave', 'シールに保存'], ['del', '削除']].map(([k, n]) => `<button data-s="${k}">${n}</button>`).join('');
    if (!quiet) hint(P.layers.length ? '写真をタップして選び、指で動かします' : '「写真」から写真を入れましょう');
  } else if (BMODES.includes(m)) {
    if (m === 'draw') ensureDraw(); else if (!needImg()) return setMode('move', true);
    const list = m === 'cut' ? CUT_SUBS : m === 'fix' ? FIX_SUBS : m === 'draw' ? DRAW_SUBS : BEAUTY_SUBS;
    if (!list.some(([k]) => k === S.sub)) S.sub = m === 'cut' ? 'erase' : m === 'fix' ? 'heal' : m === 'draw' ? 'brush' : 'warp';
    if (!(m === 'cut' && S.sub === 'pickobj')) S.pick = null;
    sub.innerHTML = m === 'cut' && S.sub === 'pickobj' && S.pick && S.pick.mask ? '<button data-s="pkExtract" class="go">取り出す</button><button data-s="pkKeep">これだけ残す</button><button data-s="pkRetry">やりなおし</button><button data-s="pkCancel">やめる</button>'
      : list.map(([k, n]) => `<button data-s="${k}" class="${k === S.sub ? 'on' : ''}">${n}</button>`).join('');
    showOpts();
    if (!quiet) hint(m === 'draw' ? '指で描きます。2本指で拡大・移動' : m === 'cut' ? '指でなぞって消します。2本指で拡大' : m === 'fix' ? '直したいところを指でなぞります' : '「おまかせ盛り」か、ゆがみブラシでなぞる');
  } else if (m === 'crop') {
    S.crop = { x: 0, y: 0, w: P.w, h: P.h }; S.cropAR = 'free';
    sub.innerHTML = [['free', '自由'], ['orig', '元の形'], ['1', '1:1'], ['0.8', '4:5'], ['0.75', '3:4'], ['0.5625', '9:16'], ['1.7778', '16:9'], ['rot', '90°回す'], ['ok', '決定'], ['cancel', 'やめる']].map(([k, n]) => `<button data-s="${k}" class="${k === 'free' ? 'on' : k === 'ok' ? 'go' : ''}">${n}</button>`).join('');
    if (!quiet) hint('四すみを動かして形を決めます');
  } else if (m === 'text') {
    sub.innerHTML = '<button data-s="newText" class="go">＋ 文字</button><button data-s="seal" class="go">＋ シール</button><button data-s="bubble" class="go">＋ 吹き出し</button><button data-s="game" class="go">＋ ゲーム画面</button><button data-s="editText">かざり・色</button><button data-s="del">削除</button>';
    if (!quiet) hint('文字・シール・吹き出しを入れます');
  }
  paint();
};
const showOpts = () => {
  const opts = $('#opts'), b = S.brush, sub = S.sub;
  let h = '';
  const dcols = () => `<div class="dcols">${COLORS.map(c => `<button class="sw ${c === S.color ? 'on' : ''}" style="background:${c}" data-dc="${c}" aria-label="${c}"></button>`).join('')}<label class="sw pick" aria-label="ほかの色"><input type="color" value="${S.color}" data-dcp></label></div>`;
  if (sub === 'brush') {
    h += `<div class="pens"><button data-penpick class="pick">✎ ${penName(S.pen)} ▾</button>${S.recent.filter(k => k !== S.pen && penName(k) !== k).slice(0, 5).map(k => `<button data-pen="${k}">${penName(k)}</button>`).join('')}<button data-stab class="${S.stab ? 'on' : ''}">手ぶれ補正</button><button data-mirror class="${S.mirror ? 'on' : ''}">左右対称</button>${S.pen.startsWith('c:') ? '<button data-penedit>ペンを調整</button>' : ''}</div>`;
    h += `<div class="two"><label><span>太さ</span><input type="range" min="1" max="120" value="${S.psize[S.pen]}" data-o="psize"></label><label><span>こさ</span><input type="range" min="5" max="100" value="${b.dalpha}" data-o="dalpha"></label></div>`;
    h += dcols();
  } else if (sub === 'ruler') {
    h += `<div class="pens">${RSHAPES.map(([k, n]) => `<button data-rs="${k}" class="${S.rshape === k ? 'on' : ''}">${n}</button>`).join('')}<button data-penpick class="pick">✎ ${esc(penName(S.pen))} ▾</button></div>`;
    h += `<div class="two"><label><span>太さ</span><input type="range" min="1" max="120" value="${S.psize[S.pen]}" data-o="psize"></label><label><span>こさ</span><input type="range" min="5" max="100" value="${b.dalpha}" data-o="dalpha"></label></div>` + dcols();
  } else if (sub === 'eraserD') h += `<label><span>太さ</span><input type="range" min="1" max="120" value="${S.psize.eraser}" data-o="psize"></label>`;
  else if (sub === 'pickobj' && !(S.pick && S.pick.mask)) h += '<div style="margin:2px 0 4px">取り出したいもの(人・物・動物など)をタップしてください</div>';
  else if (sub === 'pick') h += '<div style="margin:2px 0 4px">色をとりたいところをタップしてください</div>'; else if (sub === 'fill') h += `<label><span>すき間</span><input type="range" min="0" max="16" value="${b.gap}" data-o="gap"></label>` + dcols() + '<div style="margin:2px 0 4px">線でかこまれた内側をタップすると、そこだけぬります</div>';
  else if (BRUSHES.includes(sub)) {
    h += `<label><span>太さ</span><input type="range" min="8" max="200" value="${b.size}" data-o="size"></label>`;
    h += `<label><span>かたさ</span><input type="range" min="0" max="100" value="${b.hard}" data-o="hard"></label>`;
    if (['dodge', 'burn', 'blurb', 'heal', 'warp'].includes(sub)) h += `<label><span>強さ</span><input type="range" min="5" max="100" value="${b.str}" data-o="str"></label>`;
    if (sub === 'clone') h += `<label><span>コピー元</span><button id="cloneBtn" class="pill" style="height:30px">${S.cloneSet ? 'タップで場所を選ぶ…' : 'コピー元を選びなおす'}</button></label>`;
  } else if (sub === 'wand') h += `<label><span>近い色</span><input type="range" min="2" max="120" value="${b.tol}" data-o="tol"></label><div style="margin:2px 0 4px">消したい背景をタップしてください</div>`;
  if (sub === 'areapick') h += `<div style="margin:2px 0 4px">修正したい人や物をタップ。ほかの部分もタップで足せます</div><div class="pens"><button class="on" data-areadone="1">できた</button><button data-areacancel="1">やめる</button></div>`;
  // 直す写真をえらぶ(写真が2枚以上のとき)
  if (['cut', 'fix', 'beauty'].includes(S.mode) && !(sub === 'pickobj' && S.pick && S.pick.mask)) {
    h = tgRow('data-tg') + h;
  }
  opts.innerHTML = h; opts.classList.toggle('on', !!h);
};
$('#opts').addEventListener('input', ev => { const o = ev.target.dataset.o; if (o === 'psize') S.psize[penKind()] = +ev.target.value; else if (o) S.brush[o] = +ev.target.value; });
$('#opts').addEventListener('change', ev => { if (ev.target.dataset.dcp !== undefined) { S.color = ev.target.value; showOpts(); } });
$('#opts').addEventListener('click', ev => { const ad = ev.target.closest('[data-areadone],[data-areacancel]'); if (ad) { if (ad.dataset.areacancel) { const L = selL(); if (L && L.areaKind === 'pick') setArea(L, null); } S.pick = null; S.sub = 'heal'; showOpts(); paint(); return reopenSub(S.areaFor || 'adjust'); } const tg = ev.target.closest('[data-tg]'); if (tg) { pickTarget(tg.dataset.tg); showOpts(); return paint(); } const dc = ev.target.closest('[data-dc]'); if (dc) { S.color = dc.dataset.dc; showOpts(); return; } if (ev.target.closest('[data-penpick]')) return penSheet(); const pn = ev.target.closest('[data-pen]'); if (pn) { choosePen(pn.dataset.pen); return; } if (ev.target.closest('[data-mirror]')) { S.mirror = !S.mirror; showOpts(); paint(); toast(S.mirror ? '左右対称: オン(まん中の線で反対側にも描きます)' : '左右対称: オフ'); return; } if (ev.target.closest('[data-penedit]')) return penEditor(customOf(S.pen)); const rs = ev.target.closest('[data-rs]'); if (rs) { S.rshape = rs.dataset.rs; showOpts(); return; } if (ev.target.closest('[data-stab]')) { S.stab = !S.stab; showOpts(); toast(S.stab ? '手ぶれ補正: オン(線がなめらかに)' : '手ぶれ補正: オフ'); return; } if (ev.target.id === 'cloneBtn') { S.cloneSet = true; showOpts(); hint('コピーしたい場所をタップ'); } });
$('#tools').onclick = ev => { const b = ev.target.closest('[data-m]'); if (!b || !P) return; const m = b.dataset.m; if (m === 'add') return addPhotos(); setMode(m); };
$('#sub').onclick = ev => {
  const b = ev.target.closest('[data-s]'); if (!b) return; const k = b.dataset.s, L = selL();
  if (S.mode === 'move' || (S.mode === 'text' && k === 'del')) {
    if (!L) return toast('先に写真か文字をタップして選んでください');
    if (k === 'fx') L.fx = -(L.fx || 1); else if (k === 'fy') L.fy = -(L.fy || 1); else if (k === 'straight') L.r = 0;
    else if (k === 'center') { L.x = P.w / 2; L.y = P.h / 2; }
    else if (k === 'fill') { const z = sizeOf(L); L.s = Math.max(P.w / z.w, P.h / z.h); L.r = 0; L.x = P.w / 2; L.y = P.h / 2; }
    else if (k === 'dup') { const c = JSON.parse(JSON.stringify(L)); c.id = uid(); c.x += P.w * 0.04; c.y += P.h * 0.03; if (L.t === 'img') { const r = RT.get(L.id); RT.set(c.id, { src: r.src, mask: r.mask, area: r.area, out: null, fin: null, dirty: true, adjDirty: true, srcSaved: false, maskSaved: false }); } P.layers.splice(P.layers.indexOf(L) + 1, 0, c); S.sel = c.id; }
    else if (k === 'sealSave') { if (L.t !== 'img') return toast('写真か絵をえらんでください'); return saveSeal(L); }
    else if (k === 'del') { P.layers = P.layers.filter(l => l !== L); S.sel = null; }
    paint(); commit(); return;
  }
  if (BMODES.includes(S.mode)) {
    if (k === 'newDraw') { newDrawLayer(); paint(); return toast('新しい紙を重ねました。前の絵はそのまま残ります'); }
    const I = S.mode === 'draw' ? ensureDraw() : needImg(); if (!I) return;
    S.lastSub = k;
    if (MORE_SUB[k]) return MORE_SUB[k](I);
    if (k === 'clearD') { const rt = RT.get(I.id); rt.src = mk(I.iw, I.ih); rt.srcSaved = false; touch(I, true); paint(); commit(); return toast('この紙の絵を全部消しました'); }
    if (k === 'adjust') return adjustSheet(I); if (k === 'filter') return filterSheet(I);
    if (k === 'person') return personCut(I);
    if (k === 'bgclear') return bgClear(I);
    if (k === 'pkExtract' || k === 'pkKeep') return pickApply(k === 'pkExtract');
    if (k === 'pkRetry') { S.pick = null; setMode('cut', true); return hint('取り出したいものをタップ'); }
    if (k === 'pkCancel') { S.pick = null; S.sub = 'erase'; return setMode('cut', true); }
    if (k === 'auto') return beautySheet(I, BEAUTY_AUTO); if (k === 'face') return beautySheet(I);
    if (k === 'shape') return shapeSheet(I); if (k === 'feather') return featherSheet(I);
    if (k === 'invert') { const rt = RT.get(I.id), m = mk(I.iw, I.ih), x = m.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, I.iw, I.ih); if (rt.mask) { x.globalCompositeOperation = 'destination-out'; x.drawImage(rt.mask, 0, 0); } rt.mask = m; rt.maskSaved = false; touch(I); paint(); commit(); return toast('残すところと消すところを入れかえました'); }
    if (k === 'reset') { const rt = RT.get(I.id); if (!rt.mask) return; rt.mask = null; rt.maskSaved = false; touch(I); paint(); commit(); return toast('切り抜きを全部もどしました'); }
    S.sub = k; S.cloneSet = k === 'clone' && !S.clone; setMode(S.mode, true);
    if (k === 'clone') hint(S.clone ? 'なぞるとコピー元の模様を写します' : 'まずコピーしたい場所をタップ');
    else if (k === 'wand') hint('消したい背景の色をタップ');
    else if (k === 'remove') hint('消したい物を指でぬりつぶします。はなすと消えます');
    else if (k === 'pickobj') hint('取り出したいものをタップ');
    return;
  }
  if (S.mode === 'crop') {
    if (k === 'ok') return applyCrop(); if (k === 'cancel') return setMode('move', true);
    if (k === 'rot') return rotateCanvas();
    S.cropAR = k; document.querySelectorAll('#sub [data-s]').forEach(x => x.classList.toggle('on', x.dataset.s === k));
    const ar = k === 'free' ? 0 : k === 'orig' ? P.w / P.h : +k; if (ar) { let w = P.w, h = w / ar; if (h > P.h) { h = P.h; w = h * ar; } S.crop = { x: (P.w - w) / 2, y: (P.h - h) / 2, w, h }; }
    return paint();
  }
  if (S.mode === 'text') { if (k === 'seal') return sealSheet(); if (k === 'bubble') return bubbleSheet(); if (k === 'game') return gameSheet(); if (k === 'newText') return newTextInline(); if (k === 'editText') { if (!L || L.t !== 'text') return toast('かざりを変えたい文字をタップしてください'); return textSheet(L); } }
};

/* ---------- 写真を足す ---------- */
const addPhotos = async () => {
  const fs = await pickFiles(true); if (!fs.length) return;
  busy(true, '写真を読みこみ中…'); let last = null;
  for (const f of fs) { const r = await importBlob(f); if (r) { last = newImgLayer(r.id, r.c, '写真' + (P.layers.filter(l => l.t === 'img').length + 1)); P.layers.push(last); } }
  busy(false); if (!last) return toast('写真を読みこめませんでした');
  S.sel = last.id; setMode('move', true); paint(); commit(); hint('指で動かして、2本指で大きさを変えます');
};

/* ---------- 指の操作 ---------- */
const ptrs = new Map(); let G = null;
const pos = ev => { const r = stage.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top, pr: ev.pointerType === 'pen' ? ev.pressure : null }; };
const two = () => { const [a, b] = [...ptrs.values()]; return { d: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)), a: Math.atan2(b.y - a.y, b.x - a.x), m: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }; };
stage.addEventListener('pointerdown', ev => {
  if (!P || ev.target.closest('#sel i, #cropBox i')) return;
  stage.setPointerCapture(ev.pointerId); ptrs.set(ev.pointerId, pos(ev));
  const p = pos(ev);
  if (ptrs.size === 2) {
    if (G && G.kind === 'stroke') cancelStroke();
    const t = two(), L = selL();
    if ((S.mode === 'move' || S.mode === 'text') && L) G = { kind: 'xform', t, s: L.s, r: L.r, x: L.x, y: L.y };
    else G = { kind: 'view', t, v: { ...S.view } };
    cursor = null; return;
  }
  if (ptrs.size > 2) return;
  if (S.mode === 'move' || S.mode === 'text') {
    const L = hitLayer(p.x, p.y);
    if (L) { const was = S.sel === L.id; S.sel = L.id; G = { kind: 'drag', p, x: L.x, y: L.y, moved: false, was, L }; }
    else { S.sel = null; G = { kind: 'pan', p, v: { ...S.view } }; }
    paint();
  } else if (BMODES.includes(S.mode)) {
    const L = S.mode === 'draw' ? ensureDraw() : selL(); if (!L || L.t !== 'img') return;
    if (S.sub === 'ruler') { G = { kind: 'shape', p0: p, L, base: RT.get(L.id).src }; return; }
    if (S.sub === 'wand' || S.sub === 'fill' || S.sub === 'pick' || S.sub === 'pickobj' || S.sub === 'areapick') { G = { kind: 'tap', p }; return; }
    if (S.sub === 'clone' && (S.cloneSet || !S.clone)) { G = { kind: 'cloneSrc', p }; return; }
    if (BRUSHES.includes(S.sub)) startStroke(L, p);
  } else if (S.mode === 'crop') { G = { kind: 'cropMove', p, c: { ...S.crop } }; }
});
stage.addEventListener('pointermove', ev => {
  const p = pos(ev);
  if ((BMODES.includes(S.mode)) && BRUSHES.includes(S.sub) && ev.pointerType !== 'touch') { cursor = p; if (!ptrs.size) draw(); }
  if (!ptrs.has(ev.pointerId)) return; ptrs.set(ev.pointerId, p);
  if (!G) return;
  if (G.kind === 'drag') { const L = selL(); const dx = (p.x - G.p.x) / S.view.s, dy = (p.y - G.p.y) / S.view.s; if (Math.hypot(dx, dy) * S.view.s > 3) G.moved = true; L.x = G.x + dx; L.y = G.y + dy; if (Math.abs(L.x - P.w / 2) < 6 / S.view.s) L.x = P.w / 2; draw(); }
  else if (G.kind === 'pan') { S.view.x = G.v.x + p.x - G.p.x; S.view.y = G.v.y + p.y - G.p.y; draw(); }
  else if (G.kind === 'xform' && ptrs.size === 2) { const L = selL(), t = two(); L.s = clamp(G.s * t.d / G.t.d, 0.01, 50); let r = G.r + t.a - G.t.a; if (Math.abs(r) < 0.04) r = 0; L.r = r; L.x = G.x + (t.m.x - G.t.m.x) / S.view.s; L.y = G.y + (t.m.y - G.t.m.y) / S.view.s; draw(); }
  else if (G.kind === 'view' && ptrs.size === 2) { const t = two(), k = clamp(G.v.s * t.d / G.t.d, 0.05, 40) / G.v.s; S.view.s = G.v.s * k; S.view.x = t.m.x - (G.t.m.x - G.v.x) * k; S.view.y = t.m.y - (G.t.m.y - G.v.y) * k; draw(); }
  else if (G.kind === 'stroke') { cursor = p; strokeTo(p); }
  else if (G.kind === 'shape') rulerMove(G, p);
  else if (G.kind === 'cropMove') { const c = S.crop, q = G.c, dx = (p.x - G.p.x) / S.view.s, dy = (p.y - G.p.y) / S.view.s; c.x = clamp(q.x + dx, 0, P.w - q.w); c.y = clamp(q.y + dy, 0, P.h - q.h); draw(); }
});
const ptrUp = ev => {
  if (!ptrs.has(ev.pointerId)) return; ptrs.delete(ev.pointerId);
  if (!G) return;
  if (G.kind === 'xform' || G.kind === 'view') { if (!ptrs.size) { if (G.kind === 'xform') commit(); G = null; } else if (G.kind === 'xform') { commit(); G = null; } else G = null; return; }
  if (ptrs.size) return;
  const p = pos(ev);
  if (G.kind === 'drag' && G.moved) commit();
  else if (G.kind === 'drag' && !G.moved && tapEdit(G.L, p, G.was)) { G = null; return; }
  else if (G.kind === 'stroke') endStroke();
  else if (G.kind === 'shape') rulerEnd(G);
  else if (G.kind === 'tap') { if (S.sub === 'pick') eyedrop(p); else if (S.sub === 'pickobj' || S.sub === 'areapick') pickTap(selL(), p); else (S.sub === 'fill' ? bucket : wand)(selL(), p); }
  else if (G.kind === 'cloneSrc') { const L = selL(), q = toProj(p.x, p.y), l = toLocal(L, q.x, q.y); S.clone = { x: l.x, y: l.y }; S.cloneSet = false; showOpts(); hint('なぞると、ここの模様を写します'); paint(); }
  G = null; if (ev.pointerType === 'touch') { cursor = null; draw(); }
};
stage.addEventListener('pointerup', ptrUp); stage.addEventListener('pointercancel', ptrUp);
stage.addEventListener('pointerleave', ev => { if (ev.pointerType !== 'touch') { cursor = null; draw(); } });
stage.addEventListener('wheel', ev => { ev.preventDefault(); if (!P) return; const p = pos(ev), k = Math.exp(-ev.deltaY * 0.002); S.view.x = p.x - (p.x - S.view.x) * k; S.view.y = p.y - (p.y - S.view.y) * k; S.view.s *= k; draw(); }, { passive: false });

// 右下の丸: 大きさと向き
$('#hRs').addEventListener('pointerdown', ev => {
  ev.stopPropagation(); const L = selL(); if (!L) return; const h = $('#hRs'); h.setPointerCapture(ev.pointerId);
  const r = stage.getBoundingClientRect(), c = { x: r.left + S.view.x + L.x * S.view.s, y: r.top + S.view.y + L.y * S.view.s };
  const d0 = Math.hypot(ev.clientX - c.x, ev.clientY - c.y), a0 = Math.atan2(ev.clientY - c.y, ev.clientX - c.x), s0 = L.s, r0 = L.r;
  const mv = m => { L.s = clamp(s0 * Math.hypot(m.clientX - c.x, m.clientY - c.y) / Math.max(1, d0), 0.01, 50); let rr = r0 + Math.atan2(m.clientY - c.y, m.clientX - c.x) - a0; if (Math.abs(rr) < 0.04) rr = 0; L.r = rr; draw(); };
  const up = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); commit(); };
  h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
});

/* ---------- ブラシ ---------- */
let ST = null;
const softDab = (ctx, x, y, r, hard, color) => {
  const g = ctx.createRadialGradient(x, y, r * Math.min(0.98, hard), x, y, r);
  g.addColorStop(0, color); g.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
};
const startStroke = (L, p) => {
  const rt = RT.get(L.id), q = toProj(p.x, p.y), l = toLocal(L, q.x, q.y), sub = S.sub;
  // 書く前に複製(元に戻すため)
  if (sub === 'remove') ST = { L, rt, before: rt.src, canvas: mk(L.iw, L.ih), onMask: true, rm: true };   // 消したい所をぬるだけ
  else if (sub === 'erase' || sub === 'restore') { const m = mk(L.iw, L.ih), x = m.getContext('2d'); if (rt.mask) x.drawImage(rt.mask, 0, 0); else { x.fillStyle = '#fff'; x.fillRect(0, 0, L.iw, L.ih); } ST = { L, rt, before: rt.mask, canvas: m, onMask: true }; rt.mask = m; }
  else { ST = { L, rt, before: rt.src, canvas: copyCanvas(rt.src), onMask: false }; rt.src = ST.canvas; rt.adjDirty = true; }
  if (sub === 'brush') ST.tmp = mk(L.iw, L.ih);
  if (sub === 'brush' && (S.pen === 'neon' || S.pen === 'outline')) ST.core = mk(L.iw, L.ih);   // ネオンの白い芯は別の紙に
  ST.r = Math.max(0.5, curR() / (S.view.s * L.s)); ST.last = l; ST.off = sub === 'clone' && S.clone ? { x: S.clone.x - l.x, y: S.clone.y - l.y } : null;
  ST.orig = ST.before;   // コピー元(書いている途中の画像を写さないため)
  if (DRAWS.includes(sub)) { ST.wf = null; ST.lw = null; ST.lastW = widthF(p, 0); if (S.mirror && S.mode === 'draw') ST.mx = toLocal(L, P.w / 2, P.h / 2).x; }
  G = { kind: 'stroke' }; dabAt(l.x, l.y); touch(L, !ST.onMask); draw();
};
const strokeTo = p => {
  const L = ST.L, q = toProj(p.x, p.y), l = toLocal(L, q.x, q.y), dx = l.x - ST.last.x, dy = l.y - ST.last.y, d = Math.hypot(dx, dy), step = Math.max(1, ST.r * 0.25);
  if (DRAWS.includes(S.sub)) {
    ST.raw = l; let nl = l;
    if (S.stab && S.sub === 'brush') { const sm = ST.sm || ST.last; nl = { x: sm.x + (l.x - sm.x) * 0.4, y: sm.y + (l.y - sm.y) * 0.4 }; ST.sm = nl; }   // 手ぶれ補正: 少しおくれてついてくる
    const dd = Math.hypot(nl.x - ST.last.x, nl.y - ST.last.y); if (dd < Math.max(0.6, ST.r * 0.15)) return;
    drawSeg(nl, widthF(p, dd * S.view.s * L.s)); ST.last = nl; touch(L, true); draw(); return;
  }
  if (S.sub === 'warp') {   // ゆがみ: なぞった向きに押す
    const ws = Math.max(1, ST.r * 0.12); if (d < ws) return;
    const n2 = Math.ceil(d / ws), sx = dx / n2, sy = dy / n2;
    for (let i = 0; i < n2; i++) pushDab(ST.canvas, ST.last.x + sx * i, ST.last.y + sy * i, sx, sy, ST.r, S.brush.str / 100);
    ST.last = l; touch(L, true); draw(); return;
  }
  if (d < step) return;
  const n = Math.floor(d / step);
  for (let i = 1; i <= n; i++) dabAt(ST.last.x + dx * i * step / d, ST.last.y + dy * i * step / d);
  ST.last = { x: ST.last.x + dx * n * step / d, y: ST.last.y + dy * n * step / d };
  touch(L, !ST.onMask); draw();
};
const patch = (src, x, y, R) => { const c = mk(R * 2, R * 2); c.getContext('2d').drawImage(src, x - R, y - R, R * 2, R * 2, 0, 0, R * 2, R * 2); return c; };
const clipSoft = (c, r, hard) => { const x = c.getContext('2d'), R = c.width / 2; x.globalCompositeOperation = 'destination-in'; softDab(x, R, R, r, hard, 'rgba(0,0,0,1)'); return c; };
// ---- お絵かきのペン ----
const penKind = () => S.sub === 'eraserD' ? 'eraser' : S.pen;
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
const shade2 = (hex, k) => { const n = parseInt(hex.slice(1), 16), f = v => clamp(Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k)), 0, 255); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };
// 紙のざらざら
const grains = {};
const grainCanvas = kind => {
  if (grains[kind]) return grains[kind];
  const n = 128, c = mk(n, n), x = c.getContext('2d');
  const coarse = (m, gap, low, holes) => {   // あらい目を広げてから、ところどころ穴をあける
    const s = mk(m, m), sx = s.getContext('2d'), d = sx.createImageData(m, m); for (let i = 0; i < m * m; i++) { const r = Math.random(); d.data[i * 4 + 3] = r < gap ? 0 : low + r * (255 - low); } sx.putImageData(d, 0, 0);
    x.imageSmoothingEnabled = true; x.drawImage(s, 0, 0, n, n);
    const f = x.getImageData(0, 0, n, n); for (let i = 0; i < n * n; i++) if (Math.random() < holes) f.data[i * 4 + 3] = 0; x.putImageData(f, 0, 0);
  };
  if (kind === 'pencil') { const d = x.createImageData(n, n); for (let i = 0; i < n * n; i++) { const r = Math.random(); d.data[i * 4 + 3] = r < 0.3 ? 0 : 90 + r * 165; } x.putImageData(d, 0, 0); }
  else if (kind === 'cpencil') {   // 色えんぴつ: ななめのすじ
    const d = x.createImageData(n, n); for (let y = 0; y < n; y++) for (let xx = 0; xx < n; xx++) { const st = Math.sin((xx + y) * 0.9) * 0.5 + 0.5, r = Math.random(); d.data[(y * n + xx) * 4 + 3] = r * 0.6 + st * 0.5 < 0.45 ? 0 : 120 + r * 135; } x.putImageData(d, 0, 0);
  }
  else if (kind === 'chalk') coarse(48, 0.25, 170, 0.1);
  else if (kind === 'tone') { const sp = 8; x.fillStyle = '#000'; for (let y = 0; y < n; y += sp) for (let xx = 0; xx < n; xx += sp) { const o = (y / sp) % 2 ? sp / 2 : 0; x.beginPath(); x.arc(xx + o, y, 2.2, 0, 7); x.fill(); if (xx + o + sp > n) { x.beginPath(); x.arc(xx + o - n, y, 2.2, 0, 7); x.fill(); } } }   // あみ点
  else if (kind === 'charcoal') coarse(40, 0.22, 170, 0.12);
  else coarse(32, 0.35, 150, 0.18);   // クレヨン
  return (grains[kind] = c);
};
const TEX = { pencil4b: 'pencil', tone: 'tone', pencil: 'pencil', mech: 'pencil', crayon: 'crayon', cpencil: 'cpencil', charcoal: 'charcoal', chalk: 'chalk' };
const SOFT = { pencil4b: 0.06, chalk: 0.2, charcoal: 0.25 };   // ふちのやわらかさ
const PEN_ALPHA = { pencil4b: 0.97, wet: 0.38, gouache: 0.96, flat: 0.92, tone: 0.9, marker: 0.45, water: 0.45, pencil: 0.9, mech: 0.78, crayon: 0.95, magic: 0.92, cpencil: 0.85, charcoal: 0.92, chalk: 0.85, ball: 0.88 };
const MULTI = { magic: 1, water: 1, wet: 1, cpencil: 1 };   // 重ねると濃くなるペン
const PRESSURE = { pencil4b: 1, kabura: 1, brushpen: 1, calli: 1, flat: 1, gouache: 1, pencil: 1, mech: 1, pen: 1, magic: 1, gpen: 1, maru: 1, ball: 1, cpencil: 1, charcoal: 1, fude: 1, sumi: 1, oil: 1 };
const SPEED = { brushpen: [1.4, 24, 0.15], kabura: [1.1, 40, 0.5], fude: [1.35, 30, 0.3], gpen: [1.25, 22, 0.18], maru: [1.1, 30, 0.35] };   // 速く動かすと細くなる
const END_W = { brushpen: 0.07, kabura: 0.3, fude: 0.12, gpen: 0.08, maru: 0.2 };   // はらい
const STAMP = { kabura: 0.1, brushpen: 0.08, air: 0.2, fude: 0.1, gpen: 0.08, maru: 0.1 };   // 点をならべるペン(間かく)
// 筆圧(Apple Pencil)と速さで太さを変える
const widthF = (p, dScreen) => {
  const pr = p && p.pr > 0 ? p.pr : null, k = S.sub === 'eraserD' ? 'eraser' : S.pen;
  const f = pr != null ? (k === 'gpen' ? clamp(0.1 + pr * 1.5, 0.1, 1.6) : clamp(0.25 + pr * 1.25, 0.25, 1.5)) : 1;
  if (SPEED[k]) { const [b, d, lo] = SPEED[k], tgt = pr != null ? f : clamp(b - dScreen / d, lo, b); ST.wf = ST.wf == null ? 0.3 : ST.wf * 0.75 + tgt * 0.25; return ST.wf; }
  return PRESSURE[k] ? f : 1;
};
const glitterAt = (x, cx0, cy0, r) => {   // ラメ: 明るさのちがう細かいつぶ
  const n = Math.ceil(4 + r * 0.5), cols = [S.color, shade2(S.color, 0.45), shade2(S.color, -0.25), '#ffffff'];
  for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, rr = r * Math.sqrt(Math.random()), d = Math.max(0.8, r / 10) * (0.5 + Math.random()); x.fillStyle = cols[(Math.random() * 4) | 0]; x.fillRect(cx0 + Math.cos(a) * rr - d / 2, cy0 + Math.sin(a) * rr - d / 2, d, d); }
  if (Math.random() < 0.08) sparkAt(x, cx0, cy0, r * 0.5);
};
const stampShape = (x, kind, px, py, r) => { x.fillStyle = S.color; if (kind === 'dots') { x.beginPath(); x.arc(px, py, r, 0, 7); x.fill(); } else { x.save(); x.translate(px - r, py - r); shapePath(x, 'heart', r * 2, r * 2); x.fill(); x.restore(); } };
const sprayAt = (x, cx0, cy0, r) => { const n = Math.ceil(6 + r * 0.8), d = Math.max(0.7, r / 18); x.fillStyle = S.color; for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, rr = r * Math.sqrt(Math.random()); x.fillRect(cx0 + Math.cos(a) * rr, cy0 + Math.sin(a) * rr, d, d); } };
const airAt = (x, px, py, r) => { const g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, rgba(S.color, 0.08)); g.addColorStop(1, rgba(S.color, 0)); x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2); };
const sparkAt = (x, px, py, r) => {   // キラキラ: 4つの角の星
  const s = r * (0.35 + Math.random() * 0.65), cx0 = px + (Math.random() - 0.5) * r * 1.6, cy0 = py + (Math.random() - 0.5) * r * 1.6;
  x.save(); x.translate(cx0, cy0); x.rotate(Math.random() * 0.5); x.shadowColor = S.color; x.shadowBlur = s * 0.8; x.fillStyle = Math.random() < 0.35 ? '#fff' : S.color;
  x.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, rr = i % 2 ? s * 0.18 : s; x.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } x.closePath(); x.fill(); x.restore();
};
// 2次曲線にそって、間かく step で歩く
const walkQ = (from, c, to, step, fn) => {
  const len = Math.hypot(c.x - from[0], c.y - from[1]) + Math.hypot(to[0] - c.x, to[1] - c.y), n = Math.max(1, Math.ceil(len / Math.max(0.4, step)));
  for (let i = 1; i <= n; i++) { const s = i / n, u = 1 - s, px = u * u * from[0] + 2 * u * s * c.x + s * s * to[0], py = u * u * from[1] + 2 * u * s * c.y + s * s * to[1], tx = 2 * u * (c.x - from[0]) + 2 * s * (to[0] - c.x), ty = 2 * u * (c.y - from[1]) + 2 * s * (to[1] - c.y); fn(px, py, s, tx, ty, len / n); }
};
const composeDraw = () => {
  const kind = S.pen, c = ST.canvas, x = c.getContext('2d'), A = S.brush.dalpha / 100;
  x.clearRect(0, 0, c.width, c.height); x.drawImage(ST.before, 0, 0);
  let src = ST.tmp;
  if (SOFT[kind]) src = blurCanvas(src, Math.max(0.01, (ST.r * SOFT[kind] - 1) / 40));
  if (TEX[kind]) {   // ざらざらでくり抜く
    const g = ST.gbuf || (ST.gbuf = mk(c.width, c.height)), gx = g.getContext('2d');
    gx.globalCompositeOperation = 'copy'; gx.drawImage(src, 0, 0);
    gx.globalCompositeOperation = 'destination-in'; gx.fillStyle = gx.createPattern(grainCanvas(TEX[kind]), 'repeat'); gx.fillRect(0, 0, c.width, c.height); src = g;
  }
  if (kind === 'water' || kind === 'wet') src = blurCanvas(ST.tmp, Math.max(0.01, (ST.r * (kind === 'wet' ? 1.2 : 0.5) - 1) / 40));   // にじみ
  const dm = img => { x.drawImage(img, 0, 0); if (ST.mx != null) { x.save(); x.translate(ST.mx * 2, 0); x.scale(-1, 1); x.drawImage(img, 0, 0); x.restore(); } };   // 左右対称なら反転も
  x.globalAlpha = A * (PEN_ALPHA[kind] ?? 1); x.globalCompositeOperation = MULTI[kind] ? 'multiply' : 'source-over';
  dm(src);
  if (kind === 'water') { x.globalAlpha = A * 0.12; dm(ST.tmp); }
  if (kind === 'wet') { x.globalAlpha = A * 0.22; dm(blurCanvas(ST.tmp, Math.max(0.01, (ST.r * 0.25 - 1) / 40))); }   // ふちに色がたまる
  x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
  if (ST.core) dm(ST.core);
};
const DIRECT = { eraser: 1, smudge: 1 };   // 紙に直接はたらくもの
const drawSeg = (l, w, final) => {
  const kind = penKind(), t = DIRECT[kind] ? ST.canvas : ST.tmp, x = t.getContext('2d'), a = ST.last, r = ST.r * w;
  const mid = final ? [l.x, l.y] : [(a.x + l.x) / 2, (a.y + l.y) / 2], from = ST.mid || [a.x, a.y];
  x.save();
  if (kind === 'spray') { const n = Math.ceil(Math.hypot(l.x - a.x, l.y - a.y) / Math.max(1, r * 0.3)); for (let i = 1; i <= n; i++) sprayAt(x, a.x + (l.x - a.x) * i / n, a.y + (l.y - a.y) * i / n, r); }
  else if (kind === 'sparkle') { ST.acc = (ST.acc || 0) + Math.hypot(l.x - a.x, l.y - a.y); while (ST.acc > r * 1.1) { ST.acc -= r * 1.1; sparkAt(x, l.x, l.y, r); } }
  else if (kind === 'glitter') { const n = Math.ceil(Math.hypot(l.x - a.x, l.y - a.y) / Math.max(1, r * 0.3)); for (let i = 1; i <= n; i++) glitterAt(x, a.x + (l.x - a.x) * i / n, a.y + (l.y - a.y) * i / n, r); }
  else if (kind === 'dots' || kind === 'hearts') {   // 間をあけて、まる・ハートを置く
    const gap = r * (kind === 'dots' ? 2.8 : 3); x.fillStyle = S.color;
    walkQ(from, a, mid, Math.max(0.5, r * 0.2), (px, py, s, tx, ty, st) => { ST.acc = (ST.acc || 0) + st; if (ST.acc < gap) return; ST.acc -= gap; stampShape(x, kind, px, py, r); });
  } else if (kind === 'rainbow') {   // 進むにつれて色が変わる
    walkQ(from, a, mid, Math.max(0.4, r * 0.12), (px, py, s, tx, ty, st) => { ST.dist = (ST.dist || 0) + st; x.fillStyle = `hsl(${(ST.dist / (r * 10) * 360) % 360},85%,60%)`; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill(); });
  } else if (kind === 'calli' || kind === 'flat') {   // ななめのペン先・平らな筆
    x.fillStyle = S.color; const w0 = ST.lw ?? r;
    walkQ(from, a, mid, Math.max(0.3, r * 0.06), (px, py, s, tx, ty) => { const rr = Math.max(0.3, w0 + (r - w0) * s); x.save(); x.translate(px, py); x.rotate(kind === 'calli' ? -Math.PI / 4 : Math.atan2(ty, tx)); x.beginPath(); if (kind === 'calli') x.ellipse(0, 0, rr, rr * 0.16, 0, 0, 7); else x.ellipse(0, 0, rr * 0.22, rr, 0, 0, 7); x.fill(); x.restore(); });
    ST.lw = r;
  }
  else if (STAMP[kind]) {   // 点をならべて、太さをなめらかに変える
    const w0 = ST.lw ?? r; x.fillStyle = S.color;
    walkQ(from, a, mid, r * STAMP[kind], (px, py, s) => { const rr = Math.max(0.3, w0 + (r - w0) * s); if (kind === 'air') airAt(x, px, py, rr); else { x.beginPath(); x.arc(px, py, rr, 0, 7); x.fill(); } });
    ST.lw = r;
  } else if (kind === 'sumi' || kind === 'oil' || kind === 'gouache') {   // 毛のたばで描く(かすれ・筆あと)
    if (!ST.bristles && kind === 'gouache') ST.bristles = Array.from({ length: 34 }, () => ({ o: Math.random() * 2 - 1, ink: 1, sz: 0.1 + Math.random() * 0.08, c: shade2(S.color, (Math.random() - 0.5) * 0.1), dry: 0.3 + Math.random() * 0.4 }));
    if (!ST.bristles) { const n = kind === 'oil' ? 22 : 36; ST.bristles = Array.from({ length: n }, () => ({ o: Math.random() * 2 - 1, ink: 0.8 + Math.random() * 0.4, sz: kind === 'oil' ? 0.07 + Math.random() * 0.1 : 0.03 + Math.random() * 0.07, c: kind === 'oil' ? shade2(S.color, (Math.random() - 0.5) * 0.35) : S.color, dry: 0.6 + Math.random() * 0.8 })); }
    walkQ(from, a, mid, Math.max(0.5, r * 0.07), (px, py, s, tx, ty, st) => {
      const tl = Math.hypot(tx, ty) || 1, nx = -ty / tl, ny = tx / tl;
      for (const b of ST.bristles) {
        if (b.ink <= 0.02 || (kind === 'sumi' && Math.random() > b.ink * 1.6)) continue;   // 墨がへると、かすれる
        x.globalAlpha = kind === 'sumi' ? Math.min(1, b.ink) : 1; x.fillStyle = b.c;
        x.beginPath(); x.arc(px + nx * b.o * r, py + ny * b.o * r, Math.max(0.4, r * (kind === 'sumi' ? b.sz * 1.6 : b.sz * 2.4)), 0, 7); x.fill();
        b.ink -= st / (r * (kind === 'sumi' ? 16 : kind === 'gouache' ? 90 : 160)) * b.dry;
      }
    });
  } else if (kind === 'smudge') {   // ぼかし指: 前の場所の色を引きのばす
    const R = Math.ceil(r), A = 0.55 * S.brush.dalpha / 100;
    walkQ(from, a, mid, Math.max(0.5, r * 0.15), (px, py) => { const sp = ST.sp || [px, py], pc = patch(ST.canvas, sp[0], sp[1], R); clipSoft(pc, r, 0.2); x.globalAlpha = A; x.drawImage(pc, px - R, py - R); ST.sp = [px, py]; });
  } else if (kind.startsWith('c:')) customSeg(x, from, a, mid, r);   // じぶんのペン
  else {
    x.lineCap = x.lineJoin = 'round'; x.lineWidth = r * 2;
    if (kind === 'eraser') { x.globalCompositeOperation = 'destination-out'; x.strokeStyle = '#000'; }
    else { x.strokeStyle = kind === 'white' ? '#ffffff' : S.color; if (kind === 'neon') { x.shadowColor = S.color; x.shadowBlur = r * 3; x.lineWidth = r * 1.4; } }
    if (kind === 'dash') { const sl = Math.hypot(a.x - from[0], a.y - from[1]) + Math.hypot(mid[0] - a.x, mid[1] - a.y); x.setLineDash([r * 2, r * 4.2]); x.lineDashOffset = -(ST.dist || 0); ST.dist = (ST.dist || 0) + sl; }
    x.beginPath(); x.moveTo(from[0], from[1]); x.quadraticCurveTo(a.x, a.y, mid[0], mid[1]); x.stroke();
    if (kind === 'outline') { const c = ST.core.getContext('2d'); c.lineCap = c.lineJoin = 'round'; c.strokeStyle = '#ffffff'; c.lineWidth = r * 1.05; c.beginPath(); c.moveTo(from[0], from[1]); c.quadraticCurveTo(a.x, a.y, mid[0], mid[1]); c.stroke(); }
    if (kind === 'eraser' && ST.mx != null) { x.translate(ST.mx * 2, 0); x.scale(-1, 1); x.stroke(); }
    if (kind === 'neon') { const c = ST.core.getContext('2d'); c.lineCap = c.lineJoin = 'round'; c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = r * 0.5; c.beginPath(); c.moveTo(from[0], from[1]); c.quadraticCurveTo(a.x, a.y, mid[0], mid[1]); c.stroke(); }
  }
  x.restore(); ST.mid = mid; ST.lastW = w;
  if (!DIRECT[kind] && !ST.batch) composeDraw();
};
const drawDot = (cx0, cy0) => {
  const kind = penKind(), r = ST.r * (ST.lastW ?? 1);
  if (kind === 'eraser') { const x = ST.canvas.getContext('2d'); x.save(); x.globalCompositeOperation = 'destination-out'; x.beginPath(); x.arc(cx0, cy0, r, 0, 7); if (ST.mx != null) x.arc(ST.mx * 2 - cx0, cy0, r, 0, 7); x.fill(); x.restore(); return; }
  if (kind === 'smudge') { ST.sp = [cx0, cy0]; return; }
  if (kind === 'sumi' || kind === 'oil') return;
  const x = ST.tmp.getContext('2d'); x.save(); x.fillStyle = S.color;
  if (kind === 'spray') sprayAt(x, cx0, cy0, r);
  else if (kind === 'air') airAt(x, cx0, cy0, r);
  else if (kind === 'sparkle') sparkAt(x, cx0, cy0, r);
  else if (kind === 'glitter') glitterAt(x, cx0, cy0, r);
  else if (kind === 'dots' || kind === 'hearts') { stampShape(x, kind, cx0, cy0, r); ST.acc = 0; }
  else if (kind === 'calli' || kind === 'flat' || kind === 'gouache') { /* 線を引きはじめてから */ }
  else if (kind === 'outline') { x.beginPath(); x.arc(cx0, cy0, r, 0, 7); x.fill(); const c = ST.core.getContext('2d'); c.fillStyle = '#fff'; c.beginPath(); c.arc(cx0, cy0, r * 0.52, 0, 7); c.fill(); }
  else if (kind === 'rainbow') { x.fillStyle = 'hsl(0,85%,60%)'; x.beginPath(); x.arc(cx0, cy0, r, 0, 7); x.fill(); }
  else if (kind === 'white') { x.fillStyle = '#fff'; x.beginPath(); x.arc(cx0, cy0, r, 0, 7); x.fill(); }
  else if (kind.startsWith('c:')) customSeg(x, [cx0, cy0], { x: cx0, y: cy0 }, [cx0, cy0], r, true);
  else { if (kind === 'neon') { x.shadowColor = S.color; x.shadowBlur = r * 3; } x.beginPath(); x.arc(cx0, cy0, kind === 'neon' ? r * 0.7 : r, 0, 7); x.fill(); if (kind === 'neon') { const c = ST.core.getContext('2d'); c.fillStyle = 'rgba(255,255,255,.9)'; c.beginPath(); c.arc(cx0, cy0, r * 0.25, 0, 7); c.fill(); } }
  x.restore(); ST.lw = r; if (!ST.batch) composeDraw();
};
// ペンの見本(本物と同じしくみで、小さく描く)
const PEN_GROUPS = [['スケッチ', ['pencil', 'pencil4b', 'mech', 'cpencil', 'charcoal', 'chalk']], ['インク', ['pen', 'milli', 'ball', 'gpen', 'maru', 'kabura', 'brushpen', 'fude', 'sumi', 'calli', 'magic']], ['ペイント', ['water', 'wet', 'gouache', 'oil', 'flat', 'air', 'crayon', 'smudge']], ['漫画', ['tone', 'white', 'dash']], ['とくべつ', ['marker', 'outline', 'neon', 'glitter', 'rainbow', 'dots', 'hearts', 'spray', 'sparkle']]];
const penPrev = {};
const penPreview = k => {
  const n = parseInt(S.color.slice(1), 16), lum = 0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255), col = lum > 215 ? '#2b2a33' : S.color, key = k + col;
  if (penPrev[key]) return penPrev[key];
  const W = 200, H = 56, keep = { ST, sub: S.sub, pen: S.pen, color: S.color };
  S.sub = 'brush'; S.pen = k; S.color = col;
  const c = mk(W, H), before = mk(W, H);
  if (k === 'smudge') { const bx = before.getContext('2d'); ['#e8547f', '#ffd36e', '#8cbcff'].forEach((cc, i) => { bx.fillStyle = cc; bx.fillRect(0, 8 + i * 14, W, 12); }); c.getContext('2d').drawImage(before, 0, 0); }
  ST = { canvas: c, before, tmp: mk(W, H), core: k === 'neon' || k === 'outline' ? mk(W, H) : null, r: Math.min(S.psize[k] || 8, 14) / 2 * (['air', 'water', 'wet', 'spray', 'sparkle', 'smudge', 'oil', 'chalk', 'glitter', 'tone', 'gouache', 'flat'].includes(k) ? 1.4 : 1) };
  const pts = []; for (let i = 0; i <= 28; i++) { const t = i / 28; pts.push({ x: 16 + t * (W - 32), y: H / 2 + Math.sin(t * Math.PI * 2) * H * 0.2, pr: 0.2 + Math.sin(t * Math.PI) * 0.8 }); }
  ST.last = pts[0]; ST.lastW = widthF(pts[0], 0); drawDot(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) { drawSeg(pts[i], widthF(pts[i], 9)); ST.last = pts[i]; }
  drawSeg(pts[pts.length - 1], END_W[k] ?? ST.lastW, true);
  const url = c.toDataURL(); ST = keep.ST; S.sub = keep.sub; S.pen = keep.pen; S.color = keep.color;
  return (penPrev[key] = url);
};
const penName = k => k.startsWith('c:') ? (customOf(k) || { name: 'じぶんのペン' }).name : (PENS.find(p => p[0] === k) || [, k])[1];
const choosePen = k => { S.pen = k; showOpts(); };
const usedPen = k => { if (S.recent[0] === k) return; S.recent = [k, ...S.recent.filter(x => x !== k)].slice(0, 6); try { localStorage.setItem('shashin-recent', JSON.stringify(S.recent)); } catch {} if (S.mode === 'draw') showOpts(); };
const penSheet = () => openSheet(`<div class="sh">ペンをえらぶ</div>${[...PEN_GROUPS, ['じぶんのペン', S.customs.map(c => 'c:' + c.id)]].map(([g, ks]) => `<div class="lab">${g}</div><div class="pengrid">${ks.map(k => `<button class="penb ${k === S.pen ? 'on' : ''}" data-a="pen" data-v="${k}"><img src="${penPreview(k)}" alt=""><span>${esc(penName(k))}</span></button>`).join('')}${g === 'じぶんのペン' ? '<button class="penb newpen" data-a="newpen"><b>＋</b><span>ペンを作る</span></button>' : ''}</div>`).join('')}`,
  { pen: v => { closeSheet(); choosePen(v); toast(penName(v) + 'にしました'); }, newpen: () => penEditor(null) }, { light: true });
// スポイト: 画面の色をとる
const eyedrop = p => {
  const d = cx.getImageData(Math.round(p.x * dpr), Math.round(p.y * dpr), 1, 1).data;
  S.color = '#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join('');
  S.sub = 'brush'; setMode('draw', true); toast('この色をとりました');
};
// ぬりつぶし: 画面に見えている線(どの紙・写真でも)で囲まれた内側だけをぬる
const dilate = (m, W, H, g) => {   // 0/1 の図を g だけ太らせる
  if (g <= 0) return m;
  const t = new Uint8Array(W * H), o = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) { let c = 0; const r = y * W; for (let x = 0; x < Math.min(g, W); x++) c += m[r + x]; for (let x = 0; x < W; x++) { if (x + g < W) c += m[r + x + g]; if (x - g - 1 >= 0) c -= m[r + x - g - 1]; t[r + x] = c > 0 ? 1 : 0; } }
  for (let x = 0; x < W; x++) { let c = 0; for (let y = 0; y < Math.min(g, H); y++) c += t[y * W + x]; for (let y = 0; y < H; y++) { if (y + g < H) c += t[(y + g) * W + x]; if (y - g - 1 >= 0) c -= t[(y - g - 1) * W + x]; o[y * W + x] = c > 0 ? 1 : 0; } }
  return o;
};
const bucket = (L, p) => {
  const rt = RT.get(L.id), q = toProj(p.x, p.y), l = toLocal(L, q.x, q.y), sx = Math.floor(l.x), sy = Math.floor(l.y), W = L.iw, H = L.ih, N = W * H;
  if (sx < 0 || sy < 0 || sx >= W || sy >= H) return;
  // 見えているレイヤー全部を、この紙の向き・大きさで描いて境目にする
  const ref = mk(W, H), rx = ref.getContext('2d');
  rx.translate(W / 2, H / 2); rx.scale(1 / (L.s * (L.fx || 1)), 1 / (L.s * (L.fy || 1))); rx.rotate(-(L.r || 0)); rx.translate(-L.x, -L.y);
  P.layers.forEach(x => drawLayer(rx, x));
  const d = rx.getImageData(0, 0, W, H).data, s0 = (sy * W + sx) * 4, a0 = d[s0 + 3] / 255, c0 = [d[s0] * a0, d[s0 + 1] * a0, d[s0 + 2] * a0, d[s0 + 3]];
  const diff = i => { const a = d[i + 3] / 255, dr = d[i] * a - c0[0], dg = d[i + 1] * a - c0[1], db = d[i + 2] * a - c0[2], da = d[i + 3] - c0[3]; return dr * dr + dg * dg + db * db + da * da; };
  const T = 48 * 48 * 3, bar = new Uint8Array(N), core = new Uint8Array(N);
  for (let i = 0; i < N; i++) { const v = diff(i * 4); if (v > T) bar[i] = 1; if (v > T * 6) core[i] = 1; }
  // すき間をふさぐ: 線を少し太らせてから流しこむ
  let g = Math.round(S.brush.gap / (S.view.s * L.s)), barG = dilate(bar, W, H, g);
  if (barG[sy * W + sx]) { g = 0; barG = bar; }   // 線のすぐ近くをタップしたとき
  const reg = new Uint8Array(N), st = new Int32Array(N); let sp = 0, n = 0; st[sp++] = sy * W + sx; reg[sy * W + sx] = 1;
  while (sp) {
    const k = st[--sp]; n++; const x = k % W;
    if (x > 0 && !reg[k - 1] && !barG[k - 1]) { reg[k - 1] = 1; st[sp++] = k - 1; }
    if (x < W - 1 && !reg[k + 1] && !barG[k + 1]) { reg[k + 1] = 1; st[sp++] = k + 1; }
    if (k >= W && !reg[k - W] && !barG[k - W]) { reg[k - W] = 1; st[sp++] = k - W; }
    if (k < N - W && !reg[k + W] && !barG[k + W]) { reg[k + W] = 1; st[sp++] = k + W; }
  }
  // ふさいだ分だけ線のきわまで広げる(線の真ん中はこえない)
  const grown = dilate(reg, W, H, g + 1), out = new ImageData(W, H), o = out.data;
  const hx = parseInt(S.color.slice(1), 16), cr = hx >> 16, cg = (hx >> 8) & 255, cb = hx & 255; let area = 0;
  for (let i = 0; i < N; i++) if (grown[i] && !core[i]) { o[i * 4] = cr; o[i * 4 + 1] = cg; o[i * 4 + 2] = cb; o[i * 4 + 3] = 255; area++; }
  if (!area) return;
  const regC = mk(W, H); regC.getContext('2d').putImageData(out, 0, 0);
  const nc = mk(W, H), x = nc.getContext('2d'); x.drawImage(regC, 0, 0); x.drawImage(rt.src, 0, 0);   // この紙の線は上に
  rt.src = nc; rt.srcSaved = false; touch(L, true); paint(); commit();
  if (area > N * 0.9) toast('線にすき間があると外までぬれます。「↶」でもどして、線をつなげるか「すき間」を大きくしてください');
};
const dabAt = (x, y) => {
  if (DRAWS.includes(S.sub)) return drawDot(x, y);
  const { canvas } = ST, r = ST.r, hard = S.brush.hard / 100, str = S.brush.str / 100, ctx = canvas.getContext('2d'), sub = S.sub;
  if (sub === 'remove') softDab(ctx, x, y, r, 0.85, 'rgba(255,50,90,1)');
  else if (sub === 'erase') { ctx.save(); ctx.globalCompositeOperation = 'destination-out'; softDab(ctx, x, y, r, hard, 'rgba(0,0,0,1)'); ctx.restore(); }
  else if (sub === 'restore') softDab(ctx, x, y, r, hard, 'rgba(255,255,255,1)');
  else if (sub === 'heal' || sub === 'blurb') {   // まわりをぼかして、なじませる
    const R = Math.ceil(r * (sub === 'heal' ? 2.2 : 1.6)), pc = patch(canvas, x, y, R), b = blurCanvas(pc, sub === 'heal' ? 0.3 : 0.06 + str * 0.12);
    clipSoft(b, r, hard);
    ctx.save(); ctx.globalAlpha = sub === 'heal' ? 0.35 + str * 0.6 : 0.5 + str * 0.5; ctx.drawImage(b, x - R, y - R); ctx.restore();
  } else if (sub === 'mosaic') {
    const R = Math.ceil(r), cell = Math.max(4, Math.round(r / 4)), pc = patch(canvas, x, y, R), sm = mk(R * 2 / cell, R * 2 / cell);
    sm.getContext('2d').drawImage(pc, 0, 0, sm.width, sm.height); const c2 = mk(R * 2, R * 2), x2 = c2.getContext('2d'); x2.imageSmoothingEnabled = false; x2.drawImage(sm, 0, 0, R * 2, R * 2);
    clipSoft(c2, r, Math.max(0.85, hard)); ctx.drawImage(c2, x - R, y - R);
  } else if (sub === 'clone' && ST.off) {
    const R = Math.ceil(r), pc = patch(ST.orig, x + ST.off.x, y + ST.off.y, R); clipSoft(pc, r, hard); ctx.drawImage(pc, x - R, y - R);
  } else if (sub === 'dodge' || sub === 'burn') {
    ctx.save(); ctx.globalCompositeOperation = 'soft-light'; softDab(ctx, x, y, r, hard, sub === 'dodge' ? `rgba(255,255,255,${0.08 + str * 0.25})` : `rgba(0,0,0,${0.08 + str * 0.25})`); ctx.restore();
  }
};
const endStroke = () => {
  if (ST.rm) return removeApply();
  if (S.sub === 'brush') usedPen(S.pen);
  if (DRAWS.includes(S.sub) && ST.raw) drawSeg(ST.raw, S.sub === 'brush' && END_W[S.pen] ? END_W[S.pen] : ST.lastW ?? 1, true);   // 最後まで線をのばす(筆は細くはらう)
  const { L, rt } = ST; if (ST.onMask) rt.maskSaved = false; else rt.srcSaved = false;
  touch(L, !ST.onMask); ST = null; paint(); commit();
};
const cancelStroke = () => { if (!ST) return; if (ST.rm) { ST = null; G = null; return paint(); } const { rt } = ST; if (ST.onMask) rt.mask = ST.before; else rt.src = ST.before; touch(ST.L, true); ST = null; G = null; paint(); };

/* えらんで取り出す: タップしたものをAIで見つける(写真は外に送らない) */
let isegP = null;
const getISeg = () => isegP || (isegP = (async () => {
  const { m, files } = await mpFiles();
  return m.InteractiveSegmenter.createFromOptions(files, { baseOptions: { modelAssetPath: new URL('mp/magic_touch.tflite', location.href).href, delegate: 'CPU' }, outputCategoryMask: false, outputConfidenceMasks: true });
})().catch(e => { isegP = null; throw e; }));
const pickTap = async (L, p) => {
  const q = toProj(p.x, p.y), l = toLocal(L, q.x, q.y), nx = l.x / L.iw, ny = l.y / L.ih;
  if (nx < 0 || ny < 0 || nx > 1 || ny > 1) return toast('写真の上をタップしてください');
  const rt = RT.get(L.id);
  if (!S.pick || S.pick.L !== L || S.pick.src !== rt.src) S.pick = { L, src: rt.src, pts: [], prob: null };
  const K = S.pick;
  busy(true, K.pts.length ? '探しています…' : 'えらんだものを探しています…<br>(はじめては少し時間がかかります)');
  try {
    const seg = await getISeg();
    if (!K.small) { const k = Math.min(1, 1024 / Math.max(L.iw, L.ih)); K.small = mk(L.iw * k, L.ih * k); K.small.getContext('2d').drawImage(rt.src, 0, 0, K.small.width, K.small.height); }
    let prob = null, pw = 0, ph = 0;
    seg.segment(K.small, { keypoint: { x: nx, y: ny } }, res => {
      const ms = res.confidenceMasks; pw = ms[0].width; ph = ms[0].height;
      const arrs = ms.map(m => m.getAsFloat32Array()), ix = Math.min(pw - 1, Math.floor(nx * pw)) + Math.min(ph - 1, Math.floor(ny * ph)) * pw;
      let best = arrs[arrs.length - 1]; for (const a of arrs) if (a[ix] > best[ix]) best = a;
      prob = Float32Array.from(best); if (prob[ix] < 0.5 && arrs.length === 1) for (let i = 0; i < prob.length; i++) prob[i] = 1 - prob[i];
    });
    if (K.prob && K.prob.length === prob.length) for (let i = 0; i < prob.length; i++) K.prob[i] = Math.max(K.prob[i], prob[i]); else K.prob = prob;
    K.pw = pw; K.ph = ph; K.pts.push([nx, ny]);
    K.mask = refineToMask(L, K.prob, pw, ph, K.pts);
    const t = copyCanvas(K.mask), tx = t.getContext('2d'); tx.globalCompositeOperation = 'source-in'; tx.fillStyle = 'rgba(61,109,242,.5)'; tx.fillRect(0, 0, t.width, t.height); K.tint = t;
    if (S.sub === 'areapick') { setArea(L, K.mask, 'pick'); busy(false); showOpts(); return hint('青い所にだけ修正がかかります。足りなければほかの部分もタップ'); }
    busy(false); setMode('cut', true); paint(); hint('青いところを取り出します。足りなければほかの部分もタップ');
  } catch (e) { console.error(e); busy(false); toast('うまく動きませんでした。電波のよいところでもう一度ためしてください'); }
};
const pickApply = extract => {
  const { L, mask } = S.pick, rt = RT.get(L.id), nm = copyCanvas(mask);
  if (rt.mask) { const x = nm.getContext('2d'); x.globalCompositeOperation = 'destination-in'; x.drawImage(rt.mask, 0, 0); }
  S.pick = null;
  if (extract) {   // 新しいレイヤーとして取り出す(元の写真はそのまま)
    const c = JSON.parse(JSON.stringify(L)); c.id = uid(); c.name = 'とりだし'; c.mask = null; c.area = null; c.areaKind = null; c.areaInv = false;
    RT.set(c.id, { src: rt.src, mask: nm, out: null, fin: null, dirty: true, adjDirty: true, srcSaved: false, maskSaved: false });
    P.layers.splice(P.layers.indexOf(L) + 1, 0, c); S.sel = c.id; setMode('move', true); paint(); commit();
    toast('取り出しました。指で動かせます(元の写真は下に残っています)。修正の「ドット絵」でドットにもできます');
  } else {
    rt.mask = nm; rt.maskSaved = false; touch(L); S.sub = 'erase'; setMode('cut', true); paint(); commit();
    toast('えらんだものだけ残しました');
  }
};

/* 人だけ残す(端末の中のAIで人を見つける。写真は外に送らない) */
let segP = null, mpF = null, faceP = null;
const mpFiles = () => mpF || (mpF = (async () => { const m = await import('./mp/vision_bundle.mjs'); return { m, files: await m.FilesetResolver.forVisionTasks(new URL('mp/wasm', location.href).href) }; })().catch(e => { mpF = null; throw e; }));
const getFace = () => faceP || (faceP = (async () => {
  const { m, files } = await mpFiles();
  return m.FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: new URL('mp/face_landmarker.task', location.href).href, delegate: 'CPU' }, runningMode: 'IMAGE', numFaces: 6, minFaceDetectionConfidence: 0.4 });
})().catch(e => { faceP = null; throw e; }));
const getSeg = () => segP || (segP = (async () => {
  const { m: { ImageSegmenter }, files } = await mpFiles();
  return ImageSegmenter.createFromOptions(files, { baseOptions: { modelAssetPath: new URL('mp/selfie_multiclass_256x256.tflite', location.href).href, delegate: 'CPU' }, runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true });
})().catch(e => { segP = null; throw e; }));
// ガイデッドフィルタ: 写真の輪郭に合わせて、AIのあらいマスクをなめらかに合わせる
const boxMean = (a, w, h, r) => {
  const W1 = w + 1, S = new Float64Array(W1 * (h + 1)), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += a[y * w + x]; S[(y + 1) * W1 + x + 1] = S[y * W1 + x + 1] + row; } }
  for (let y = 0; y < h; y++) { const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1); for (let x = 0; x < w; x++) { const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1); o[y * w + x] = (S[y1 * W1 + x1] - S[y0 * W1 + x1] - S[y1 * W1 + x0] + S[y0 * W1 + x0]) / ((y1 - y0) * (x1 - x0)); } }
  return o;
};
const guided = (I, p, w, h, r, eps) => {
  const n = w * h, Ip = new Float32Array(n), II = new Float32Array(n);
  for (let i = 0; i < n; i++) { Ip[i] = I[i] * p[i]; II[i] = I[i] * I[i]; }
  const mI = boxMean(I, w, h, r), mp = boxMean(p, w, h, r), mIp = boxMean(Ip, w, h, r), mII = boxMean(II, w, h, r), a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) { const v = mII[i] - mI[i] * mI[i]; a[i] = (mIp[i] - mI[i] * mp[i]) / (v + eps); b[i] = mp[i] - a[i] * mI[i]; }
  const ma = boxMean(a, w, h, r), mb = boxMean(b, w, h, r), q = new Float32Array(n);
  for (let i = 0; i < n; i++) q[i] = ma[i] * I[i] + mb[i];
  return q;
};
// 背景を透明に: 下の色をなくし、まだ切り抜いていなければ人を自動で切り抜く
const bgClear = async L => {
  P.bg = 'transparent'; outFmt = 'png';
  if (RT.get(L.id).mask) { paint(); commit(); return toast('背景を透明にしました。保存はPNGになります'); }
  await personCut(L);
  if (RT.get(L.id).mask) toast('背景を透明にしました。保存はPNGになります。はみ出しは消しゴムで直せます');
  else { paint(); commit(); }
};
// AIのあらいマスクを、写真の輪郭に合わせたきれいなマスクにする(seeds: タップした点 0〜1)
const refineToMask = (L, prob, pw, ph, seeds) => {
  const rt = RT.get(L.id);
  const wk = Math.min(1, 900 / Math.max(L.iw, L.ih)), w = Math.max(1, Math.round(L.iw * wk)), h = Math.max(1, Math.round(L.ih * wk));
  const pc = mk(pw, ph), pd = new ImageData(pw, ph); for (let i = 0; i < prob.length; i++) pd.data[i * 4 + 3] = prob[i] * 255; pc.getContext('2d').putImageData(pd, 0, 0);
  const pu = mk(w, h), pux = pu.getContext('2d'); pux.imageSmoothingQuality = 'high'; pux.drawImage(pc, 0, 0, w, h);
  const g = mk(w, h), gx = g.getContext('2d'); gx.drawImage(rt.src, 0, 0, w, h);
  const gd = gx.getImageData(0, 0, w, h).data, ud = pux.getImageData(0, 0, w, h).data, n = w * h, I = new Float32Array(n), p = new Float32Array(n);
  for (let i = 0; i < n; i++) { I[i] = (0.3 * gd[i * 4] + 0.59 * gd[i * 4 + 1] + 0.11 * gd[i * 4 + 2]) / 255; p[i] = ud[i * 4 + 3] / 255; }
  const q = guided(I, p, w, h, Math.max(2, Math.round(Math.max(w, h) / 120)), 1e-3);
  // はなれた小さなかたまり(背景の消し残し)を取りのぞく
  const lab = new Int32Array(n), sizes = [0]; let id = 0;
  for (let i0 = 0; i0 < n; i0++) {
    if (lab[i0] || q[i0] < 0.5) continue; id++; let c = 0; const st = [i0]; lab[i0] = id;
    while (st.length) { const k2 = st.pop(); c++; const x2 = k2 % w, y2 = (k2 / w) | 0;
      for (const j of [x2 > 0 ? k2 - 1 : -1, x2 < w - 1 ? k2 + 1 : -1, y2 > 0 ? k2 - w : -1, y2 < h - 1 ? k2 + w : -1]) if (j >= 0 && !lab[j] && q[j] >= 0.5) { lab[j] = id; st.push(j); } }
    sizes.push(c);
  }
  let keep;
  if (seeds) {   // タップしたところをふくむかたまりだけ残す
    const hit = new Set(); seeds.forEach(([sx, sy]) => { const cx0 = Math.round(sx * (w - 1)), cy0 = Math.round(sy * (h - 1)), rr = Math.max(2, Math.round(Math.max(w, h) / 80)); for (let y = cy0 - rr; y <= cy0 + rr; y++) for (let x = cx0 - rr; x <= cx0 + rr; x++) if (x >= 0 && y >= 0 && x < w && y < h && lab[y * w + x]) hit.add(lab[y * w + x]); });
    const big = Math.max(...sizes); keep = sizes.map((c, i) => hit.size ? hit.has(i) : c === big);
  } else { const big = Math.max(...sizes); keep = sizes.map(c => c >= big * 0.08); }
  // 消すかたまりのまわりの、うすい部分もいっしょに消す
  const kill = new Float32Array(n); for (let i = 0; i < n; i++) if (lab[i] && !keep[lab[i]]) kill[i] = 1;
  const kb = boxMean(kill, w, h, Math.max(2, Math.round(Math.max(w, h) / 100)));
  for (let i = 0; i < n; i++) if (kb[i] > 0) q[i] *= 1 - Math.min(1, kb[i] * 10);
  const od = new ImageData(w, h);
  for (let i = 0; i < n; i++) { let v = (q[i] - 0.3) / 0.4; v = v < 0 ? 0 : v > 1 ? 1 : v; v = v * v * (3 - 2 * v); od.data[i * 4] = od.data[i * 4 + 1] = od.data[i * 4 + 2] = 255; od.data[i * 4 + 3] = v * 255; }
  const oc = mk(w, h); oc.getContext('2d').putImageData(od, 0, 0);
  const nm = mk(L.iw, L.ih), x = nm.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(oc, 0, 0, L.iw, L.ih);
  return nm;
};
const personCut = async L => {
  const rt = RT.get(L.id);
  busy(true, '人を探しています…<br>(はじめては少し時間がかかります)');
  try {
    const seg = await getSeg();
    // AIに渡す画像(小さめ)
    const k = Math.min(1, 1024 / Math.max(L.iw, L.ih)), small = mk(L.iw * k, L.ih * k); small.getContext('2d').drawImage(rt.src, 0, 0, small.width, small.height);
    let prob = null, pw = 0, ph = 0;
    seg.segment(small, res => { const m = res.confidenceMasks[0]; pw = m.width; ph = m.height; const bg = m.getAsFloat32Array(); prob = new Float32Array(bg.length); for (let i = 0; i < bg.length; i++) prob[i] = 1 - bg[i]; });
    let found = 0; for (let i = 0; i < prob.length; i++) if (prob[i] > 0.5) found++;
    if (found < prob.length * 0.015) { busy(false); return toast('人が見つかりませんでした。消しゴムや「色で消す」を使ってください'); }
    const nm = refineToMask(L, prob, pw, ph), x = nm.getContext('2d');
    if (rt.mask) { x.globalCompositeOperation = 'destination-in'; x.drawImage(rt.mask, 0, 0); }
    rt.mask = nm; rt.maskSaved = false; touch(L); paint(); commit();
    busy(false); toast('人だけ残しました。はみ出しは消しゴム、足りないところは「もどす」で直せます');
  } catch (e) {
    console.error(e); busy(false); toast('うまく動きませんでした。電波のよいところでもう一度ためしてください');
  }
};

/* ---------- 盛る ---------- */
// ゆがみブラシの1回分: まわりの画素を (vx, vy) の向きに押す
const pushDab = (c, cx0, cy0, vx, vy, r, str) => {
  const R = Math.ceil(r), x0 = Math.max(0, Math.floor(cx0 - R)), y0 = Math.max(0, Math.floor(cy0 - R)), x1 = Math.min(c.width, Math.ceil(cx0 + R)), y1 = Math.min(c.height, Math.ceil(cy0 + R)), w = x1 - x0, h = y1 - y0;
  if (w < 2 || h < 2) return;
  const ctx = c.getContext('2d'), D = ctx.getImageData(x0, y0, w, h), src = new Uint8ClampedArray(D.data), o = D.data, k = 0.9 * str;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x + x0 - cx0, dy = y + y0 - cy0, t = 1 - (dx * dx + dy * dy) / (r * r); if (t <= 0) continue;
    const f = t * t * k, sx = clamp(x - vx * f, 0, w - 1.001), sy = clamp(y - vy * f, 0, h - 1.001), ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy, i = (y * w + x) * 4;
    for (let ch = 0; ch < 4; ch++) { const a = src[(iy * w + ix) * 4 + ch], b = src[(iy * w + ix + 1) * 4 + ch], cc = src[((iy + 1) * w + ix) * 4 + ch], d = src[((iy + 1) * w + ix + 1) * 4 + ch]; o[i + ch] = (a * (1 - fx) + b * fx) * (1 - fy) + (cc * (1 - fx) + d * fx) * fy; }
  }
  ctx.putImageData(D, x0, y0);
};
// 顔の点の番号 (MediaPipe Face Mesh)
const FM = {
  eyeL: [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7], eyeR: [263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249],
  browL: [70, 63, 105, 66, 107, 55, 65, 52, 53, 46], browR: [300, 293, 334, 296, 336, 285, 295, 282, 283, 276],
  lipO: [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146], lipI: [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95],
  jawL: [234, 93, 132, 58, 172, 136, 150, 149, 176], jawR: [454, 323, 361, 288, 397, 365, 379, 378, 400],
};
const poly = (x, f, idx) => { x.beginPath(); idx.forEach((i, n) => n ? x.lineTo(f[i][0], f[i][1]) : x.moveTo(f[i][0], f[i][1])); x.closePath(); };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const avgPt = (f, idx) => idx.reduce((s, i) => [s[0] + f[i][0] / idx.length, s[1] + f[i][1] / idx.length], [0, 0]);
// 顔と肌を見つける(写真が変わるまで覚えておく)
const analyze = async L => {
  const rt = RT.get(L.id); if (rt.ana && rt.ana.src === rt.src) return rt.ana;
  const [seg, fl] = await Promise.all([getSeg(), getFace()]);
  const k = Math.min(1, 1280 / Math.max(L.iw, L.ih)), sm = mk(L.iw * k, L.ih * k); sm.getContext('2d').drawImage(rt.src, 0, 0, sm.width, sm.height);
  const faces = (fl.detect(sm).faceLandmarks || []).map(f => f.map(p => [p.x, p.y]));
  let prob = null, pw = 0, ph = 0;
  seg.segment(sm, res => { const ms = res.confidenceMasks; pw = ms[0].width; ph = ms[0].height; const a = ms[2].getAsFloat32Array(), b = ms[3].getAsFloat32Array(); prob = new Float32Array(a.length); for (let i = 0; i < a.length; i++) prob[i] = Math.min(1, a[i] + b[i]); });
  // 肌のマスクを写真の輪郭に合わせる
  const wk = Math.min(1, 900 / Math.max(L.iw, L.ih)), w = Math.max(1, Math.round(L.iw * wk)), h = Math.max(1, Math.round(L.ih * wk)), n = w * h;
  const pc = mk(pw, ph), pd = new ImageData(pw, ph); for (let i = 0; i < prob.length; i++) pd.data[i * 4 + 3] = prob[i] * 255; pc.getContext('2d').putImageData(pd, 0, 0);
  const pu = mk(w, h), pux = pu.getContext('2d'); pux.imageSmoothingQuality = 'high'; pux.drawImage(pc, 0, 0, w, h);
  const g = mk(w, h), gx = g.getContext('2d'); gx.drawImage(rt.src, 0, 0, w, h);
  const gd = gx.getImageData(0, 0, w, h).data, ud = pux.getImageData(0, 0, w, h).data, I = new Float32Array(n), p = new Float32Array(n);
  for (let i = 0; i < n; i++) { I[i] = (0.3 * gd[i * 4] + 0.59 * gd[i * 4 + 1] + 0.11 * gd[i * 4 + 2]) / 255; p[i] = ud[i * 4 + 3] / 255; }
  const q = guided(I, p, w, h, Math.max(2, Math.round(Math.max(w, h) / 150)), 1e-3), od = new ImageData(w, h);
  for (let i = 0; i < n; i++) { let v = (q[i] - 0.25) / 0.35; v = v < 0 ? 0 : v > 1 ? 1 : v; od.data[i * 4] = od.data[i * 4 + 1] = od.data[i * 4 + 2] = 255; od.data[i * 4 + 3] = v * v * (3 - 2 * v) * 255; }
  const skin = mk(w, h), sx = skin.getContext('2d'); sx.putImageData(od, 0, 0);
  // 目・まゆ・くちびるは、なめらかにしない
  sx.globalCompositeOperation = 'destination-out'; sx.fillStyle = sx.strokeStyle = '#000'; sx.lineJoin = 'round';
  faces.forEach(f0 => {
    const f = f0.map(([x, y]) => [x * w, y * h]), ew = dist(f[33], f[133]);
    for (const idx of [FM.eyeL, FM.eyeR, FM.browL, FM.browR, FM.lipO]) { poly(sx, f, idx); sx.lineWidth = ew * (idx === FM.lipO ? 0.15 : 0.35); sx.fill(); sx.stroke(); }
  });
  rt.ana = { src: rt.src, faces, skin: blurCanvas(skin, 0.004) };
  return rt.ana;
};
// 肌をなめらかに・明るく
const smoothSkin = (c, skinC, amt, bright) => {
  const W = c.width, H = c.height, m = mk(W, H), mx = m.getContext('2d'); mx.imageSmoothingQuality = 'high'; mx.drawImage(skinC, 0, 0, W, H);
  const md = mx.getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (md[(y * W + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return false;
  const r = Math.max(2, Math.round(Math.max(W, H) / 260 * (0.6 + amt))), pad = r * 3;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);
  const w = x1 - x0 + 1, h = y1 - y0 + 1, n = w * h, ctx = c.getContext('2d'), D = ctx.getImageData(x0, y0, w, h), d = D.data, eps = Math.pow(0.02 + amt * 0.06, 2);
  const mk1 = new Float32Array(n); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) mk1[y * w + x] = md[((y + y0) * W + x + x0) * 4 + 3] / 255;
  const res = [];
  for (let ch = 0; ch < 3; ch++) {   // 輪郭を残すぼかし(ガイデッドフィルタ)
    const I = new Float32Array(n), II = new Float32Array(n); for (let i = 0; i < n; i++) { I[i] = d[i * 4 + ch] / 255; II[i] = I[i] * I[i]; }
    if (amt <= 0) { res.push(I); continue; }
    const mI = boxMean(I, w, h, r), mII = boxMean(II, w, h, r), a = new Float32Array(n), b = new Float32Array(n);
    for (let i = 0; i < n; i++) { const v = mII[i] - mI[i] * mI[i]; a[i] = v / (v + eps); b[i] = mI[i] * (1 - a[i]); }
    const ma = boxMean(a, w, h, r), mb = boxMean(b, w, h, r), q = new Float32Array(n); for (let i = 0; i < n; i++) q[i] = ma[i] * I[i] + mb[i];
    res.push(q.map((v, i) => I[i] + (v - I[i]) * amt * 0.9));
  }
  const bk = bright * 0.22;
  for (let i = 0; i < n; i++) {
    const mm = mk1[i]; if (mm <= 0) continue;
    for (let ch = 0; ch < 3; ch++) {
      let v = res[ch][i]; if (bk) v = v + (1 - v) * bk * (ch === 2 ? 1.15 : 1);   // 少し青みを足して透明感
      d[i * 4 + ch] = d[i * 4 + ch] + (v * 255 - d[i * 4 + ch]) * mm;
    }
  }
  ctx.putImageData(D, x0, y0); return true;
};
// 顔の形: 目を大きく・小顔・あご
const warpFaces = (c, faces, b) => {
  const W = c.width, H = c.height, ctx = c.getContext('2d');
  faces.forEach(f => {
    const fw = dist(f[234], f[454]), nose = f[1], cxl = (f[234][0] + f[454][0]) / 2, terms = [];
    if (b.eyes) for (const [idx, iris] of [[FM.eyeL, 468], [FM.eyeR, 473]]) { const ctr = f[iris] || avgPt(f, idx), ew = dist(f[idx[0]], f[idx[8]]); terms.push({ t: 'scale', c: ctr, R: ew * 1.15, s: b.eyes / 100 * 0.32 }); }
    if (b.slim) for (const i of [...FM.jawL, ...FM.jawR]) { const q = f[i]; terms.push({ t: 'move', c: q, R: fw * 0.22, v: [(cxl - q[0]) * 0.13 * b.slim / 100, (nose[1] - q[1]) * 0.04 * b.slim / 100] }); }
    if (b.chin) { const q = f[152]; terms.push({ t: 'move', c: q, R: fw * 0.32, v: [0, (nose[1] - q[1]) * 0.1 * b.chin / 100] }); }
    if (!terms.length) return;
    let bx0 = W, by0 = H, bx1 = 0, by1 = 0; terms.forEach(t => { bx0 = Math.min(bx0, t.c[0] - t.R); by0 = Math.min(by0, t.c[1] - t.R); bx1 = Math.max(bx1, t.c[0] + t.R); by1 = Math.max(by1, t.c[1] + t.R); });
    bx0 = Math.max(0, Math.floor(bx0)); by0 = Math.max(0, Math.floor(by0)); bx1 = Math.min(W, Math.ceil(bx1)); by1 = Math.min(H, Math.ceil(by1));
    const w = bx1 - bx0, h = by1 - by0; if (w < 2 || h < 2) return;
    const D = ctx.getImageData(bx0, by0, w, h), src = new Uint8ClampedArray(D.data), o = D.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const px = x + bx0, py = y + by0; let ox = 0, oy = 0;
      for (const t of terms) {
        const dx = px - t.c[0], dy = py - t.c[1], d2 = (dx * dx + dy * dy) / (t.R * t.R); if (d2 >= 1) continue;
        if (t.t === 'scale') { const s = t.s * (1 - d2); ox -= dx * s; oy -= dy * s; }
        else { const k = (1 - d2) * (1 - d2); ox -= t.v[0] * k; oy -= t.v[1] * k; }
      }
      if (!ox && !oy) continue;
      const sx = clamp(x + ox, 0, w - 1.001), sy = clamp(y + oy, 0, h - 1.001), ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy, i = (y * w + x) * 4;
      for (let ch = 0; ch < 4; ch++) { const a = src[(iy * w + ix) * 4 + ch], bb = src[(iy * w + ix + 1) * 4 + ch], cc = src[((iy + 1) * w + ix) * 4 + ch], dd = src[((iy + 1) * w + ix + 1) * 4 + ch]; o[i + ch] = (a * (1 - fx) + bb * fx) * (1 - fy) + (cc * (1 - fx) + dd * fx) * fy; }
    }
    ctx.putImageData(D, bx0, by0);
  });
};
const beautify = (src, ana, b) => {
  const W = src.width, H = src.height, c = copyCanvas(src), x = c.getContext('2d');
  if (b.smooth || b.bright) smoothSkin(c, ana.skin, b.smooth / 100, b.bright / 100);
  const faces = ana.faces.map(f => f.map(([px, py]) => [px * W, py * H]));
  faces.forEach(f => {
    const fw = dist(f[234], f[454]);
    if (b.blush) for (const i of [50, 280]) {   // チーク
      const q = f[i], r = fw * 0.15, g = x.createRadialGradient(q[0], q[1], 0, q[0], q[1], r);
      g.addColorStop(0, `rgba(255,105,130,${0.5 * b.blush / 100})`); g.addColorStop(1, 'rgba(255,105,130,0)');
      x.save(); x.globalCompositeOperation = 'multiply'; x.fillStyle = g; x.fillRect(q[0] - r, q[1] - r, r * 2, r * 2); x.restore();
    }
    if (b.lip) {   // リップ
      const t = mk(W, H), tx = t.getContext('2d'); tx.beginPath();
      FM.lipO.forEach((i, n) => n ? tx.lineTo(f[i][0], f[i][1]) : tx.moveTo(f[i][0], f[i][1])); tx.closePath();
      FM.lipI.forEach((i, n) => n ? tx.lineTo(f[i][0], f[i][1]) : tx.moveTo(f[i][0], f[i][1])); tx.closePath();
      tx.fillStyle = b.lipColor; tx.fill('evenodd');
      const soft = blurCanvas(t, Math.min(0.02, fw / Math.max(W, H) * 0.02));
      x.save(); x.globalAlpha = 0.7 * b.lip / 100; x.globalCompositeOperation = 'color'; x.drawImage(soft, 0, 0); x.globalAlpha = 0.45 * b.lip / 100; x.globalCompositeOperation = 'soft-light'; x.drawImage(soft, 0, 0); x.restore();
    }
  });
  if (faces.length && (b.eyes || b.slim || b.chin)) warpFaces(c, faces, b);
  return c;
};
const BEAUTY = [['smooth', '美肌'], ['bright', '肌を明るく'], ['eyes', '目を大きく'], ['slim', '小顔'], ['chin', 'あごを短く'], ['blush', 'チーク'], ['lip', 'リップ']];
const BEAUTY_AUTO = { smooth: 55, bright: 30, eyes: 25, slim: 30, chin: 10, blush: 25, lip: 25 };
const LIPS = [['#e8547f', 'ピンク'], ['#ff7b6b', 'コーラル'], ['#c8243c', 'レッド'], ['#b85a6a', 'ローズ']];
const beautySheet = async (L, preset) => {
  const rt = RT.get(L.id);
  busy(true, '顔を探しています…<br>(はじめては少し時間がかかります)');
  let ana; try { ana = await analyze(L); } catch (e) { console.error(e); busy(false); return toast('うまく動きませんでした。電波のよいところでもう一度ためしてください'); }
  busy(false);
  const noFace = !ana.faces.length;
  const b = { smooth: 0, bright: 0, eyes: 0, slim: 0, chin: 0, blush: 0, lip: 0, lipColor: LIPS[0][0], ...(preset || {}) };
  if (noFace) { b.eyes = b.slim = b.chin = b.blush = b.lip = 0; toast('顔が見つからなかったので、美肌と明るさだけ使えます'); }
  const k = Math.min(1, 900 / Math.max(L.iw, L.ih)), small = mk(L.iw * k, L.ih * k); small.getContext('2d').drawImage(rt.src, 0, 0, small.width, small.height);
  let t, done = false;
  const prev = () => { rt.prev = beautify(small, ana, b); touch(L); draw(); };
  const html = () => `<div class="sh">${preset ? 'おまかせ盛り' : '顔を整える'}<button data-a="zero">リセット</button></div>
    ${BEAUTY.filter(([key]) => !noFace || key === 'smooth' || key === 'bright').map(([key, n]) => slider(key, n, b[key], 0, 100)).join('')}
    ${noFace ? '' : `<div class="lab">リップの色</div><div class="hs">${chips('lipc', LIPS, b.lipColor)}</div>`}
    <button class="btn" data-a="ok">決定</button><button class="btn sub" data-a="cancel">やめる</button>`;
  const apply = async () => {
    if (done) return; done = true;
    if (!BEAUTY.some(([key]) => b[key])) { rt.prev = null; touch(L); paint(); return; }
    busy(true, '仕上げています…'); await sleep(30);
    try { const out = beautify(rt.src, ana, b); rt.src = out; rt.srcSaved = false; } catch (e) { console.error(e); toast('うまく仕上げられませんでした'); }
    rt.prev = null; touch(L, true); paint(); commit(); busy(false); toast('盛りました。気になるところは「ゆがみ」で直せます');
  };
  const h = {
    ok: () => { closeSheet(); }, cancel: () => { done = true; rt.prev = null; touch(L); paint(); closeSheet(); },
    zero: () => { BEAUTY.forEach(([key]) => { b[key] = 0; }); prev(); refill(html()); },
    lipc: v => { b.lipColor = v; if (!b.lip) b.lip = 40; prev(); refill(html()); },
  };
  BEAUTY.forEach(([key]) => { h[key] = v => { b[key] = +v; clearTimeout(t); t = setTimeout(prev, 80); }; });
  openSheet(html(), h, { light: true, onClose: apply });
  prev();
};

/* 色で消す(つながった近い色を消す) */
const wand = (L, p) => {
  const rt = RT.get(L.id), q = toProj(p.x, p.y), l = toLocal(L, q.x, q.y), sx = Math.floor(l.x), sy = Math.floor(l.y);
  if (sx < 0 || sy < 0 || sx >= L.iw || sy >= L.ih) return;
  busy(true, '消しています…');
  setTimeout(() => {
    const W = L.iw, H = L.ih, d = rt.src.getContext('2d').getImageData(0, 0, W, H).data, m = rt.mask ? rt.mask.getContext('2d').getImageData(0, 0, W, H).data : null;
    const i0 = (sy * W + sx) * 4, r0 = d[i0], g0 = d[i0 + 1], b0 = d[i0 + 2], tol = S.brush.tol * S.brush.tol * 3, seen = new Uint8Array(W * H), stack = [sy * W + sx];
    const out = new ImageData(W, H), o = out.data; let n = 0;
    while (stack.length) {
      const k = stack.pop(); if (seen[k]) continue; seen[k] = 1;
      const i = k * 4, dr = d[i] - r0, dg = d[i + 1] - g0, db = d[i + 2] - b0;
      if (dr * dr + dg * dg + db * db > tol || (m && m[i + 3] < 10)) continue;
      o[i + 3] = 255; n++;
      const x = k % W, y = (k / W) | 0;
      if (x > 0) stack.push(k - 1); if (x < W - 1) stack.push(k + 1); if (y > 0) stack.push(k - W); if (y < H - 1) stack.push(k + W);
    }
    if (n) {
      const reg = mk(W, H); reg.getContext('2d').putImageData(out, 0, 0);
      const soft = blurCanvas(reg, 0.006), nm = mk(W, H), x = nm.getContext('2d');
      if (rt.mask) x.drawImage(rt.mask, 0, 0); else { x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); }
      x.globalCompositeOperation = 'destination-out'; x.drawImage(reg, 0, 0); x.drawImage(soft, 0, 0);
      rt.mask = nm; rt.maskSaved = false; touch(L); commit();
    }
    busy(false); paint(); toast(n ? '消しました。足りなければもう一度タップ' : '消せるところがありませんでした');
  }, 30);
};

/* ---------- シート: 調整・フィルター・形・ふち ---------- */
const adjustSheet = L => {
  let t;
  const html = () => `<div class="sh">調整<button data-a="reset">リセット</button></div>${slider('op', '濃さ', Math.round((L.op ?? 1) * 100), 0, 100)}${ADJS.map(([k, n, min]) => slider(k, n, L.adj[k] || 0, min ?? -100)).join('')}`;
  const done = () => { clearTimeout(t); if (!S.preview && !t) return; t = 0; S.preview = false; touch(L, true); paint(); commit(); };
  const live = k => v => { L.adj[k] = +v; S.preview = true; draw(); clearTimeout(t); t = setTimeout(done, 700); };
  const h = { op: v => { L.op = v / 100; draw(); }, opEnd: () => commit(), reset: () => { L.adj = { ...ADJ0, filter: L.adj.filter }; L.op = 1; S.preview = true; done(); refill(html()); } };
  ADJS.forEach(([k]) => { h[k] = live(k); h[k + 'End'] = done; });
  openSheet(html(), h, { light: true, onClose: () => { if (S.preview) done(); } });
};
const filterSheet = L => openSheet(`<div class="sh">フィルター</div><div class="hs">${chips('f', FILTERS, L.adj.filter || 'none')}</div><p class="note">細かい調整は「調整」でできます。</p>`, {
  f: v => { L.adj.filter = v; touch(L, true); paint(); commit(); filterSheet(L); },
}, { light: true });
const shapePath = (x, k, w, h) => {
  x.beginPath();
  if (k === 'circle') x.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, 7);
  else if (k === 'square') { const s = Math.min(w, h); x.rect((w - s) / 2, (h - s) / 2, s, s); }
  else if (k === 'round') { const r = Math.min(w, h) * 0.12; if (x.roundRect) x.roundRect(0, 0, w, h, r); else x.rect(0, 0, w, h); }
  else if (k === 'heart') { const s = Math.min(w, h), c0 = w / 2, cy = h / 2, hw = s / 2; x.moveTo(c0, cy + hw * 0.9); x.bezierCurveTo(c0 - hw * 1.25, cy + hw * 0.05, c0 - hw * 0.95, cy - hw * 0.95, c0, cy - hw * 0.4); x.bezierCurveTo(c0 + hw * 0.95, cy - hw * 0.95, c0 + hw * 1.25, cy + hw * 0.05, c0, cy + hw * 0.9); }
  else if (k === 'star') { const s = Math.min(w, h) / 2; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? s * 0.45 : s; x.lineTo(w / 2 + Math.cos(a) * rr, h / 2 + Math.sin(a) * rr + s * 0.05); } }
  else if (k === 'arch') { const r = w / 2; x.moveTo(0, h); x.lineTo(0, r); x.arc(r, r, r, Math.PI, 0); x.lineTo(w, h); }
  x.closePath();
};
const shapeSheet = L => openSheet(`<div class="sh">形で切る</div><div class="hs">${chips('sh', [['circle', 'まる'], ['square', '正方形'], ['round', '角まる'], ['heart', 'ハート'], ['star', 'ほし'], ['arch', 'アーチ']], '')}</div><p class="note">写真全体をその形に切ります。位置は「動かす」で調整してください。</p>`, {
  sh: v => { const rt = RT.get(L.id), m = mk(L.iw, L.ih), x = m.getContext('2d'); shapePath(x, v, L.iw, L.ih); x.fillStyle = '#fff'; x.fill(); if (rt.mask) { x.globalCompositeOperation = 'source-in'; x.drawImage(rt.mask, 0, 0); } rt.mask = m; rt.maskSaved = false; touch(L); paint(); commit(); closeSheet(); toast('形で切りました'); },
}, { light: true });
const featherSheet = L => openSheet(`<div class="sh">ふちをぼかす</div><div class="hs">${chips('fe', [['0.004', '少し'], ['0.012', 'ふつう'], ['0.03', 'たくさん']], '')}</div><p class="note">切り抜いたふちを、なじむようにやわらかくします。</p>`, {
  fe: v => {
    const rt = RT.get(L.id); let m = rt.mask; if (!m) { m = mk(L.iw, L.ih); const x = m.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, L.iw, L.ih); }
    const pad = Math.round(Math.max(L.iw, L.ih) * +v * 4), big = mk(L.iw + pad * 2, L.ih + pad * 2); big.getContext('2d').drawImage(m, pad, pad);   // 外側を透明にしてから、ぼかす
    const b = blurCanvas(big, +v), nm = mk(L.iw, L.ih); nm.getContext('2d').drawImage(b, -pad, -pad);
    rt.mask = nm; rt.maskSaved = false; touch(L); paint(); commit(); closeSheet(); toast('ふちをぼかしました');
  },
}, { light: true });

/* ---------- 文字 ---------- */
const textSheet = (L0, preset) => {
  const editing = !!L0, L = L0 || { id: uid(), t: 'text', x: P.w / 2, y: P.h * 0.8, s: 1, r: 0, op: 1, blend: 'source-over', vis: true, text: '', font: 'Zen Maru Gothic', size: Math.round(Math.min(P.w, P.h) * 0.09), color: '#ffffff', style: 'shadow', sub: '#000000', ...(preset || {}) };
  let t;
  const html = () => `<div class="sh">${editing ? '文字のかざり・色' : '文字を入れる'}</div>
    ${editing ? '<p class="note">文字は、写真の上の文字をタップすると、そのまま直せます。</p>' : '<textarea data-i="text" placeholder="ここに入力">' + esc(L.text) + '</textarea>'}
    <div class="lab">書体</div><div class="hs">${FONTS.map(([f, n]) => `<button class="chip fontchip ${L.font === f ? 'on' : ''}" data-a="font" data-v="${f}" style="font-family:'${f}'">${n}</button>`).join('')}</div>
    <div class="lab">色</div><div class="row">${swatches('color', L.color)}</div>
    <div class="lab">かざり</div><div class="hs">${chips('style', [['plain', 'なし'], ['shadow', 'かげ'], ['outline', 'ふちどり'], ['label', 'ラベル'], ['bubble', '吹き出し'], ['think', 'もやもや'], ['shout', 'さけび'], ['box', '四角わく']], L.style)}</div>
    ${L.style === 'bubble' || L.style === 'think' ? `<div class="lab">しっぽの向き</div><div class="hs">${chips('tail', TAILS, L.tail || 'bl')}</div>` : ''}
    ${L.style !== 'plain' && L.style !== 'shadow' ? `<div class="lab">${BUBBLES[L.style] ? '吹き出しの色' : 'かざりの色'}</div><div class="row">${swatches('sub', L.sub)}</div>` : ''}
    <button class="btn" data-a="${editing ? 'done' : 'add'}">${editing ? 'できた' : '入れる'}</button>`;
  const upd = (k, v, re = true) => { L[k] = v; if (editing) { if (k === 'font') fontsFor({ layers: [L] }).then(paint); paint(); clearTimeout(t); t = setTimeout(commit, 500); } if (re) refill(html()); };
  openSheet(html(), {
    text: v => upd('text', v, false), font: v => upd('font', v), color: v => upd('color', v), sub: v => upd('sub', v), tail: v => upd('tail', v),
    style: v => { if (BUBBLES[v] && !BUBBLES[L.style] && L.color === '#ffffff') { L.color = '#2b2a33'; L.sub = '#ffffff'; } upd('style', v); },
    add: async () => { if (!L.text.trim()) return toast('文字を入力してください'); closeSheet(); await fontsFor({ layers: [L] }); P.layers.push(L); S.sel = L.id; setMode('text', true); paint(); commit(); hint('指で動かし、2本指で大きさを変えます'); },
    done: closeSheet,
  });
};

/* ---------- トリミング ---------- */
const cropEl = $('#cropBox');
const updateCrop = () => {
  if (S.mode !== 'crop' || !S.crop) { cropEl.style.display = 'none'; return; }
  const c = S.crop, v = S.view; Object.assign(cropEl.style, { display: 'block', left: v.x + c.x * v.s + 'px', top: v.y + c.y * v.s + 'px', width: c.w * v.s + 'px', height: c.h * v.s + 'px' });
};
cropEl.addEventListener('pointerdown', ev => {
  const h = ev.target.closest('i'); if (!h) return; ev.stopPropagation(); h.setPointerCapture(ev.pointerId);
  const corner = h.dataset.c, c0 = { ...S.crop }, p0 = pos(ev);
  const ar = S.cropAR === 'free' ? 0 : S.cropAR === 'orig' ? P.w / P.h : +S.cropAR;
  const mv = m => {
    const p = pos(m), dx = (p.x - p0.x) / S.view.s, dy = (p.y - p0.y) / S.view.s;
    let x1 = c0.x, y1 = c0.y, x2 = c0.x + c0.w, y2 = c0.y + c0.h;
    if (corner.includes('l')) x1 = clamp(x1 + dx, 0, x2 - 20); else x2 = clamp(x2 + dx, x1 + 20, P.w);
    if (corner.includes('t')) y1 = clamp(y1 + dy, 0, y2 - 20); else y2 = clamp(y2 + dy, y1 + 20, P.h);
    if (ar) { let w = x2 - x1, hh = w / ar; if (corner.includes('t')) { y1 = y2 - hh; if (y1 < 0) { y1 = 0; hh = y2; w = hh * ar; } } else { y2 = y1 + hh; if (y2 > P.h) { y2 = P.h; hh = y2 - y1; w = hh * ar; } } if (corner.includes('l')) x1 = x2 - w; else x2 = x1 + w; }
    S.crop = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }; draw();
  };
  const up = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); };
  h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
});
const applyCrop = () => {
  const c = S.crop; P.layers.forEach(L => { L.x -= c.x; L.y -= c.y; });
  P.w = Math.round(c.w); P.h = Math.round(c.h); fit(); setMode('move', true); paint(); commit(); toast('トリミングしました');
};
const rotateCanvas = () => {
  const h = P.h; P.layers.forEach(L => { const x = L.x, y = L.y; L.x = h - y; L.y = x; L.r += Math.PI / 2; });
  [P.w, P.h] = [P.h, P.w]; S.crop = { x: 0, y: 0, w: P.w, h: P.h }; fit(); paint(); commit();
};

/* ---------- レイヤー ---------- */
const BLENDS = [['source-over', 'ふつう'], ['multiply', '乗算'], ['screen', 'スクリーン'], ['overlay', 'オーバーレイ'], ['soft-light', 'ソフトライト'], ['lighten', '比較(明)'], ['darken', '比較(暗)'], ['color', 'カラー'], ['difference', '差の絶対値']];
const lyThumb = L => { const f = finOf(L); if (!f) return ''; const k = 92 / Math.max(f.width, f.height), c = mk(f.width * k, f.height * k); c.getContext('2d').drawImage(f, 0, 0, c.width, c.height); return c.toDataURL(); };
const layersSheet = () => {
  const html = () => {
    const L = selL();
    return `<div class="sh">レイヤー<button data-a="bg">背景の色</button></div><div class="layers">${[...P.layers].reverse().map(l => `<div class="ly ${l.id === S.sel ? 'on' : ''}" data-a="pick" data-v="${l.id}">
      ${l.t === 'img' ? `<img src="${lyThumb(l)}" alt="">` : `<span class="tx">Aa</span>`}<span class="nm">${esc(l.t === 'img' ? l.name : l.text.split('\n')[0] || '文字')}</span>
      <button data-a="vis" data-v="${l.id}" aria-label="表示"><span class="${l.vis ? '' : 'off'}">👁</span></button><button data-a="up" data-v="${l.id}" aria-label="上へ">↑</button><button data-a="down" data-v="${l.id}" aria-label="下へ">↓</button></div>`).join('') || '<p class="note">まだレイヤーがありません。</p>'}</div>
      ${L ? `<div class="lab">えらんだレイヤー</div>${slider('op', '不透明度', Math.round((L.op ?? 1) * 100), 0, 100)}<div class="lab">重ね方</div><div class="hs">${chips('blend', BLENDS, L.blend || 'source-over')}</div>` : '<p class="note">レイヤーをタップすると、うすさや重ね方を変えられます。</p>'}`;
  };
  const re = () => refill(html());
  const h = {
    pick: v => { S.sel = v; paint(); re(); },
    vis: v => { const l = layerOf(v); l.vis = !l.vis; paint(); commit(); re(); },
    up: v => { const i = P.layers.findIndex(l => l.id === v); if (i < P.layers.length - 1) { [P.layers[i], P.layers[i + 1]] = [P.layers[i + 1], P.layers[i]]; paint(); commit(); re(); } },
    down: v => { const i = P.layers.findIndex(l => l.id === v); if (i > 0) { [P.layers[i], P.layers[i - 1]] = [P.layers[i - 1], P.layers[i]]; paint(); commit(); re(); } },
    op: v => { const l = selL(); if (l) { l.op = v / 100; draw(); } }, opEnd: () => commit(),
    blend: v => { const l = selL(); if (l) { l.blend = v; paint(); commit(); re(); } },
    bg: () => bgSheet(),
  };
  openSheet(html(), h);
};
$('#edLayers').onclick = () => { if (P) layersSheet(); };
const bgSheet = () => openSheet(`<div class="sh">背景の色</div><div class="row">${swatches('c', P.bg)}<button class="chip ${P.bg === 'transparent' ? 'on' : ''}" data-a="c" data-v="transparent">透明</button></div><p class="note">透明にすると、PNGで保存したときに背景が抜けます。</p>`, {
  c: v => { P.bg = v; paint(); commit(); bgSheet(); },
}, { light: true });

/* ---------- 書き出し ---------- */
let outFmt = 'jpeg';
$('#edSave').onclick = () => {
  if (!P) return;
  outFmt = P.bg === 'transparent' ? 'png' : 'jpeg';
  const html = () => `<div class="sh">保存</div><div class="hs">${chips('fmt', [['jpeg', 'JPEG(写真向き)'], ['png', 'PNG(透明もOK)']], outFmt)}</div>
    <p class="note">大きさ: ${P.w} × ${P.h}${P.bg === 'transparent' ? (outFmt === 'jpeg' ? '<br>JPEGでは透明なところは白になります。透明のまま保存するならPNGにしてください。' : '<br>背景は透明のまま保存されます。') : '<br>背景を透明にするには「切り抜き」→「背景を透明に」。'}</p>
    <button class="btn" data-a="go">写真に保存・共有</button><button class="btn sub" data-a="stk">LINEスタンプにする</button>`;
  openSheet(html(), {
    fmt: v => { outFmt = v; refill(html()); },
    stk: () => stickerSheet(),
    go: async () => {
      busy(true, '画像をつくっています…'); await saveNow();
      const c = mk(P.w, P.h), x = c.getContext('2d');
      if (outFmt === 'jpeg') { x.fillStyle = '#fff'; x.fillRect(0, 0, P.w, P.h); }
      drawProject(x);
      const type = outFmt === 'png' ? 'image/png' : 'image/jpeg', blob = await toBlob(c, type, 0.95), file = new File([blob], `photo-${Date.now().toString(36)}.${outFmt === 'png' ? 'png' : 'jpg'}`, { type });
      busy(false); closeSheet();
      if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); toast('「画像を保存」で写真に入ります'); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast('保存しました');
    },
  }, { light: true });
};

/* ---------- LINEスタンプ ---------- */
// LINEの静止画スタンプ: 370×320 以内・透明PNG・まわりに余白。メイン 240×240、タブ 96×74。
const STK_W = 370, STK_H = 320, STK_NUMS = [8, 16, 24, 32, 40];
const EDGES = [['none', 'なし'], ['white', '白ふち'], ['thick', '白ふち(太)'], ['black', '黒ふち']];
let stkEdge = 'white', stkShadow = 'none';
const SHADOWS = [['none', 'なし'], ['soft', 'ふんわり'], ['hard', 'くっきり'], ['long', 'ななめ長め']];
const SH_SET = { soft: { b: 10, x: 2, y: 5, a: 0.35, pad: 12 }, hard: { b: 0, x: 5, y: 5, a: 0.3, pad: 6 }, long: { b: 3, x: 9, y: 10, a: 0.28, pad: 11 } };
const renderSticker = (edge, shadow = stkShadow) => {
  const sh = SH_SET[shadow];
  // 背景なしで全体を描いて、写っている範囲を探す
  const full = mk(P.w, P.h), fx = full.getContext('2d'); P.layers.forEach(L => drawLayer(fx, L));
  const k = Math.min(1, 800 / Math.max(P.w, P.h)), sm = mk(P.w * k, P.h * k); sm.getContext('2d').drawImage(full, 0, 0, sm.width, sm.height);
  const d = sm.getContext('2d').getImageData(0, 0, sm.width, sm.height).data; let x0 = sm.width, y0 = sm.height, x1 = -1, y1 = -1;
  for (let y = 0; y < sm.height; y++) for (let x = 0; x < sm.width; x++) if (d[(y * sm.width + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const bx = Math.max(0, (x0 - 1) / k), by = Math.max(0, (y0 - 1) / k), bw = Math.min(P.w, (x1 + 2) / k) - bx, bh = Math.min(P.h, (y1 + 2) / k) - by;
  const ow = { none: 0, white: 6, thick: 10, black: 6 }[edge] || 0, m = 10 + ow + (sh ? sh.pad : 0), s = Math.min((STK_W - m * 2) / bw, (STK_H - m * 2) / bh);
  const t = mk(STK_W, STK_H), tx = t.getContext('2d'); tx.imageSmoothingQuality = 'high';
  tx.drawImage(full, bx, by, bw, bh, (STK_W - bw * s) / 2, (STK_H - bh * s) / 2, bw * s, bh * s);
  const withShadow = c => {   // 影: かたちの下に、ずらした影を置く
    if (!sh) return c; const f = mk(STK_W, STK_H), fx = f.getContext('2d');
    fx.shadowColor = `rgba(0,0,0,${sh.a})`; fx.shadowBlur = sh.b; fx.shadowOffsetX = sh.x; fx.shadowOffsetY = sh.y; fx.drawImage(c, -sh.x / 2, -sh.y / 2); return f;
  };
  if (!ow) return withShadow(t);
  // ふち: かたちを白(黒)でぬって、まわりにずらして重ねる
  const sil = mk(STK_W, STK_H), sx = sil.getContext('2d'); sx.drawImage(t, 0, 0); sx.globalCompositeOperation = 'source-in'; sx.fillStyle = edge === 'black' ? '#222' : '#fff'; sx.fillRect(0, 0, STK_W, STK_H);
  const out = mk(STK_W, STK_H), ox = out.getContext('2d');
  for (const r of [ow, ow * 0.5]) for (let a = 0; a < 32; a++) ox.drawImage(sil, Math.cos(a / 32 * Math.PI * 2) * r, Math.sin(a / 32 * Math.PI * 2) * r);
  ox.drawImage(t, 0, 0); return withShadow(out);
};
const stickerList = async () => (await DB.all('stickers')).sort((a, b) => a.order - b.order);
const stickerSheet = async () => {
  closeSheet();
  let cv0 = renderSticker(stkEdge); if (!cv0) return toast('何も写っていません');
  const n0 = (await stickerList()).length;
  const imgs = P.layers.filter(l => l.t === 'img'), cut = imgs.some(l => RT.get(l.id) && RT.get(l.id).mask);
  const html = () => `<div class="sh">LINEスタンプにする</div>
    <div class="stkprev"><img src="${cv0.toDataURL()}" alt="スタンプ"></div>
    <div class="lab">ふち</div><div class="hs">${chips('edge', EDGES, stkEdge)}</div>
    <div class="lab">影</div><div class="hs">${chips('shadow', SHADOWS, stkShadow)}</div>
    <div class="row" style="margin-top:10px">${imgs.length && !cut ? '<button class="chip" data-a="cut">✂︎ 人だけ切り抜く</button>' : ''}<button class="chip" data-a="txt">Aa 文字を入れる</button></div>
    <button class="btn" data-a="add">スタンプ帳に追加</button><button class="btn sub" data-a="anim">動くスタンプにする</button>
    <p class="note">いま ${n0} 個。LINEスタンプは 8・16・24・32・40 個のどれかで申請できます。</p>`;
  openSheet(html(), {
    edge: v => { stkEdge = v; cv0 = renderSticker(v); refill(html()); },
    shadow: v => { stkShadow = v; cv0 = renderSticker(stkEdge, v); refill(html()); },
    cut: () => { closeSheet(); const L = needImg(); if (L) { setMode('cut', true); personCut(L); } },
    txt: () => { closeSheet(); setMode('text', true); textSheet(null); },
    anim: () => animSheet(cv0),
    add: async () => {
      if (n0 >= 40) return toast('スタンプ帳は40個までです');
      await DB.put('stickers', { id: uid(), order: Date.now(), blob: await toBlob(cv0), main: n0 === 0 });
      closeSheet(); toast(`スタンプ帳に追加しました(${n0 + 1}個目)。続けて別の写真もどうぞ`);
    },
  });
};
const fitCanvas = (img, w, h) => { const c = mk(w, h), x = c.getContext('2d'), s = Math.min(w / img.width, h / img.height); x.imageSmoothingQuality = 'high'; x.drawImage(img, (w - img.width * s) / 2, (h - img.height * s) / 2, img.width * s, img.height * s); return c; };
// かんたんなZIP(圧縮なし)
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = u => { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = CRC_T[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const makeZip = files => {
  const parts = [], cen = []; let off = 0;
  for (const f of files) {
    const nm = new TextEncoder().encode(f.name), crc = crc32(f.data), sz = f.data.length;
    const lh = new DataView(new ArrayBuffer(30 + nm.length));
    [[0, 0x04034b50, 4], [4, 20, 2], [6, 0, 2], [8, 0, 2], [10, 0, 2], [12, 33, 2], [14, crc, 4], [18, sz, 4], [22, sz, 4], [26, nm.length, 2], [28, 0, 2]].forEach(([o, v, n]) => n === 4 ? lh.setUint32(o, v, true) : lh.setUint16(o, v, true));
    new Uint8Array(lh.buffer).set(nm, 30); parts.push(lh.buffer, f.data);
    const ch = new DataView(new ArrayBuffer(46 + nm.length));
    [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0, 2], [10, 0, 2], [12, 0, 2], [14, 33, 2], [16, crc, 4], [20, sz, 4], [24, sz, 4], [28, nm.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, off, 4]].forEach(([o, v, n]) => n === 4 ? ch.setUint32(o, v, true) : ch.setUint16(o, v, true));
    new Uint8Array(ch.buffer).set(nm, 46); cen.push(ch.buffer);
    off += 30 + nm.length + sz;
  }
  const csz = cen.reduce((s, b) => s + b.byteLength, 0), end = new DataView(new ArrayBuffer(22));
  [[0, 0x06054b50, 4], [4, 0, 2], [6, 0, 2], [8, files.length, 2], [10, files.length, 2], [12, csz, 4], [16, off, 4], [20, 0, 2]].forEach(([o, v, n]) => n === 4 ? end.setUint32(o, v, true) : end.setUint16(o, v, true));
  return new Blob([...parts, ...cen, end.buffer], { type: 'application/zip' });
};
const shareOrDownload = async (files, done) => {
  if (navigator.canShare && navigator.canShare({ files })) { try { await navigator.share({ files }); toast(done); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  for (const file of files) { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); await sleep(200); }
  toast('保存しました');
};
let stkUrls = [];
const stickerBook = async () => {
  const list = await stickerList();
  stkUrls.forEach(u => URL.revokeObjectURL(u)); stkUrls = list.map(s => URL.createObjectURL(s.blob));
  const need = STK_NUMS.find(n => n >= list.length) || 40, ok = STK_NUMS.includes(list.length);
  const html = `<div class="sh">LINEスタンプ帳<button data-a="help">申請のしかた</button></div>
    ${list.length ? `<div class="stkgrid">${list.map((s, i) => `<button class="stk" data-a="one" data-v="${i}"><img src="${stkUrls[i]}" alt=""><span>${i + 1}${s.main ? ' ★' : ''}</span></button>`).join('')}</div>` : '<p class="note">まだありません。作品を開いて「保存」→「LINEスタンプにする」で追加できます。</p>'}
    ${list.length ? `<p class="note">${list.length} 個。${ok ? 'このまま申請できる数です。' : `あと ${need - list.length} 個で ${need} 個になります(申請は 8・16・24・32・40 個)。`}<br>★ はメイン画像(トークルームのタブなどに出る絵)です。</p>
    <button class="btn" data-a="zip">申請用のZIPを書き出す</button><button class="btn sub" data-a="photos">写真アプリにまとめて保存</button>` : ''}`;
  openSheet(html, {
    one: v => {
      const s = list[+v];
      actions(`${+v + 1} 番目のスタンプ`, [
        { n: 'メイン画像にする', f: async () => { for (const x of list) { x.main = x.id === s.id; await DB.put('stickers', x); } stickerBook(); } },
        { n: 'ひとつ前へ', f: async () => { const p = list[+v - 1]; if (p) { [p.order, s.order] = [s.order, p.order]; await DB.put('stickers', p); await DB.put('stickers', s); } stickerBook(); } },
        { n: 'ひとつ後ろへ', f: async () => { const p = list[+v + 1]; if (p) { [p.order, s.order] = [s.order, p.order]; await DB.put('stickers', p); await DB.put('stickers', s); } stickerBook(); } },
        { n: '削除する', danger: true, f: async () => { await DB.del('stickers', s.id); if (s.main && list.length > 1) { const nx = list.find(x => x.id !== s.id); nx.main = true; await DB.put('stickers', nx); } stickerBook(); } },
      ]);
    },
    zip: async () => {
      busy(true, 'ZIPをつくっています…');
      const files = [];
      for (let i = 0; i < list.length; i++) files.push({ name: String(i + 1).padStart(2, '0') + '.png', data: new Uint8Array(await list[i].blob.arrayBuffer()) });
      const main = await blobToCanvas((list.find(s => s.main) || list[0]).blob);
      for (const [name, w, h] of [['main.png', 240, 240], ['tab.png', 96, 74]]) files.push({ name, data: new Uint8Array(await (await toBlob(fitCanvas(main, w, h))).arrayBuffer()) });
      const zip = new File([makeZip(files)], 'line-stickers.zip', { type: 'application/zip' });
      busy(false); closeSheet();
      if (!ok) toast(`いまは ${list.length} 個です。申請には ${need} 個そろえてください`);
      await shareOrDownload([zip], '「ファイルに保存」でiPhoneに入ります');
    },
    photos: async () => { closeSheet(); await shareOrDownload(list.map((s, i) => new File([s.blob], `sticker-${String(i + 1).padStart(2, '0')}.png`, { type: 'image/png' })), '「画像を保存」で写真に入ります'); },
    help: () => openSheet(`<div class="sh">申請のしかた</div><p class="note" style="font-size:14px;color:var(--ink);line-height:1.8">
      1. 作品を開いて「保存」→「LINEスタンプにする」で、1つずつスタンプ帳に追加します。<br>
      2. 8・16・24・32・40 個のどれかにそろえます。<br>
      3. 「申請用のZIPを書き出す」で、01.png〜、main.png、tab.png の入ったZIPができます。<br>
      4. LINE Creators Market(creator.line.me)にログインして、新しいスタンプを作り、画像の「ZIPアップロード」でこのZIPを選びます。<br>
      5. タイトルや説明を入れて申請します。<br>
      ※ 自分で撮った写真を使ってください。人が写っている場合は、その人の許可をもらいましょう。</p><button class="btn sub" data-a="back">もどる</button>`, { back: stickerBook }),
  });
};
$('#stkBook').onclick = stickerBook;

/* ---------- はじまり ---------- */
renderHome();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

/* ---------- 画面の上で、そのまま文字を打つ ---------- */
let TEDIT = null;
const stageXY = (x, y) => { const r = stage.getBoundingClientRect(); return { x: r.left + S.view.x + x * S.view.s, y: r.top + S.view.y + y * S.view.s }; };
const editTextInline = (L, isNew) => {
  TEDIT = L; paint();
  const c = stageXY(L.x, L.y), px = L.size * L.s * S.view.s;
  INED.open({
    x: c.x, y: c.y, align: 'center', px, font: `"${L.font}", "Zen Maru Gothic", sans-serif`, weight: 700, color: L.color, rot: L.r,
    stroke: L.style === 'outline' ? L.sub : null, shadow: L.style === 'shadow', multi: true, value: L.text, placeholder: 'ここに入力', maxW: innerWidth * 0.94,
    onInput: v => { L.text = v; paint(); },
    onDone: (v, cancel) => {
      TEDIT = null; L.text = v;
      if (!L.text.trim()) { P.layers = P.layers.filter(x => x !== L); if (S.sel === L.id) S.sel = null; paint(); if (!isNew) commit(); return; }
      paint(); commit();
      if (isNew) hint('指で動かし、2本指で大きさを変えます。もう一度タップすると直せます');
    },
  });
};
const newTextInline = preset => {
  const L = { id: uid(), t: 'text', x: P.w / 2, y: P.h * 0.4, s: 1, r: 0, op: 1, blend: 'source-over', vis: true, text: '', font: 'Zen Maru Gothic', size: Math.round(Math.min(P.w, P.h) * 0.09), color: '#ffffff', style: 'shadow', sub: '#000000', ...(preset || {}) };
  P.layers.push(L); S.sel = L.id; if (S.mode !== 'text') setMode('text', true);
  fontsFor({ layers: [L] }).then(paint);
  editTextInline(L, true);
};
// ゲーム画面の文字の場所
const TILEC = new Map();   // セレクト画面の枠の絵 (blob id → canvas)
const tileImgs = g => { const o = {}; for (const [i, id] of Object.entries((g && g.tiles) || {})) if (TILEC.get(id)) o[i] = TILEC.get(id); return o; };
const loadTiles = async g => { for (const id of Object.values((g && g.tiles) || {})) if (!TILEC.has(id)) { const b = await DB.get('blobs', id); if (b) TILEC.set(id, await blobToCanvas(b.blob)); } };
const gameHits = L => { const hits = [], c = mk(L.iw, L.ih); GS.draw(c.getContext('2d'), L.iw, L.ih, L.game.k, 0, { ...L.game, tiles: tileImgs(L.game), still: true, hits }); return hits; };
const regenGame = (L, photo) => {
  const c = gameCanvas(L.game.k, L.game, photo);
  RT.set(L.id, { src: c, mask: null, out: null, fin: null, dirty: true, adjDirty: true, srcSaved: false, maskSaved: true }); L.iw = c.width; L.ih = c.height; paint();
};
const editGameInline = (L, h) => {
  const g = L.game, photo = GS.PHOTO[g.k] ? flatPhoto(L) : null, sc = L.s * S.view.s;
  const a = toScreen(L, h.ax, h.y + h.h / 2), r = stage.getBoundingClientRect();
  g.hide = h.key; regenGame(L, photo);
  const isBig = h.big && /^[\x20-\x7e]*$/.test(h.value);
  let raf = 0;
  INED.open({
    x: r.left + a.x, y: r.top + a.y, align: h.align, px: Math.max(12, h.px * sc), font: isBig ? '"Press Start 2P", monospace' : '"DotGothic16", monospace', color: h.col, bg: h.bg || 'rgba(0,0,0,.25)', rot: L.r,
    stroke: h.bg ? null : '#17161b', multi: h.multi, value: h.value, maxW: Math.max(80, h.maxW * sc), minW: Math.min(h.w * sc, innerWidth * 0.9), selectAll: true,
    onInput: v => { GS.setVal(g, h.key, v); cancelAnimationFrame(raf); raf = requestAnimationFrame(() => regenGame(L, photo)); },
    onDone: (v, cancel) => { GS.setVal(g, h.key, cancel ? (h.key === 'name' || h.key === 'txt' || h.key === 'txt2' ? h.value : (g.ov && g.ov[h.key]) || '') : v); delete g.hide; regenGame(L, photo); commit(); },
  });
  hint('そのまま打てます。終わったら「完了」');
};
// タップで直す(直せたら true)
const tapEdit = (L, p, was) => {
  if (!L || INED.on) return false;
  if (L.game && (S.mode === 'text' || was)) {
    const q = toProj(p.x, p.y), l = toLocal(L, q.x, q.y), h = GS.hitAt(gameHits(L), l.x, l.y);
    if (h && h.tile != null) { tileTap(L, h); return true; }
    if (h) { editGameInline(L, h); return true; }
    return false;
  }
  if (L.t === 'text' && was) { editTextInline(L, false); return true; }
  return false;
};
// セレクト画面: 枠をタップ → カーソルが移動 / 同じ枠をもう一度 → 絵を変える
const tileTap = (L, h) => {
  const g = L.game, i = h.tile, photo = () => (GS.PHOTO[g.k] ? flatPhoto(L) : null);
  if (!h.portrait && i !== (g.sel | 0)) { g.sel = i; regenGame(L, photo()); commit(); return hint('もう一度タップすると、この枠の絵を変えられます'); }
  const pick = () => pickFiles(false).then(async fs => {
    if (!fs.length) return; busy(true, '絵を入れています…'); const r = await importBlob(fs[0]); busy(false);
    if (!r) return toast('写真を読みこめませんでした');
    TILEC.set(r.id, r.c); g.tiles = { ...(g.tiles || {}), [i]: r.id }; g.sel = i; regenGame(L, photo()); commit(); hint('名前をタップすると、この枠の名前も変えられます');
  });
  if (!(g.tiles && g.tiles[i])) return pick();   // まだ絵がない枠は、すぐ写真えらび
  actions(`${i + 1}番の枠`, [
    { n: '絵を変える', sub: '端末の写真からえらぶ', f: pick },
    { n: '元の写真にもどす', f: () => { const t = { ...g.tiles }; delete t[i]; g.tiles = t; regenGame(L, photo()); commit(); } },
  ]);
};
