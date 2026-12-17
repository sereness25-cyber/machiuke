'use strict';
/* しゃしん工房 — 追加の機能(背景ぼかし・物を消す・空・色ごと・コラージュ・シール・吹き出し・イラスト風・定規・左右対称・自作ペン・証明写真・動くスタンプ) */
const MORE_SUB = {};   // 下のボタン → はたらき

/* ---------- 共通: すき間をまわりの色でうめる(プッシュプル) ---------- */
// rgb: 3*N の色、wt: 0〜1 の「わかっている度」。わからないところを、まわりからなめらかにうめる
const pushPull = (rgb, wt, W, H) => {
  if (W * H <= 1) return Float32Array.from(rgb);
  const w2 = Math.ceil(W / 2), h2 = Math.ceil(H / 2), r2 = new Float32Array(w2 * h2 * 3), t2 = new Float32Array(w2 * h2);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, j = (y >> 1) * w2 + (x >> 1), a = wt[i];
    if (a > 0) { r2[j * 3] += rgb[i * 3] * a; r2[j * 3 + 1] += rgb[i * 3 + 1] * a; r2[j * 3 + 2] += rgb[i * 3 + 2] * a; t2[j] += a; }
  }
  for (let j = 0; j < w2 * h2; j++) if (t2[j] > 0) { r2[j * 3] /= t2[j]; r2[j * 3 + 1] /= t2[j]; r2[j * 3 + 2] /= t2[j]; t2[j] = Math.min(1, t2[j]); }
  const f = pushPull(r2, t2, w2, h2), out = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, a = wt[i];
    let fx = (x + 0.5) / 2 - 0.5, fy = (y + 0.5) / 2 - 0.5; fx = clamp(fx, 0, w2 - 1); fy = clamp(fy, 0, h2 - 1);
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(w2 - 1, x0 + 1), y1 = Math.min(h2 - 1, y0 + 1), ax = fx - x0, ay = fy - y0;
    for (let c = 0; c < 3; c++) {
      const v = (f[(y0 * w2 + x0) * 3 + c] * (1 - ax) + f[(y0 * w2 + x1) * 3 + c] * ax) * (1 - ay) + (f[(y1 * w2 + x0) * 3 + c] * (1 - ax) + f[(y1 * w2 + x1) * 3 + c] * ax) * ay;
      out[i * 3 + c] = rgb[i * 3 + c] * a + v * (1 - a);
    }
  }
  return out;
};
const toRGB = (c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, n = c.width * c.height, o = new Float32Array(n * 3); for (let i = 0; i < n; i++) { o[i * 3] = d[i * 4]; o[i * 3 + 1] = d[i * 4 + 1]; o[i * 3 + 2] = d[i * 4 + 2]; } return o; };
const fromRGB = (rgb, W, H) => { const c = mk(W, H), x = c.getContext('2d'), D = x.createImageData(W, H); for (let i = 0; i < W * H; i++) { D.data[i * 4] = rgb[i * 3]; D.data[i * 4 + 1] = rgb[i * 3 + 1]; D.data[i * 4 + 2] = rgb[i * 3 + 2]; D.data[i * 4 + 3] = 255; } x.putImageData(D, 0, 0); return c; };
const alphaOf = c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, n = c.width * c.height, o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = d[i * 4 + 3] / 255; return o; };
const scaled = (src, w, h) => { const c = mk(w, h), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, w, h); return c; };

/* 人のマスク(AIで探す。見つからなければ null) */
const personMask = async L => {
  const rt = RT.get(L.id), seg = await getSeg();
  const k = Math.min(1, 1024 / Math.max(L.iw, L.ih)), small = scaled(rt.src, L.iw * k, L.ih * k);
  let prob = null, pw = 0, ph = 0;
  seg.segment(small, res => { const m = res.confidenceMasks[0]; pw = m.width; ph = m.height; const bg = m.getAsFloat32Array(); prob = new Float32Array(bg.length); for (let i = 0; i < bg.length; i++) prob[i] = 1 - bg[i]; });
  let found = 0; for (let i = 0; i < prob.length; i++) if (prob[i] > 0.5) found++;
  return found < prob.length * 0.015 ? null : refineToMask(L, prob, pw, ph);
};

/* ---------- 1. 背景ぼかし(ポートレート風) ---------- */
const bokeh = async (L, str) => {
  const rt = RT.get(L.id);
  busy(true, '人を探しています…<br>(はじめては少し時間がかかります)');
  try {
    const pm = await personMask(L);
    if (!pm) { busy(false); return toast('人が見つかりませんでした。「ぼかし」ブラシで手でぼかせます'); }
    busy(true, '背景をぼかしています…');
    await sleep(30);
    // 人のところを背景の色でうめてから、ぼかす(人のまわりに色がにじまないように)
    const k = Math.min(1, 640 / Math.max(L.iw, L.ih)), w = Math.round(L.iw * k), h = Math.round(L.ih * k);
    const sm = scaled(rt.src, w, h), ms = scaled(pm, w, h), rgb = toRGB(sm), a = alphaOf(ms), wt = new Float32Array(w * h);
    const grow = dilate(Uint8Array.from(a, v => v > 0.15 ? 1 : 0), w, h, Math.max(2, Math.round(w / 120)));
    for (let i = 0; i < w * h; i++) wt[i] = grow[i] ? 0 : 1;
    const filled = fromRGB(pushPull(rgb, wt, w, h), w, h);
    let bl = blurCanvas(filled, 0.03 + str / 100 * 0.25); bl = blurCanvas(bl, 0.02 + str / 100 * 0.12);   // 2回で、まるいボケに
    const out = mk(L.iw, L.ih), ox = out.getContext('2d'); ox.imageSmoothingQuality = 'high'; ox.drawImage(bl, 0, 0, L.iw, L.ih);
    const fg = copyCanvas(rt.src), fx = fg.getContext('2d'); fx.globalCompositeOperation = 'destination-in'; fx.drawImage(pm, 0, 0);
    ox.drawImage(fg, 0, 0);
    rt.src = out; rt.srcSaved = false; touch(L, true); paint(); commit();
    busy(false); toast('背景をぼかしました。ぼかしたくないところは「↶」でもどせます');
  } catch (e) { console.error(e); busy(false); toast('うまく動きませんでした。もう一度ためしてください'); }
};
MORE_SUB.bokeh = L => { let k = 55; openSheet(`<div class="sh">背景ぼかし</div>${slider('bk', 'ぼかしの強さ', k, 5, 100)}<p class="note">人を自動で見つけて、うしろだけをぼかします(一眼レフ風)。写真は外に送りません。</p><button class="btn" data-a="go">背景をぼかす</button>`,
  { bk: v => { k = +v; }, go: () => { closeSheet(); bokeh(L, k); } }, { light: true }); };

/* ---------- 2. いらない物を消す ---------- */
// パッチマッチ: 穴のまわりの模様から、よく似たところを探して少しずつうめる
const inpaintRGB = (img, hole, w, h, top = true) => {
  const R = 3, N = w * h;
  let cur;
  if (Math.min(w, h) > 48) {   // 小さい絵で先に大まかにうめる
    const w2 = Math.ceil(w / 2), h2 = Math.ceil(h / 2), i2 = new Float32Array(w2 * h2 * 3), c2 = new Float32Array(w2 * h2), hl2 = new Uint8Array(w2 * h2);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, j = (y >> 1) * w2 + (x >> 1); c2[j]++; i2[j * 3] += img[i * 3]; i2[j * 3 + 1] += img[i * 3 + 1]; i2[j * 3 + 2] += img[i * 3 + 2]; if (hole[i]) hl2[j] = 1; }
    for (let j = 0; j < w2 * h2; j++) { i2[j * 3] /= c2[j]; i2[j * 3 + 1] /= c2[j]; i2[j * 3 + 2] /= c2[j]; }
    const r2 = inpaintRGB(i2, hl2, w2, h2, false);
    cur = Float32Array.from(img);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (!hole[i]) continue;
      const fx = clamp((x + 0.5) / 2 - 0.5, 0, w2 - 1), fy = clamp((y + 0.5) / 2 - 0.5, 0, h2 - 1), x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(w2 - 1, x0 + 1), y1 = Math.min(h2 - 1, y0 + 1), ax = fx - x0, ay = fy - y0;
      for (let c = 0; c < 3; c++) cur[i * 3 + c] = (r2[(y0 * w2 + x0) * 3 + c] * (1 - ax) + r2[(y0 * w2 + x1) * 3 + c] * ax) * (1 - ay) + (r2[(y1 * w2 + x0) * 3 + c] * (1 - ax) + r2[(y1 * w2 + x1) * 3 + c] * ax) * ay;
    }
  } else cur = onionFill(img, hole, w, h);
  // コピー元にできる場所(穴にかからないパッチ)
  const near = dilate(hole, w, h, R), src = [];
  for (let y = R; y < h - R; y++) for (let x = R; x < w - R; x++) if (!near[y * w + x]) src.push(y * w + x);
  if (src.length < 8) return cur;
  const okSrc = new Uint8Array(N); src.forEach(i => { okSrc[i] = 1; });
  const tg = [], tid = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) if (near[i]) { tid[i] = tg.length; tg.push(i); }
  const T = tg.length, nn = new Int32Array(T), nd = new Float64Array(T);
  const dist = (t, s, best) => {
    const tx = t % w, ty = (t / w) | 0, sx = s % w, sy = (s / w) | 0; let d = 0;
    for (let dy = -R; dy <= R; dy++) {
      const yy = clamp(ty + dy, 0, h - 1), sr = (sy + dy) * w;
      for (let dx = -R; dx <= R; dx++) {
        const a = (yy * w + clamp(tx + dx, 0, w - 1)) * 3, b = (sr + sx + dx) * 3, e0 = cur[a] - cur[b], e1 = cur[a + 1] - cur[b + 1], e2 = cur[a + 2] - cur[b + 2];
        d += e0 * e0 + e1 * e1 + e2 * e2;
      }
      if (d > best) return d;
    }
    return d;
  };
  for (let t = 0; t < T; t++) { nn[t] = src[(Math.random() * src.length) | 0]; nd[t] = dist(tg[t], nn[t], Infinity); }
  const iters = Math.min(w, h) > 48 ? 3 : 5;
  for (let it = 0; it < iters; it++) {
    for (let t = 0; t < T; t++) nd[t] = dist(tg[t], nn[t], Infinity);   // 色が変わったので測りなおす
    const rev = it % 2, step = rev ? 1 : -1;
    for (let q = 0; q < T; q++) {
      const t = rev ? T - 1 - q : q, p = tg[t], px = p % w, py = (p / w) | 0;
      // となりの答えをずらして使う
      for (const [nx, ny] of [[px + step, py], [px, py + step]]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue; const u = tid[ny * w + nx]; if (u < 0) continue;
        const s = nn[u] - step * (nx !== px ? 1 : w); if (s < 0 || s >= N || !okSrc[s]) continue;
        const d = dist(p, s, nd[t]); if (d < nd[t]) { nd[t] = d; nn[t] = s; }
      }
      // まわりをさがす
      let rad = Math.max(w, h); const bx = nn[t] % w, by = (nn[t] / w) | 0;
      while (rad >= 1) {
        const sx = clamp(Math.round(bx + (Math.random() * 2 - 1) * rad), R, w - R - 1), sy = clamp(Math.round(by + (Math.random() * 2 - 1) * rad), R, h - R - 1), s = sy * w + sx;
        if (okSrc[s]) { const d = dist(p, s, nd[t]); if (d < nd[t]) { nd[t] = d; nn[t] = s; } }
        rad /= 2;
      }
    }
    // 重なるパッチの色を平均して、穴をぬりなおす
    const acc = new Float32Array(N * 3), aw = new Float32Array(N);
    let med = 0; for (let t = 0; t < T; t += 7) med += nd[t]; med = med / Math.ceil(T / 7) + 1;
    for (let t = 0; t < T; t++) {
      const p = tg[t], px = p % w, py = (p / w) | 0, s = nn[t], sx = s % w, sy = (s / w) | 0, wgt = Math.exp(-nd[t] / (2 * med));
      for (let dy = -R; dy <= R; dy++) { const yy = py + dy; if (yy < 0 || yy >= h) continue; for (let dx = -R; dx <= R; dx++) { const xx = px + dx; if (xx < 0 || xx >= w) continue; const i = yy * w + xx; if (!hole[i]) continue; const b = ((sy + dy) * w + sx + dx) * 3; acc[i * 3] += cur[b] * wgt; acc[i * 3 + 1] += cur[b + 1] * wgt; acc[i * 3 + 2] += cur[b + 2] * wgt; aw[i] += wgt; } }
    }
    for (let i = 0; i < N; i++) if (hole[i] && aw[i] > 0) { cur[i * 3] = acc[i * 3] / aw[i]; cur[i * 3 + 1] = acc[i * 3 + 1] / aw[i]; cur[i * 3 + 2] = acc[i * 3 + 2] / aw[i]; }
  }
  if (top) {   // 最後は平均せずに写す(ざらつき・模様をのこす)
    const o = Float32Array.from(cur);
    for (let i = 0; i < N; i++) if (hole[i]) { const s = nn[tid[i]]; o[i * 3] = cur[s * 3]; o[i * 3 + 1] = cur[s * 3 + 1]; o[i * 3 + 2] = cur[s * 3 + 2]; }
    return o;
  }
  return cur;
};
// いちばん小さい絵: 穴のふちから内側へ、似ている模様を1画素ずつ写す(線や境目がつながる)
const onionFill = (img, hole, w, h) => {
  const R = 2, N = w * h, cur = Float32Array.from(img), known = Uint8Array.from(hole, v => v ? 0 : 1), src = [];
  const near = dilate(hole, w, h, R); for (let y = R; y < h - R; y++) for (let x = R; x < w - R; x++) if (!near[y * w + x]) src.push(y * w + x);
  if (src.length < 4) { const wt = Float32Array.from(known); return pushPull(img, wt, w, h); }
  let left = 0; for (let i = 0; i < N; i++) if (hole[i]) left++;
  while (left > 0) {
    const ring = [];
    for (let i = 0; i < N; i++) if (!known[i]) { const x = i % w, y = (i / w) | 0; let k = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h && known[yy * w + xx]) k++; } if (k) ring.push([i, k]); }
    if (!ring.length) break;
    ring.sort((a, b) => b[1] - a[1]);
    for (const [p] of ring) {
      const px = p % w, py = (p / w) | 0; let best = Infinity, bs = src[0];
      for (const s of src) {
        const sx = s % w, sy = (s / w) | 0; let d = 0, n = 0;
        for (let dy = -R; dy <= R && d < best; dy++) { const yy = py + dy; if (yy < 0 || yy >= h) continue; for (let dx = -R; dx <= R; dx++) { const xx = px + dx; if (xx < 0 || xx >= w) continue; const t = yy * w + xx; if (!known[t]) continue; const a = t * 3, b = ((sy + dy) * w + sx + dx) * 3, e0 = cur[a] - cur[b], e1 = cur[a + 1] - cur[b + 1], e2 = cur[a + 2] - cur[b + 2]; d += e0 * e0 + e1 * e1 + e2 * e2; n++; } }
        if (n && d < best) { best = d; bs = s; }
      }
      cur[p * 3] = cur[bs * 3]; cur[p * 3 + 1] = cur[bs * 3 + 1]; cur[p * 3 + 2] = cur[bs * 3 + 2]; known[p] = 1; left--;
    }
  }
  return cur;
};
// src の、mask で塗ったところを消した新しい canvas を返す
const inpaintCanvas = (src, mask) => {
  const W = src.width, H = src.height, md = mask.getContext('2d').getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (md[(y * W + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const m = Math.round(Math.max(x1 - x0, y1 - y0) * 0.9 + 16), rx = Math.max(0, x0 - m), ry = Math.max(0, y0 - m), rw = Math.min(W, x1 + m + 1) - rx, rh = Math.min(H, y1 + m + 1) - ry;
  const s = Math.min(1, 400 / Math.max(rw, rh)), w = Math.max(8, Math.round(rw * s)), h = Math.max(8, Math.round(rh * s));
  const a = mk(w, h), ax = a.getContext('2d'); ax.imageSmoothingQuality = 'high'; ax.drawImage(src, rx, ry, rw, rh, 0, 0, w, h);
  const mm = mk(w, h); mm.getContext('2d').drawImage(mask, rx, ry, rw, rh, 0, 0, w, h);
  const ma = alphaOf(mm), hole = dilate(Uint8Array.from(ma, v => v > 0.12 ? 1 : 0), w, h, 2);
  const res = fromRGB(inpaintRGB(toRGB(a), hole, w, h), w, h);
  // 元の大きさにもどして、ぬったところだけ差しかえる(ふちはなじませる)
  const big = mk(rw, rh), bx = big.getContext('2d'); bx.imageSmoothingQuality = 'high'; bx.drawImage(res, 0, 0, rw, rh);
  if (s < 0.95) {   // 小さくして作ったので、まわりと同じくらいの細かいざらつきを足す
    const orig = mk(rw, rh); orig.getContext('2d').drawImage(src, rx, ry, rw, rh, 0, 0, rw, rh);
    const od = orig.getContext('2d').getImageData(0, 0, rw, rh).data, sd = blurCanvas(orig, 0.02).getContext('2d').getImageData(0, 0, rw, rh).data;
    const mdd = (() => { const t = mk(rw, rh); t.getContext('2d').drawImage(mask, rx, ry, rw, rh, 0, 0, rw, rh); return t.getContext('2d').getImageData(0, 0, rw, rh).data; })();
    // 場所ごとのざらつきの強さ(穴の中はまわりから広げる)
    const N2 = rw * rh, amp = new Float32Array(N2 * 3), wt = new Float32Array(N2);
    for (let i = 0; i < N2; i++) { let e = 0; for (let c = 0; c < 3; c++) e += Math.abs(od[i * 4 + c] - sd[i * 4 + c]); amp[i * 3] = amp[i * 3 + 1] = amp[i * 3 + 2] = e / 3; wt[i] = mdd[i * 4 + 3] < 10 ? 1 : 0; }
    const am = pushPull(amp, wt, rw, rh), D = bx.getImageData(0, 0, rw, rh), d = D.data;
    for (let i = 0; i < N2; i++) if (mdd[i * 4 + 3] > 5 && am[i * 3] > 1) { const g = (Math.random() + Math.random() + Math.random() - 1.5) * 2.2 * am[i * 3]; d[i * 4] += g; d[i * 4 + 1] += g; d[i * 4 + 2] += g; }
    bx.putImageData(D, 0, 0);
  }
  const fm = mk(rw, rh), fmx = fm.getContext('2d'); fmx.drawImage(mask, rx, ry, rw, rh, 0, 0, rw, rh);
  const soft = blurCanvas((() => { const g = mk(rw, rh), gx = g.getContext('2d'); for (let a2 = 0; a2 < 12; a2++) gx.drawImage(fm, Math.cos(a2 / 12 * 6.283) * 3 / s, Math.sin(a2 / 12 * 6.283) * 3 / s); gx.globalCompositeOperation = 'source-in'; gx.fillStyle = '#000'; gx.fillRect(0, 0, rw, rh); return g; })(), 0.01);
  bx.globalCompositeOperation = 'destination-in'; bx.drawImage(soft, 0, 0);
  const out = copyCanvas(src); out.getContext('2d').drawImage(big, rx, ry);
  return out;
};
const removeApply = () => {
  const { L, rt, canvas } = ST; ST = null; G = null;
  busy(true, '消しています…'); paint();
  setTimeout(() => {
    try {
      const out = inpaintCanvas(rt.src, canvas);
      if (out) { rt.src = out; rt.srcSaved = false; touch(L, true); commit(); toast('消しました。残っていたら、もう一度なぞってください'); }
    } catch (e) { console.error(e); toast('うまく消せませんでした'); }
    busy(false); paint();
  }, 40);
};

/* ---------- 3. 空の入れかえ ---------- */
const SKIES = [['blue', '青空'], ['cloud', '青空と雲'], ['sunset', '夕焼け'], ['pastel', 'ゆめかわ'], ['night', '星空'], ['orig', '元にもどす']];
const noiseLayer = (w, h, cells, seed) => { let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647; const n = mk(cells, Math.max(2, Math.round(cells * h / w))), nx = n.getContext('2d'), D = nx.createImageData(n.width, n.height); for (let i = 0; i < n.width * n.height; i++) { D.data[i * 4] = D.data[i * 4 + 1] = D.data[i * 4 + 2] = 255; D.data[i * 4 + 3] = rnd() * 255; } nx.putImageData(D, 0, 0); return scaled(n, w, h); };
const makeSky = (kind, w, h) => {
  const c = mk(w, h), x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, h);
  const st = { blue: ['#2f78d8', '#6fb0ee', '#cfe8fb'], cloud: ['#3a82dc', '#79b8f0', '#d6ecfb'], sunset: ['#2c2f6e', '#a8467a', '#ff8a5c', '#ffd08a'], pastel: ['#b9a7ff', '#ffb6d5', '#ffe3c4'], night: ['#050818', '#121a46', '#2a3474'] }[kind];
  st.forEach((col, i) => g.addColorStop(i / (st.length - 1), col)); x.fillStyle = g; x.fillRect(0, 0, w, h);
  if (kind === 'cloud' || kind === 'sunset' || kind === 'pastel') {   // 雲: なめらかなノイズを重ねて、こい所だけ残す
    const cl = mk(w, h), cx2 = cl.getContext('2d');
    [[6, 1], [12, 0.5], [24, 0.25], [48, 0.12]].forEach(([cells, a], i) => { cx2.globalAlpha = a; cx2.drawImage(noiseLayer(w, h, cells, 99 + i * 31), 0, 0); });
    const D = cx2.getImageData(0, 0, w, h), d = D.data;
    for (let i = 0; i < w * h; i++) { const yy = (i / w | 0) / h, v = d[i * 4 + 3] / 255 / 1.87; let a = clamp((v - 0.5) * 4.5, 0, 1) * (1 - yy * 0.6); d[i * 4 + 3] = a * 235; if (kind === 'sunset') { d[i * 4] = 255; d[i * 4 + 1] = 190 - yy * 60; d[i * 4 + 2] = 170 - yy * 60; } if (kind === 'pastel') { d[i * 4] = 255; d[i * 4 + 1] = 245; d[i * 4 + 2] = 250; } }
    cx2.putImageData(D, 0, 0); x.drawImage(cl, 0, 0);
  }
  if (kind === 'night') { let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < w * h / 900; i++) { const r = rnd() < 0.08 ? 1.6 : 0.7; x.fillStyle = `rgba(255,255,${220 + rnd() * 35 | 0},${0.4 + rnd() * 0.6})`; x.beginPath(); x.arc(rnd() * w, rnd() * h, r * Math.max(1, w / 1000), 0, 7); x.fill(); } const m = x.createRadialGradient(w * 0.78, h * 0.18, 0, w * 0.78, h * 0.18, w * 0.06); m.addColorStop(0, '#fffbe6'); m.addColorStop(0.6, '#fff4c2'); m.addColorStop(1, 'rgba(255,244,194,0)'); x.fillStyle = m; x.fillRect(0, 0, w, h); }
  if (kind === 'sunset') { const sun = x.createRadialGradient(w * 0.5, h * 0.95, 0, w * 0.5, h * 0.95, w * 0.35); sun.addColorStop(0, 'rgba(255,240,190,.9)'); sun.addColorStop(1, 'rgba(255,200,120,0)'); x.fillStyle = sun; x.fillRect(0, 0, w, h); }
  return c;
};
const skyMask = L => {   // 上の方につながっている、明るくてなめらかな所を空とみる
  const rt = RT.get(L.id), k = Math.min(1, 360 / Math.max(L.iw, L.ih)), w = Math.max(4, Math.round(L.iw * k)), h = Math.max(4, Math.round(L.ih * k));
  const d = scaled(rt.src, w, h).getContext('2d').getImageData(0, 0, w, h).data, N = w * h, lum = new Float32Array(N), cand = new Uint8Array(N);
  for (let i = 0; i < N; i++) lum[i] = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, gx = lum[i + 1] - lum[i - 1], gy = lum[i + w] - lum[i - w], gr = Math.hypot(gx, gy), r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const blue = b >= r - 5 && b > 90, gray = mx - mn < 40 && lum[i] > 150, warm = r > 150 && lum[i] > 120;   // 青空・くもり空・夕方
    if (gr < 14 && (blue || gray || warm)) cand[i] = 1;
  }
  for (let x = 0; x < w; x++) { cand[x] = cand[x + w]; cand[(h - 1) * w + x] = cand[(h - 2) * w + x]; } for (let y = 0; y < h; y++) { cand[y * w] = cand[y * w + 1]; cand[y * w + w - 1] = cand[y * w + w - 2]; }
  const reg = new Uint8Array(N), st = [];
  for (let x = 0; x < w; x++) if (cand[x]) { reg[x] = 1; st.push(x); }
  while (st.length) { const i = st.pop(), x = i % w; for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < N && !reg[j] && cand[j]) { const dd = Math.abs(d[i * 4] - d[j * 4]) + Math.abs(d[i * 4 + 1] - d[j * 4 + 1]) + Math.abs(d[i * 4 + 2] - d[j * 4 + 2]); if (dd < 40) { reg[j] = 1; st.push(j); } } }
  let n = 0; const prob = new Float32Array(N); for (let i = 0; i < N; i++) if (reg[i]) { prob[i] = 1; n++; }
  if (n < N * 0.03) return null;
  return refineToMask(L, prob, w, h);
};
MORE_SUB.sky = L => {
  const rt = RT.get(L.id), base = rt.src;
  busy(true, '空を探しています…');
  setTimeout(() => {
    const m = skyMask(L); busy(false);
    if (!m) return toast('空が見つかりませんでした(空が写真の上の方にあると見つけやすいです)');
    let cur = 'orig';
    const apply = v => {
      cur = v;
      if (v === 'orig') rt.src = base;
      else {
        const out = copyCanvas(base), ox = out.getContext('2d');
        // 景色の色を空に合わせる
        const tone = { sunset: ['rgba(255,140,80,.22)', 'soft-light'], night: ['rgba(10,20,70,.55)', 'multiply'], pastel: ['rgba(255,170,210,.18)', 'soft-light'] }[v];
        if (tone) { const t = mk(L.iw, L.ih), tx = t.getContext('2d'); tx.fillStyle = tone[0]; tx.fillRect(0, 0, L.iw, L.ih); tx.globalCompositeOperation = 'destination-out'; tx.drawImage(m, 0, 0); ox.globalCompositeOperation = tone[1]; ox.drawImage(t, 0, 0); ox.globalCompositeOperation = 'source-over'; }
        const sk = makeSky(v, L.iw, L.ih), sx = sk.getContext('2d'); sx.globalCompositeOperation = 'destination-in'; sx.drawImage(m, 0, 0);
        ox.drawImage(sk, 0, 0); rt.src = out;
      }
      rt.srcSaved = false; touch(L, true); paint();
    };
    const html = () => `<div class="sh">空の入れかえ</div><div class="hs">${chips('sk', SKIES, cur)}</div><p class="note">空を自動で見つけて入れかえます。はみ出したら「↶」でもどして、「修正」のブラシで直せます。</p><button class="btn" data-a="ok">できた</button>`;
    openSheet(html(), { sk: v => { apply(v); refill(html()); }, ok: () => closeSheet() }, { light: true, onClose: () => { if (cur !== 'orig') { commit(); } } });
    apply('cloud'); refill(html());
  }, 40);
};

/* ---------- 4. 色ごとの調整 ---------- */
const HUES = [['red', '赤', 0, '#e8414d'], ['orange', 'オレンジ', 30, '#ff9a3c'], ['yellow', '黄', 58, '#f5d33c'], ['green', '緑', 120, '#4cb860'], ['aqua', '水色', 185, '#3cc6d6'], ['blue', '青', 228, '#3d6df2'], ['purple', '紫', 275, '#9b5cf0'], ['pink', 'ピンク', 325, '#ff6fb0']];
// 1つの色(r,g,b 0〜255)に、色ごとの調整をかける
const hslAdj = (r, g, b, hs) => {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (d < 4) return [r, g, b];
  let hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh *= 60; if (hh < 0) hh += 360;
  let dh = 0, dsat = 0, dl = 0;
  for (let k = 0; k < 8; k++) {
    const v = hs[HUES[k][0]]; if (!v) continue;
    const c = HUES[k][2], prev = HUES[(k + 7) % 8][2], next = HUES[(k + 1) % 8][2];
    let df = hh - c; if (df > 180) df -= 360; if (df < -180) df += 360;
    const span = df >= 0 ? ((next - c + 360) % 360) : ((c - prev + 360) % 360), wgt = Math.max(0, 1 - Math.abs(df) / span);
    if (wgt > 0) { dh += v[0] * wgt; dsat += v[1] * wgt; dl += v[2] * wgt; }
  }
  if (!dh && !dsat && !dl) return [r, g, b];
  const cw = Math.min(1, d / 50);   // 色がうすい所(灰色)はあまり変えない
  let l = (mx + mn) / 510, s = d / 255 / (1 - Math.abs(2 * l - 1) || 1);
  hh = (hh + dh * 0.35 * cw + 360) % 360; s = clamp(s * (1 + dsat / 100 * cw), 0, 1); l = clamp(l + dl / 100 * 0.3 * cw, 0, 1);
  const C = (1 - Math.abs(2 * l - 1)) * s, X = C * (1 - Math.abs((hh / 60) % 2 - 1)), m = l - C / 2, sx = (hh / 60) | 0;
  const [r1, g1, b1] = [[C, X, 0], [X, C, 0], [0, C, X], [0, X, C], [X, 0, C], [C, 0, X]][sx % 6];
  return [(r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255];
};
let hslSel = 'red';
MORE_SUB.hsl = L => {
  let t;
  const cur = () => (L.adj.hsl && L.adj.hsl[hslSel]) || [0, 0, 0];
  const html = () => `<div class="sh">色ごとの調整<button data-a="reset">リセット</button></div>
    <div class="hues">${HUES.map(([k, n, , c]) => `<button class="hue ${k === hslSel ? 'on' : ''}" data-a="hue" data-v="${k}"><i style="background:${c}"></i>${n}</button>`).join('')}</div>
    ${slider('h0', '色み', cur()[0])}${slider('h1', 'あざやかさ', cur()[1])}${slider('h2', '明るさ', cur()[2])}
    <p class="note">えらんだ色のところだけを変えます。例: 空を青くこく、肌の赤みをおさえる、葉っぱを明るく。</p>`;
  const done = () => { clearTimeout(t); t = 0; S.preview = false; const h = L.adj.hsl; if (h && Object.values(h).every(v => !v[0] && !v[1] && !v[2])) L.adj.hsl = null; touch(L, true); paint(); commit(); };
  const set = i => v => { const h = L.adj.hsl = { ...(L.adj.hsl || {}) }, a = [...cur()]; a[i] = +v; h[hslSel] = a; S.preview = true; draw(); clearTimeout(t); t = setTimeout(done, 700); };
  openSheet(html(), {
    hue: v => { hslSel = v; refill(html()); }, h0: set(0), h1: set(1), h2: set(2), h0End: done, h1End: done, h2End: done,
    reset: () => { L.adj.hsl = null; done(); refill(html()); },
  }, { light: true, onClose: () => { if (S.preview) done(); } });
};
