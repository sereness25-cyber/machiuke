'use strict';
/* フォトアトリエ — 追加の機能(背景ぼかし・物を消す・空・色ごと・コラージュ・シール・吹き出し・イラスト風・定規・左右対称・自作ペン・証明写真・動くスタンプ) */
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

/* ---------- 5. コラージュ ---------- */
const COL_ROWS = { 1: [[1]], 2: [[1, 1], [2]], 3: [[1, 2], [2, 1], [3]], 4: [[2, 2], [1, 3], [3, 1]], 5: [[2, 3], [3, 2], [1, 2, 2]], 6: [[3, 3], [2, 2, 2], [1, 2, 3]], 7: [[3, 4], [2, 3, 2], [1, 3, 3]], 8: [[4, 4], [3, 2, 3], [2, 3, 3]], 9: [[3, 3, 3], [2, 3, 4]] };
// 並べ方: rows=各段の数。tr=true なら縦と横を入れかえる
const colCells = (rows, tr) => { const out = []; rows.forEach((n, r) => { for (let i = 0; i < n; i++) { const c = [i / n, r / rows.length, 1 / n, 1 / rows.length]; out.push(tr ? [c[1], c[0], c[3], c[2]] : c); } }); return out; };
const colLayouts = n => { const L = []; (COL_ROWS[n] || [[n]]).forEach(r => { L.push(colCells(r, false)); if (r.length > 1 || r[0] > 1) L.push(colCells(r, true)); }); return L; };
const COL_AR = [['1', '正方形'], ['0.8', '縦 4:5'], ['0.5625', 'スマホ 9:16'], ['1.333', '横 4:3']];
const coverDraw = (x, img, dx, dy, dw, dh) => { const s = Math.max(dw / img.width, dh / img.height), sw = dw / s, sh = dh / s; x.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, dx, dy, dw, dh); };
const collageStart = async () => {
  const fs = (await pickFiles(true)).slice(0, 9); if (!fs.length) return;
  busy(true, '写真を読みこみ中…'); const ims = [];
  for (const f of fs) { const r = await importBlob(f); if (r) ims.push(r); }
  busy(false); if (!ims.length) return toast('写真を読みこめませんでした');
  const o = { lay: 0, ar: '1', gap: 3, round: 2, bg: '#ffffff' }, lays = colLayouts(ims.length);
  const geo = (W, H, cell) => { const g = o.gap / 100 * Math.min(W, H), [x, y, w, h] = cell; return [x * W + g * (x === 0 ? 1 : 0.5), y * H + g * (y === 0 ? 1 : 0.5), w * W - g * ((x === 0 ? 1 : 0.5) + (x + w >= 0.999 ? 1 : 0.5)), h * H - g * ((y === 0 ? 1 : 0.5) + (y + h >= 0.999 ? 1 : 0.5))]; };
  const draw1 = (W, H, cells, round) => { const c = mk(W, H), x = c.getContext('2d'); x.fillStyle = o.bg; x.fillRect(0, 0, W, H); cells.forEach((cell, i) => { const [gx, gy, gw, gh] = geo(W, H, cell), im = ims[i % ims.length].c; x.save(); x.beginPath(); if (x.roundRect) x.roundRect(gx, gy, gw, gh, round / 100 * Math.min(W, H)); else x.rect(gx, gy, gw, gh); x.clip(); coverDraw(x, im, gx, gy, gw, gh); x.restore(); }); return c; };
  const thumb = cells => { const ar = +o.ar, W = ar >= 1 ? 64 : 64 * ar, H = ar >= 1 ? 64 / ar : 64, c = mk(W, H), x = c.getContext('2d'); x.fillStyle = '#e6e2dc'; x.fillRect(0, 0, W, H); cells.forEach(cell => { const [a, b, w, h] = cell; x.fillStyle = '#7d7a86'; x.fillRect(a * W + 1.5, b * H + 1.5, w * W - 3, h * H - 3); }); return c.toDataURL(); };
  const html = () => { const ar = +o.ar, pw = ar >= 1 ? 300 : 300 * ar, ph = ar >= 1 ? 300 / ar : 300; return `<div class="sh">コラージュ(${ims.length}枚)</div>
    <div class="stkprev"><img src="${draw1(pw * 2, ph * 2, lays[o.lay], o.round).toDataURL('image/jpeg', 0.85)}" alt="" style="max-height:260px"></div>
    <div class="lab">ならべ方</div><div class="hs">${lays.map((l, i) => `<button class="chip lay ${i === o.lay ? 'on' : ''}" data-a="lay" data-v="${i}"><img src="${thumb(l)}" alt=""></button>`).join('')}</div>
    <div class="lab">形</div><div class="hs">${chips('ar', COL_AR, o.ar)}</div>
    ${slider('gap', 'すき間', o.gap, 0, 10)}${slider('round', '角まる', o.round, 0, 20)}
    <div class="lab">すき間の色</div><div class="row">${swatches('bg', o.bg)}</div>
    <button class="btn" data-a="go">これで作る</button><p class="note">作ったあとも、1枚ずつ動かしたり、切り抜いたり、直したりできます。</p>`; };
  let t;
  const re = () => { clearTimeout(t); t = setTimeout(() => refill(html()), 120); };
  openSheet(html(), {
    lay: v => { o.lay = +v; refill(html()); }, ar: v => { o.ar = v; refill(html()); }, bg: v => { o.bg = v; refill(html()); },
    gap: v => { o.gap = +v; re(); }, round: v => { o.round = +v; re(); },
    go: () => {
      closeSheet(); busy(true, 'コラージュを作っています…');
      const ar = +o.ar, W = ar >= 1 ? 2400 : Math.round(2400 * ar), H = ar >= 1 ? Math.round(2400 / ar) : 2400;
      RT.clear(); P = { id: uid(), name: 'コラージュ', w: W, h: H, bg: o.bg, layers: [] };
      lays[o.lay].forEach((cell, i) => {
        const [gx, gy, gw, gh] = geo(W, H, cell), im = ims[i % ims.length], c = mk(gw, gh); coverDraw(c.getContext('2d'), im.c, 0, 0, c.width, c.height);
        const L = { id: uid(), t: 'img', name: '写真' + (i + 1), x: gx + gw / 2, y: gy + gh / 2, s: 1, r: 0, fx: 1, fy: 1, op: 1, blend: 'source-over', vis: true, iw: c.width, ih: c.height, img: null, edit: null, mask: null, adj: { ...ADJ0 } };
        let m = null; if (o.round) { m = mk(c.width, c.height); const mx = m.getContext('2d'); mx.fillStyle = '#fff'; mx.beginPath(); if (mx.roundRect) mx.roundRect(0, 0, c.width, c.height, o.round / 100 * Math.min(W, H)); else mx.rect(0, 0, c.width, c.height); mx.fill(); }
        RT.set(L.id, { src: c, mask: m, out: null, fin: null, dirty: true, adjDirty: true, srcSaved: false, maskSaved: !m });
        P.layers.push(L);
      });
      busy(false); startEditor(); hint('写真をタップして選ぶと、動かしたり直したりできます');
    },
  }, { light: true });
};

/* ---------- 6. シール ---------- */
const SEAL_DRAW = {
  heart: (x, s, c) => { x.fillStyle = c; shapePath(x, 'heart', s, s); x.fill(); },
  star: (x, s, c) => { x.fillStyle = c; shapePath(x, 'star', s, s); x.fill(); },
  kira: (x, s, c) => { const k = (cx0, cy0, r) => { x.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, rr = i % 2 ? r * 0.16 : r; x.lineTo(cx0 + Math.cos(a - Math.PI / 2) * rr, cy0 + Math.sin(a - Math.PI / 2) * rr); } x.closePath(); x.fill(); }; x.fillStyle = c; k(s * 0.42, s * 0.5, s * 0.38); k(s * 0.78, s * 0.24, s * 0.16); k(s * 0.8, s * 0.78, s * 0.12); },
  ribbon: (x, s, c) => { x.fillStyle = c; const m = s / 2; x.beginPath(); x.moveTo(m, m); x.bezierCurveTo(s * 0.3, s * 0.1, s * 0.02, s * 0.2, s * 0.08, m); x.bezierCurveTo(s * 0.02, s * 0.8, s * 0.3, s * 0.9, m, m); x.bezierCurveTo(s * 0.7, s * 0.1, s * 0.98, s * 0.2, s * 0.92, m); x.bezierCurveTo(s * 0.98, s * 0.8, s * 0.7, s * 0.9, m, m); x.fill(); x.beginPath(); x.moveTo(s * 0.45, s * 0.55); x.lineTo(s * 0.3, s * 0.95); x.lineTo(s * 0.4, s * 0.9); x.lineTo(s * 0.47, s * 0.98); x.lineTo(s * 0.5, s * 0.6); x.lineTo(s * 0.53, s * 0.98); x.lineTo(s * 0.6, s * 0.9); x.lineTo(s * 0.7, s * 0.95); x.lineTo(s * 0.55, s * 0.55); x.fill(); x.fillStyle = 'rgba(0,0,0,.15)'; x.beginPath(); x.arc(m, m, s * 0.08, 0, 7); x.fill(); },
  crown: (x, s, c) => { x.fillStyle = c; x.beginPath(); x.moveTo(s * 0.1, s * 0.8); x.lineTo(s * 0.06, s * 0.3); x.lineTo(s * 0.3, s * 0.52); x.lineTo(s * 0.5, s * 0.18); x.lineTo(s * 0.7, s * 0.52); x.lineTo(s * 0.94, s * 0.3); x.lineTo(s * 0.9, s * 0.8); x.closePath(); x.fill(); x.fillStyle = '#fff'; [[0.06, 0.3], [0.5, 0.18], [0.94, 0.3]].forEach(([a, b]) => { x.beginPath(); x.arc(a * s, b * s, s * 0.05, 0, 7); x.fill(); }); },
  note: (x, s, c) => { x.fillStyle = c; x.strokeStyle = c; x.lineWidth = s * 0.06; x.beginPath(); x.ellipse(s * 0.3, s * 0.75, s * 0.14, s * 0.1, -0.4, 0, 7); x.fill(); x.beginPath(); x.ellipse(s * 0.72, s * 0.65, s * 0.14, s * 0.1, -0.4, 0, 7); x.fill(); x.beginPath(); x.moveTo(s * 0.42, s * 0.72); x.lineTo(s * 0.42, s * 0.2); x.lineTo(s * 0.84, s * 0.1); x.lineTo(s * 0.84, s * 0.62); x.stroke(); x.lineWidth = s * 0.1; x.beginPath(); x.moveTo(s * 0.42, s * 0.24); x.lineTo(s * 0.84, s * 0.14); x.stroke(); },
  flower: (x, s, c) => { x.fillStyle = c; for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5 - Math.PI / 2; x.beginPath(); x.arc(s / 2 + Math.cos(a) * s * 0.24, s / 2 + Math.sin(a) * s * 0.24, s * 0.2, 0, 7); x.fill(); } x.fillStyle = '#ffd36e'; x.beginPath(); x.arc(s / 2, s / 2, s * 0.14, 0, 7); x.fill(); },
  cloud: (x, s, c) => { x.fillStyle = c; [[0.3, 0.6, 0.18], [0.5, 0.45, 0.24], [0.7, 0.58, 0.18], [0.5, 0.65, 0.18]].forEach(([a, b, r]) => { x.beginPath(); x.arc(a * s, b * s, r * s, 0, 7); x.fill(); }); },
  drop: (x, s, c) => { x.fillStyle = c; x.beginPath(); x.moveTo(s * 0.5, s * 0.08); x.bezierCurveTo(s * 0.5, s * 0.3, s * 0.2, s * 0.5, s * 0.2, s * 0.66); x.arc(s * 0.5, s * 0.66, s * 0.3, Math.PI, 0, true); x.bezierCurveTo(s * 0.8, s * 0.5, s * 0.5, s * 0.3, s * 0.5, s * 0.08); x.fill(); x.fillStyle = 'rgba(255,255,255,.7)'; x.beginPath(); x.ellipse(s * 0.38, s * 0.66, s * 0.05, s * 0.1, 0.3, 0, 7); x.fill(); },
  anger: (x, s, c) => { x.strokeStyle = c; x.lineWidth = s * 0.1; x.lineCap = 'round'; for (let i = 0; i < 4; i++) { x.save(); x.translate(s / 2, s / 2); x.rotate(i * Math.PI / 2); x.beginPath(); x.moveTo(s * 0.08, s * 0.38); x.quadraticCurveTo(s * 0.1, s * 0.12, s * 0.36, s * 0.1); x.stroke(); x.restore(); } },
  ears: (x, s, c) => { x.fillStyle = c; [[0.22, -1], [0.78, 1]].forEach(([a, d]) => { x.beginPath(); x.moveTo(a * s - s * 0.18, s * 0.75); x.lineTo(a * s + d * s * 0.04, s * 0.15); x.lineTo(a * s + s * 0.18, s * 0.75); x.closePath(); x.fill(); }); x.fillStyle = '#ffb6d5'; [[0.22, -1], [0.78, 1]].forEach(([a, d]) => { x.beginPath(); x.moveTo(a * s - s * 0.09, s * 0.7); x.lineTo(a * s + d * s * 0.03, s * 0.32); x.lineTo(a * s + s * 0.09, s * 0.7); x.closePath(); x.fill(); }); },
  arrow: (x, s, c) => { x.fillStyle = c; x.beginPath(); x.moveTo(s * 0.06, s * 0.4); x.lineTo(s * 0.6, s * 0.4); x.lineTo(s * 0.6, s * 0.2); x.lineTo(s * 0.95, s * 0.5); x.lineTo(s * 0.6, s * 0.8); x.lineTo(s * 0.6, s * 0.6); x.lineTo(s * 0.06, s * 0.6); x.closePath(); x.fill(); },
  lines: (x, s, c) => { x.strokeStyle = c; x.lineCap = 'round'; for (let i = 0; i < 9; i++) { const a = -Math.PI * 0.85 + i * Math.PI * 0.7 / 8; x.lineWidth = s * (i % 2 ? 0.03 : 0.05); x.beginPath(); x.moveTo(s / 2 + Math.cos(a) * s * 0.25, s * 0.9 + Math.sin(a) * s * 0.25); x.lineTo(s / 2 + Math.cos(a) * s * 0.48, s * 0.9 + Math.sin(a) * s * 0.48); x.stroke(); } },
};
const SEALS = [['heart', 'ハート'], ['star', 'ほし'], ['kira', 'キラキラ'], ['ribbon', 'リボン'], ['crown', '王冠'], ['note', '音符'], ['flower', 'お花'], ['cloud', 'くも'], ['drop', 'しずく'], ['anger', 'おこ'], ['ears', 'ねこ耳'], ['arrow', 'やじるし'], ['lines', 'ぱっ']];
const EMOJI = '😀😂🥰😍😎🥺😭😡🤔😴🤩😇💖💕✨⭐️🌟🔥🎉🎀👑🌸🌈☀️🌙☁️❄️🍓🍰🍩☕️🐱🐶🐰🐻🦄💐🎵💡💯👍✌️🙏👀💬💤💦❗️❓'.match(/\p{Extended_Pictographic}\uFE0F?|❗️|❓/gu);
const sealCanvas = (kind, col, outline) => {
  const s = 400, c = mk(s, s), x = c.getContext('2d');
  if (kind.startsWith('e:')) { x.font = `${s * 0.8}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(kind.slice(2), s / 2, s * 0.54); }
  else SEAL_DRAW[kind](x, s, col);
  if (!outline) return c;
  const o = mk(s, s), ox = o.getContext('2d'), sil = copyCanvas(c), sx = sil.getContext('2d'); sx.globalCompositeOperation = 'source-in'; sx.fillStyle = '#fff'; sx.fillRect(0, 0, s, s);
  ox.scale(0.88, 0.88); ox.translate(s * 0.068, s * 0.068); for (let a = 0; a < 24; a++) ox.drawImage(sil, Math.cos(a / 24 * 6.283) * 14, Math.sin(a / 24 * 6.283) * 14); ox.drawImage(c, 0, 0); return o;
};
const addImageLayer = (c, name, size = 0.3) => {
  const L = { id: uid(), t: 'img', png: true, name, x: P.w / 2, y: P.h / 2, s: Math.min(P.w, P.h) * size / Math.max(c.width, c.height), r: 0, fx: 1, fy: 1, op: 1, blend: 'source-over', vis: true, iw: c.width, ih: c.height, img: null, edit: null, mask: null, adj: { ...ADJ0 } };
  RT.set(L.id, { src: c, mask: null, out: null, fin: null, dirty: true, adjDirty: true, srcSaved: false, maskSaved: true });
  P.layers.push(L); S.sel = L.id; setMode('move', true); paint(); commit(); return L;
};
let sealTab = 'cute', sealCol = '#ff8fb0', sealOut = true, sealUrls = [];
const sealSheet = async () => {
  const mine = sealTab === 'mine' ? await DB.all('seals') : [];
  sealUrls.forEach(u => URL.revokeObjectURL(u)); sealUrls = mine.map(m => URL.createObjectURL(m.blob));
  const grid = sealTab === 'cute' ? SEALS.map(([k, n]) => `<button class="stk" data-a="put" data-v="${k}"><img src="${sealCanvas(k, sealCol, sealOut).toDataURL()}" alt="${n}"></button>`).join('')
    : sealTab === 'emoji' ? EMOJI.map(e => `<button class="stk emo" data-a="put" data-v="e:${e}">${e}</button>`).join('')
    : mine.length ? mine.map((m, i) => `<button class="stk" data-a="mine" data-v="${i}"><img src="${sealUrls[i]}" alt=""></button>`).join('') : '';
  const html = `<div class="sh">シール</div><div class="hs">${chips('tab', [['cute', 'かわいい'], ['emoji', '絵文字'], ['mine', 'マイシール']], sealTab)}</div>
    ${sealTab === 'cute' ? `<div class="row" style="margin:8px 0">${swatches('col', sealCol)}</div>` : ''}
    ${sealTab !== 'mine' ? `<div class="hs" style="margin-bottom:8px">${chips('out', [['1', '白ふちあり'], ['0', 'ふちなし']], sealOut ? '1' : '0')}</div>` : ''}
    <div class="stkgrid seals">${grid}</div>
    ${sealTab === 'mine' ? `<p class="note">${mine.length ? 'タップで貼ります。長押しで消せます。' : 'まだありません。'}描いた絵や切り抜いた写真をえらんで、「動かす」→「シールに保存」で、ここに入ります。</p>` : ''}`;
  openSheet(html, {
    tab: v => { sealTab = v; sealSheet(); }, col: v => { sealCol = v; sealSheet(); }, out: v => { sealOut = v === '1'; sealSheet(); },
    put: v => { closeSheet(); addImageLayer(sealCanvas(v, sealCol, sealOut), 'シール', 0.25); hint('指で動かし、2本指で大きさと向きを変えます'); },
    mine: async v => { const m = mine[+v]; closeSheet(); addImageLayer(await blobToCanvas(m.blob), 'シール', 0.3); },
  }, { light: true });
  // 長押しで消す
  sheetIn.querySelectorAll('[data-a=mine]').forEach(b => { let t; b.addEventListener('pointerdown', () => { t = setTimeout(async () => { t = 0; if (await confirmAsk('このシールを消しますか?', '消す')) { await DB.del('seals', mine[+b.dataset.v].id); sealSheet(); } }, 650); }); ['pointerup', 'pointerleave', 'pointercancel'].forEach(e => b.addEventListener(e, () => clearTimeout(t))); });
};
const saveSeal = async L => {   // えらんだレイヤーを、まわりの透明をけずってマイシールに
  const f = finOf(L); if (!f) return;
  const d = f.getContext('2d').getImageData(0, 0, f.width, f.height).data; let x0 = f.width, y0 = f.height, x1 = -1, y1 = -1;
  for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) if (d[(y * f.width + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return toast('何も写っていません');
  const k = Math.min(1, 800 / Math.max(x1 - x0 + 1, y1 - y0 + 1)), c = mk((x1 - x0 + 1) * k, (y1 - y0 + 1) * k); c.getContext('2d').drawImage(f, x0, y0, x1 - x0 + 1, y1 - y0 + 1, 0, 0, c.width, c.height);
  await DB.put('seals', { id: uid(), blob: await toBlob(c) }); toast('マイシールに保存しました。「文字」→「シール」から何度でも貼れます');
};

/* ---------- 7. 吹き出し ---------- */
const BUBBLES = { bubble: 1, think: 1, shout: 1, box: 1 };
const TAILS = [['bl', '左下'], ['br', '右下'], ['tl', '左上'], ['tr', '右上'], ['none', 'なし']];
const bubblePad = L => BUBBLES[L.style] ? { w: L.size * (L.style === 'shout' ? 2.4 : 1.4), h: L.size * (L.style === 'shout' ? 2.0 : 1.2) } : null;
const drawBubble = (x, L, b) => {
  const pd = bubblePad(L), w = b.w + pd.w, h = b.h + pd.h, lw = Math.max(2, L.size * 0.09), tail = L.tail || 'bl';
  x.save(); x.fillStyle = L.sub; x.strokeStyle = '#2b2a33'; x.lineWidth = lw; x.lineJoin = 'round';
  const tx = tail[1] === 'l' ? -w * 0.22 : w * 0.22, ty = tail[0] === 'b' ? h / 2 : -h / 2, dir = tail[0] === 'b' ? 1 : -1, sx = tail[1] === 'l' ? -1 : 1;
  const tailPath = () => { x.moveTo(tx - w * 0.07, ty - dir * lw); x.lineTo(tx + sx * w * 0.02 - sx * w * 0.16, ty + dir * h * 0.42); x.lineTo(tx + w * 0.07, ty - dir * lw); };
  if (L.style === 'think') {
    x.beginPath(); const n = 12; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, r = Math.min(w, h) * 0.2; x.moveTo(Math.cos(a) * w / 2 + r, Math.sin(a) * h / 2); x.arc(Math.cos(a) * w / 2 * 0.86, Math.sin(a) * h / 2 * 0.86, r, 0, 7); } x.stroke(); x.fill();
    x.beginPath(); x.ellipse(0, 0, w / 2 * 0.92, h / 2 * 0.92, 0, 0, 7); x.fill();
    if (tail !== 'none') [[0.62, 0.11], [0.85, 0.07]].forEach(([k, r]) => { x.beginPath(); x.arc(tx * (1 + k * 0.6), ty + dir * h * k * 0.5, Math.min(w, h) * r, 0, 7); x.fill(); x.stroke(); });
  } else if (L.style === 'shout') {
    x.beginPath(); const n = 18; for (let i = 0; i < n * 2; i++) { const a = i / (n * 2) * Math.PI * 2, k = i % 2 ? 0.78 : 1.02 + (i % 4 === 0 ? 0.1 : 0); x.lineTo(Math.cos(a) * w / 2 * k, Math.sin(a) * h / 2 * k); } x.closePath(); x.fill(); x.stroke();
  } else {
    x.beginPath();
    if (L.style === 'box') x.rect(-w / 2, -h / 2, w, h); else x.ellipse(0, 0, w / 2, h / 2, 0, 0, 7);
    x.stroke();
    if (tail !== 'none' && L.style === 'bubble') { x.beginPath(); tailPath(); x.closePath(); x.fill(); x.stroke(); }
    x.beginPath(); if (L.style === 'box') x.rect(-w / 2, -h / 2, w, h); else x.ellipse(0, 0, w / 2, h / 2, 0, 0, 7); x.fill();
  }
  x.restore();
};
const bubbleSheet = () => newTextInline({ style: 'bubble', color: '#2b2a33', sub: '#ffffff', tail: 'bl', text: '', size: Math.round(Math.min(P.w, P.h) * 0.06), y: P.h * 0.3 });

/* ---------- 8. イラスト風 ---------- */
const ARTS = [['rough', '漫画ラフ'], ['roughb', '水色ラフ'], ['manga', '漫画(トーン)'], ['anime', 'アニメ風'], ['water', '水彩画風'], ['pencil', 'えんぴつ画'], ['line', 'ぬりえ線画'], ['dot', 'ドット絵'], ['pop', 'ポップ'], ['orig', '元にもどす']];
const lumArr = d => { const n = d.length / 4, o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2]; return o; };
const sobel = (l, w, h) => { const o = new Float32Array(w * h); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x, gx = l[i - w + 1] + 2 * l[i + 1] + l[i + w + 1] - l[i - w - 1] - 2 * l[i - 1] - l[i + w - 1], gy = l[i + w - 1] + 2 * l[i + w] + l[i + w + 1] - l[i - w - 1] - 2 * l[i - w] - l[i - w + 1]; o[i] = Math.hypot(gx, gy); } return o; };
const paper = (x, w, h, a) => { const n = noiseLayer(w, h, Math.max(8, w / 3 | 0), 5); x.save(); x.globalAlpha = a; x.globalCompositeOperation = 'multiply'; const t = mk(w, h), tx = t.getContext('2d'); tx.fillStyle = '#ece6da'; tx.fillRect(0, 0, w, h); tx.globalCompositeOperation = 'destination-out'; tx.drawImage(n, 0, 0); x.drawImage(t, 0, 0); x.restore(); };
const artify = (src, kind) => {
  const k = Math.min(1, 1200 / Math.max(src.width, src.height)), w = Math.round(src.width * k), h = Math.round(src.height * k);
  let c = scaled(src, w, h); const x = () => c.getContext('2d');
  if (kind === 'anime' || kind === 'water' || kind === 'pop') {
    const sm = blurCanvas(c, kind === 'water' ? 0.05 : 0.025), d0 = c.getContext('2d').getImageData(0, 0, w, h).data, D = sm.getContext('2d').getImageData(0, 0, w, h), d = D.data;
    const lv = kind === 'pop' ? 4 : kind === 'anime' ? 7 : 9, st = 255 / (lv - 1), sat = kind === 'pop' ? 1.8 : kind === 'anime' ? 1.3 : 1.1;
    for (let i = 0; i < w * h; i++) {
      let r = (d[i * 4] + d0[i * 4]) / 2, g = (d[i * 4 + 1] + d0[i * 4 + 1]) / 2, b = (d[i * 4 + 2] + d0[i * 4 + 2]) / 2; const l = 0.3 * r + 0.59 * g + 0.11 * b;
      r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat;
      if (kind !== 'water') { r = Math.round(r / st) * st; g = Math.round(g / st) * st; b = Math.round(b / st) * st; } else { r = r * 0.9 + 26; g = g * 0.9 + 24; b = b * 0.9 + 22; }
      d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b; d[i * 4 + 3] = d0[i * 4 + 3];
    }
    c = mk(w, h); x().putImageData(D, 0, 0);
    const e = sobel(lumArr(blurCanvas(scaled(src, w, h), 0.01).getContext('2d').getImageData(0, 0, w, h).data), w, h), L = x().getImageData(0, 0, w, h), ld = L.data, th = kind === 'water' ? 70 : 90;
    for (let i = 0; i < w * h; i++) { const v = clamp((e[i] - th) / 120, 0, 1) * (kind === 'water' ? 0.35 : 0.85); ld[i * 4] *= 1 - v; ld[i * 4 + 1] *= 1 - v; ld[i * 4 + 2] *= 1 - v; }
    x().putImageData(L, 0, 0);
    if (kind === 'water') { const bl = blurCanvas(c, 0.012); x().globalAlpha = 0.5; x().drawImage(bl, 0, 0); x().globalAlpha = 1; paper(x(), w, h, 0.5); }
  } else if (kind === 'pencil' || kind === 'line') {
    const D = x().getImageData(0, 0, w, h), d = D.data, g = lumArr(d), inv = mk(w, h), iv = inv.getContext('2d'), ID = iv.createImageData(w, h);
    for (let i = 0; i < w * h; i++) { ID.data[i * 4] = ID.data[i * 4 + 1] = ID.data[i * 4 + 2] = 255 - g[i]; ID.data[i * 4 + 3] = 255; }
    iv.putImageData(ID, 0, 0); const bd = blurCanvas(inv, kind === 'line' ? 0.012 : 0.03).getContext('2d').getImageData(0, 0, w, h).data;
    for (let i = 0; i < w * h; i++) {
      let v = Math.min(255, g[i] * 255 / Math.max(1, 255 - bd[i * 4]));   // 覆い焼き → えんぴつの線
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
    }
    if (kind === 'line') {   // ぬりえ: 暗い面はぬらずに、ふちだけを線にする(DoG)
      const gc = mk(w, h), gx = gc.getContext('2d'), GD = gx.createImageData(w, h); for (let i = 0; i < w * h; i++) { GD.data[i * 4] = GD.data[i * 4 + 1] = GD.data[i * 4 + 2] = g[i]; GD.data[i * 4 + 3] = 255; } gx.putImageData(GD, 0, 0);
      const a1 = lumArr(blurCanvas(gc, 0.004).getContext('2d').getImageData(0, 0, w, h).data), a2 = lumArr(blurCanvas(gc, 0.02).getContext('2d').getImageData(0, 0, w, h).data);
      for (let i = 0; i < w * h; i++) { const v = 255 - clamp((a2[i] - a1[i] - 2.5) * 20, 0, 255); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; }
    }
    x().putImageData(D, 0, 0); if (kind === 'pencil') paper(x(), w, h, 0.6);
  } else if (kind === 'rough' || kind === 'roughb' || kind === 'manga') {
    // 線: 細かい線と大きな輪郭を、DoG(ぼかしの差)で取りだす
    const g = lumArr(x().getImageData(0, 0, w, h).data), gc = mk(w, h), gx = gc.getContext('2d'), GD = gx.createImageData(w, h);
    for (let i = 0; i < w * h; i++) { GD.data[i * 4] = GD.data[i * 4 + 1] = GD.data[i * 4 + 2] = g[i]; GD.data[i * 4 + 3] = 255; } gx.putImageData(GD, 0, 0);
    const lum = k => lumArr(blurCanvas(gc, k).getContext('2d').getImageData(0, 0, w, h).data);
    const f1 = lum(0.004), f2 = lum(0.02), c1 = lum(0.01), c2 = lum(0.05), sm = lum(0.03);
    const ink = kind === 'roughb' ? [74, 127, 214] : kind === 'manga' ? [20, 20, 24] : [58, 58, 66];
    const lc = mk(w, h), lx = lc.getContext('2d'), LD = lx.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      const fine = clamp((f2[i] - f1[i] - 2.5) * (kind === 'manga' ? 26 : 26), 0, 255), big = clamp((c2[i] - c1[i] - 2) * 12, 0, 255);
      LD.data[i * 4] = ink[0]; LD.data[i * 4 + 1] = ink[1]; LD.data[i * 4 + 2] = ink[2]; LD.data[i * 4 + 3] = Math.max(fine, big);
    }
    lx.putImageData(LD, 0, 0);
    c = mk(w, h); const o = x(); o.fillStyle = '#fff'; o.fillRect(0, 0, w, h);
    if (kind === 'manga') {   // スクリーントーン: 暗さで「白・あみ点・黒」に分ける
      const D = o.getImageData(0, 0, w, h), d = D.data, sp = Math.max(4, Math.round(Math.max(w, h) / 120)), cs = Math.SQRT1_2;
      for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
        const i = y * w + xx, t = 1 - sm[i] / 255; let v = 255;
        if (t > 0.8) v = 20;
        else if (t > 0.4) { const u = (xx * cs + y * cs) / sp, q = (xx * cs - y * cs) / sp, du = u - Math.round(u), dq = q - Math.round(q), r = Math.sqrt(du * du + dq * dq), rad = t > 0.55 ? 0.36 : 0.22; v = r < rad ? 30 : 255; }
        d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
      }
      o.putImageData(D, 0, 0); o.drawImage(lc, 0, 0);
    } else {
      // 斜線(かげ): 暗いところに、ななめの線を引く
      const tone = mk(w, h), tx = tone.getContext('2d'), TD = tx.createImageData(w, h), sp = Math.max(6, Math.round(Math.max(w, h) / 90));
      for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
        const i = y * w + xx, t = 1 - sm[i] / 255; let a = 0;
        if (t > 0.62 && (xx + y) % sp < 1.3) a = 170;
        if (t > 0.8 && (xx - y + 10000) % sp < 1.3) a = 170;
        TD.data[i * 4] = ink[0]; TD.data[i * 4 + 1] = ink[1]; TD.data[i * 4 + 2] = ink[2]; TD.data[i * 4 + 3] = a;
      }
      tx.putImageData(TD, 0, 0);
      // 線をところどころとぎれさせる
      const br = noiseLayer(w, h, Math.max(16, w / 14 | 0), 11), bx = lc.getContext('2d'); bx.globalCompositeOperation = 'destination-in'; bx.globalAlpha = 1; bx.drawImage(br, 0, 0); bx.drawImage(br, 0, 0);
      o.globalAlpha = 0.5; o.drawImage(tone, 0, 0);
      // 何本も重ねたラフな線: 少しずつずらして3回なぞる
      let sd = 21; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647, j = Math.max(1.5, w / 400);
      for (let k = 0; k < 3; k++) { o.save(); o.globalAlpha = k ? 0.45 : 0.95; o.translate(w / 2 + (rnd() - 0.5) * j * 2, h / 2 + (rnd() - 0.5) * j * 2); o.rotate((rnd() - 0.5) * 0.006); o.scale(1 + (rnd() - 0.5) * 0.006, 1 + (rnd() - 0.5) * 0.006); o.drawImage(lc, -w / 2, -h / 2); o.restore(); }
      paper(o, w, h, 0.35);
    }
  } else if (kind === 'dot') {
    const cell = Math.max(3, Math.round(Math.max(w, h) / 72)), sw = Math.ceil(w / cell), sh = Math.ceil(h / cell), sm = scaled(c, sw, sh), D = sm.getContext('2d').getImageData(0, 0, sw, sh), d = D.data;
    for (let i = 0; i < d.length; i += 4) { d[i] = Math.round(d[i] / 51) * 51; d[i + 1] = Math.round(d[i + 1] / 51) * 51; d[i + 2] = Math.round(d[i + 2] / 51) * 51; }
    sm.getContext('2d').putImageData(D, 0, 0); c = mk(w, h); x().imageSmoothingEnabled = false; x().drawImage(sm, 0, 0, sw * cell, sh * cell);
  }
  const out = mk(src.width, src.height), ox = out.getContext('2d'); ox.imageSmoothingEnabled = kind !== 'dot'; ox.imageSmoothingQuality = 'high'; ox.drawImage(c, 0, 0, src.width, src.height);
  return out;
};
MORE_SUB.art = L => {
  const rt = RT.get(L.id), base = rt.src; let cur = 'orig';
  const html = () => `<div class="sh">イラスト風</div><div class="hs">${chips('ar', ARTS, cur)}</div><p class="note">写真を絵のようにします。「漫画ラフ」「水色ラフ」は下書きのような線と斜線のかげに、「漫画(トーン)」は黒い線とスクリーントーンになります。「ぬりえ線画」は「描く」でぬり絵が楽しめます。</p><button class="btn" data-a="ok">できた</button>`;
  openSheet(html(), {
    ar: v => { cur = v; busy(true, '絵にしています…'); setTimeout(() => { rt.src = v === 'orig' ? base : artify(base, v); rt.srcSaved = false; touch(L, true); paint(); busy(false); refill(html()); }, 30); },
    ok: () => closeSheet(),
  }, { light: true, onClose: () => { if (cur !== 'orig') commit(); } });
};

$('#colBtn').onclick = collageStart;

/* ---------- 9. 定規(まっすぐな線・形) ---------- */
const RSHAPES = [['line', '直線'], ['arrow', '矢印'], ['rect', '四角'], ['ellipse', '丸'], ['tri', '三角']];
S.rshape = 'line'; S.mirror = false;
// えらんだペンで、決まった点の列をなぞる(指で描いたのと同じ仕上がり)
const simStroke = (L, paths) => {
  const rt = RT.get(L.id), keep = S.sub; S.sub = 'brush';
  for (const pts of paths) {
    if (pts.length < 2) continue;
    ST = { L, rt, before: rt.src, canvas: copyCanvas(rt.src), onMask: false, batch: true, tmp: mk(L.iw, L.ih), core: S.pen === 'neon' || S.pen === 'outline' ? mk(L.iw, L.ih) : null };
    ST.r = Math.max(0.5, S.psize[S.pen] / 2 / (S.view.s * L.s)); ST.orig = ST.before; ST.lw = null; ST.wf = null; ST.lastW = 1;
    if (S.mirror) ST.mx = toLocal(L, P.w / 2, P.h / 2).x;
    const step = Math.max(1, ST.r * 0.6), dense = [pts[0]];
    for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step)); for (let j = 1; j <= n; j++) dense.push({ x: a.x + (b.x - a.x) * j / n, y: a.y + (b.y - a.y) * j / n }); }
    ST.last = dense[0]; drawDot(dense[0].x, dense[0].y);
    for (let i = 1; i < dense.length; i++) { drawSeg(dense[i], 1); ST.last = dense[i]; }
    drawSeg(dense[dense.length - 1], 1, true);
    if (!DIRECT[penKind()]) composeDraw();
    rt.src = ST.canvas;
  }
  ST = null; S.sub = keep; usedPen(S.pen);
};
const rulerPaths = (a, b) => {
  const k = S.rshape;
  if (k === 'line' || k === 'arrow') {
    let dx = b.x - a.x, dy = b.y - a.y; const len = Math.hypot(dx, dy), ang = Math.atan2(dy, dx), sn = Math.round(ang / (Math.PI / 12)) * (Math.PI / 12);
    if (Math.abs(ang - sn) < 0.06) { dx = Math.cos(sn) * len; dy = Math.sin(sn) * len; }   // 15°ごとにぴったり
    const e = { x: a.x + dx, y: a.y + dy }, out = [[a, e]];
    if (k === 'arrow') { const h = Math.min(len * 0.35, Math.max(12, len * 0.18) * 1.4), an = Math.atan2(dy, dx); [0.5, -0.5].forEach(s => out.push([e, { x: e.x - Math.cos(an + s) * h, y: e.y - Math.sin(an + s) * h }])); }
    return out;
  }
  const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
  if (k === 'rect') return [[{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }, { x: x0, y: y0 }, { x: x1, y: y0 }]];
  if (k === 'tri') return [[{ x: (x0 + x1) / 2, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }, { x: (x0 + x1) / 2, y: y0 }, { x: x1, y: y1 }]];
  const cx0 = (x0 + x1) / 2, cy0 = (y0 + y1) / 2, rx = (x1 - x0) / 2, ry = (y1 - y0) / 2, n = 72, pts = [];
  for (let i = 0; i <= n + 2; i++) { const t = i / n * Math.PI * 2; pts.push({ x: cx0 + Math.cos(t) * rx, y: cy0 + Math.sin(t) * ry }); }
  return [pts];
};
const rulerLocal = (L, p) => { const q = toProj(p.x, p.y); return toLocal(L, q.x, q.y); };
const rulerMove = (g, p) => {
  if (Math.hypot(p.x - g.p0.x, p.y - g.p0.y) < 4) return;
  g.p1 = p; const rt = RT.get(g.L.id); rt.src = g.base;
  simStroke(g.L, rulerPaths(rulerLocal(g.L, g.p0), rulerLocal(g.L, p)));
  touch(g.L, true); draw();
};
const rulerEnd = g => { if (!g.p1) return; const rt = RT.get(g.L.id); rt.srcSaved = false; touch(g.L, true); paint(); commit(); };

/* ---------- 11. じぶんのペン ---------- */
const CSHAPES = [['round', 'まる'], ['soft', 'ふんわり'], ['square', 'しかく'], ['star', 'ほし'], ['leaf', 'はっぱ'], ['dots', 'つぶつぶ'], ['line', '平筆']];
const CGRAINS = [['none', 'なし'], ['pencil', 'えんぴつ'], ['crayon', 'クレヨン'], ['chalk', 'パステル']];
const CANGLES = [['follow', '進む向き'], ['fixed', 'まっすぐ'], ['random', 'ばらばら']];
const CDEF = { name: 'じぶんのペン', shape: 'round', spacing: 15, scatter: 0, taper: 40, alpha: 100, jitter: 0, sizeJ: 0, grain: 'none', angle: 'follow', pressure: true, size: 16 };
try { S.customs = JSON.parse(localStorage.getItem('shashin-pens') || '[]'); } catch { S.customs = []; }
const saveCustoms = () => { try { localStorage.setItem('shashin-pens', JSON.stringify(S.customs)); } catch {} };
const customOf = k => S.customs.find(c => 'c:' + c.id === k);
const regCustom = c => {   // ペンの決まりごとの表に、じぶんのペンを登録
  const k = 'c:' + c.id;
  PRESSURE[k] = c.pressure ? 1 : 0;
  if (c.taper > 0) { SPEED[k] = [1.15, 34 - c.taper * 0.18, Math.max(0.12, 1 - c.taper / 100 * 0.85)]; END_W[k] = Math.max(0.08, 1 - c.taper / 100 * 0.9); } else { delete SPEED[k]; delete END_W[k]; }
  if (c.grain !== 'none') TEX[k] = c.grain; else delete TEX[k];
  if (S.psize[k] == null) S.psize[k] = c.size;
  Object.keys(penPrev).forEach(p => { if (p.startsWith(k)) delete penPrev[p]; });
  delete stampCache[k];
};
const stampCache = {};
S.customs.forEach(regCustom);
const stampOf = (c, col) => {   // 1つぶの形(色つき)
  const key = 'c:' + c.id, cc = stampCache[key] || (stampCache[key] = {});
  if (cc[col]) return cc[col];
  const s = 64, t = mk(s, s), x = t.getContext('2d'); x.fillStyle = col; x.translate(s / 2, s / 2);
  if (c.shape === 'soft') { const g = x.createRadialGradient(0, 0, 0, 0, 0, s / 2); g.addColorStop(0, rgba(col, 1)); g.addColorStop(1, rgba(col, 0)); x.fillStyle = g; x.fillRect(-s / 2, -s / 2, s, s); }
  else if (c.shape === 'square') x.fillRect(-s * 0.4, -s * 0.4, s * 0.8, s * 0.8);
  else if (c.shape === 'star') { x.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? s * 0.2 : s * 0.48; x.lineTo(Math.cos(a) * r, Math.sin(a) * r); } x.fill(); }
  else if (c.shape === 'leaf') { x.beginPath(); x.ellipse(0, 0, s * 0.48, s * 0.18, 0, 0, 7); x.fill(); }
  else if (c.shape === 'line') x.fillRect(-s * 0.06, -s * 0.48, s * 0.12, s * 0.96);
  else if (c.shape === 'dots') { let sd = 3; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 14; i++) { const a = rnd() * 6.283, r = rnd() * s * 0.4; x.beginPath(); x.arc(Math.cos(a) * r, Math.sin(a) * r, s * (0.03 + rnd() * 0.05), 0, 7); x.fill(); } }
  else { x.beginPath(); x.arc(0, 0, s * 0.48, 0, 7); x.fill(); }
  return (cc[col] = t);
};
const customSeg = (x, from, a, mid, r, dot) => {
  const c = customOf(penKind()); if (!c) return;
  const w0 = ST.lw ?? r, step = Math.max(0.4, r * 2 * c.spacing / 100), A = c.alpha / 100;
  const cols = c.jitter ? [shade2(S.color, -c.jitter / 250), S.color, shade2(S.color, c.jitter / 250)].map(v => v.startsWith('rgb') ? '#' + v.match(/\d+/g).map(n => (+n).toString(16).padStart(2, '0')).join('') : v) : [S.color];
  const put = (px, py, rr, ang) => {
    const st = stampOf(c, cols[(Math.random() * cols.length) | 0]), sz = rr * 2 * (1 + (Math.random() - 0.5) * c.sizeJ / 50);
    const sc = c.scatter / 100 * rr * 2, ox = (Math.random() - 0.5) * sc, oy = (Math.random() - 0.5) * sc;
    x.save(); x.globalAlpha = A; x.translate(px + ox, py + oy); x.rotate(c.angle === 'fixed' ? 0 : c.angle === 'random' ? Math.random() * 6.283 : ang); x.drawImage(st, -sz / 2, -sz / 2, sz, sz); x.restore();
  };
  if (dot) { put(from[0], from[1], r, 0); return; }
  walkQ(from, a, mid, step, (px, py, s, tx, ty) => put(px, py, Math.max(0.3, w0 + (r - w0) * s), Math.atan2(ty, tx)));
  ST.lw = r;
};
const penEditor = c0 => {
  closeSheet();
  const editing = !!c0, c = { ...CDEF, ...(c0 || { id: uid(), name: 'じぶんのペン' + (S.customs.length + 1) }) }, k = 'c:' + c.id;
  const tmpReg = () => { const i = S.customs.findIndex(x => x.id === c.id); if (i < 0) S.customs.push(c); else S.customs[i] = c; regCustom(c); };
  tmpReg();
  const html = () => `<div class="sh">${editing ? 'ペンを調整' : 'ペンを作る'}</div>
    <div class="penprev"><img src="${penPreview(k)}" alt=""></div>
    <input class="tin" data-i="name" value="${esc(c.name)}" maxlength="12">
    <div class="lab">形</div><div class="hs">${chips('shape', CSHAPES, c.shape)}</div>
    ${slider('spacing', '間かく', c.spacing, 2, 150)}${slider('scatter', 'ちらばり', c.scatter, 0, 200)}${slider('sizeJ', '大きさのゆれ', c.sizeJ, 0, 100)}
    ${slider('taper', '入りぬき', c.taper, 0, 100)}${slider('alpha', 'こさ', c.alpha, 5, 100)}${slider('jitter', '色のゆれ', c.jitter, 0, 100)}
    <div class="lab">向き</div><div class="hs">${chips('angle', CANGLES, c.angle)}</div>
    <div class="lab">紙のざらざら</div><div class="hs">${chips('grain', CGRAINS, c.grain)}</div>
    <div class="hs" style="margin-top:8px">${chips('pr', [['1', '筆圧で太さが変わる'], ['0', '筆圧なし']], c.pressure ? '1' : '0')}</div>
    <button class="btn" data-a="save">${editing ? 'できた' : 'このペンを保存'}</button>${editing ? '<button class="btn sub" data-a="del">このペンを消す</button>' : ''}`;
  let t; const up = (key, v, re = true) => { c[key] = v; regCustom(c); clearTimeout(t); t = setTimeout(() => { const im = sheetIn.querySelector('.penprev img'); if (im) im.src = penPreview(k); if (re) refill(html()); }, 80); };
  const h = { name: v => { c.name = v.slice(0, 12) || 'じぶんのペン'; }, shape: v => up('shape', v), angle: v => up('angle', v), grain: v => up('grain', v), pr: v => up('pressure', v === '1'),
    save: () => { tmpReg(); saveCustoms(); closeSheet(); choosePen(k); toast(`「${c.name}」を保存しました`); },
    del: async () => { if (!await confirmAsk(`「${c.name}」を消しますか?`, '消す')) return; S.customs = S.customs.filter(x => x.id !== c.id); saveCustoms(); if (S.pen === k) S.pen = 'pen'; S.recent = S.recent.filter(x => x !== k); showOpts(); toast('消しました'); } };
  ['spacing', 'scatter', 'sizeJ', 'taper', 'alpha', 'jitter'].forEach(key => { h[key] = v => up(key, +v, false); });
  openSheet(html(), h, { light: true });
  // 作りかけ: 保存ボタンを押すまでは一覧に残さない
  if (!editing) { const orig = h.save; h.save = () => { c.saved = true; orig(); }; sheetClose = () => { if (!c.saved) { S.customs = S.customs.filter(x => x.id !== c.id); } }; }
};

/* ---------- 12. 証明写真 ---------- */
const IDS = [['rireki', '履歴書 30×40', 30, 40, 0.66, 0.11], ['pass', 'パスポート 35×45', 35, 45, 0.76, 0.09], ['mynum', 'マイナンバー 35×45', 35, 45, 0.72, 0.1], ['menkyo', '運転免許 24×30', 24, 30, 0.68, 0.11], ['visa', 'アメリカビザ 51×51', 51, 51, 0.6, 0.12]];
const IDBG = [['orig', 'そのまま'], ['#ffffff', '白'], ['#dfe9f5', '水色'], ['#c9ccd2', 'グレー']];
const mm2px = mm => Math.round(mm / 25.4 * 300);   // 300dpi
const idStart = async () => {
  const fs = await pickFiles(false); if (!fs.length) return;
  busy(true, '顔を探しています…<br>(はじめては少し時間がかかります)');
  let src, face, fg = null;
  try {
    const r = await importBlob(fs[0]); if (!r) { busy(false); return toast('写真を読みこめませんでした'); }
    src = r.c;
    const fl = await getFace(), k = Math.min(1, 1024 / Math.max(src.width, src.height)), sm = scaled(src, src.width * k, src.height * k), res = fl.detect(sm);
    if (!res.faceLandmarks || !res.faceLandmarks.length) { busy(false); return toast('顔が見つかりませんでした。正面を向いた写真でためしてください'); }
    const lm = res.faceLandmarks.sort((a, b) => Math.abs(b[234].x - b[454].x) - Math.abs(a[234].x - a[454].x))[0], W = src.width, H = src.height;
    const top = lm[10].y * H, chin = lm[152].y * H;
    face = { cx: (lm[234].x + lm[454].x) / 2 * W, chin, crown: chin - (chin - top) * 1.42, roll: Math.atan2((lm[263].y - lm[33].y) * H, (lm[263].x - lm[33].x) * W) };
  } catch (e) { console.error(e); busy(false); return toast('うまく動きませんでした。もう一度ためしてください'); }
  busy(false);
  const o = { kind: 'pass', bg: 'orig', zoom: 0, dy: 0, dx: 0, bright: 0 };
  const one = () => {   // 1枚分の証明写真
    const [, , wmm, hmm, ratio, topm] = IDS.find(x => x[0] === o.kind), w = mm2px(wmm), h = mm2px(hmm), c = mk(w, h), x = c.getContext('2d');
    const headH = face.chin - face.crown, s = h * ratio * (1 + o.zoom / 100) / headH;
    x.fillStyle = o.bg === 'orig' ? '#fff' : o.bg; x.fillRect(0, 0, w, h);
    x.save(); x.translate(w / 2 + o.dx / 100 * w, h * topm + headH * s / 2 + o.dy / 100 * h); x.rotate(-face.roll); x.scale(s, s); x.translate(-face.cx, -(face.crown + headH / 2));
    if (o.bright) x.filter = `brightness(${1 + o.bright / 100})`;
    x.drawImage(o.bg === 'orig' || !fg ? src : fg, 0, 0); x.restore();
    return c;
  };
  const sheetL = () => {   // L判(89×127)にならべる
    const one1 = one(), W = mm2px(89), H = mm2px(127), g = mm2px(3), c = mk(W, H), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
    const cols = Math.max(1, Math.floor((W - g) / (one1.width + g))), rows = Math.max(1, Math.floor((H - g) / (one1.height + g))), ox = (W - cols * one1.width - (cols - 1) * g) / 2, oy = (H - rows * one1.height - (rows - 1) * g) / 2;
    for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) { const px = ox + q * (one1.width + g), py = oy + r * (one1.height + g); x.drawImage(one1, px, py); x.strokeStyle = '#ccc'; x.lineWidth = 1; x.strokeRect(px - 0.5, py - 0.5, one1.width + 1, one1.height + 1); }
    x.fillStyle = '#999'; x.font = `${mm2px(2.2)}px sans-serif`; x.textAlign = 'center'; x.fillText(`${IDS.find(v => v[0] === o.kind)[1]} × ${rows * cols}枚(L判で印刷)`, W / 2, H - mm2px(1.5));
    return { c, n: rows * cols };
  };
  const html = () => `<div class="sh">証明写真</div>
    <div class="idprev"><img src="${one().toDataURL('image/jpeg', 0.9)}" alt=""></div>
    <div class="lab">サイズ</div><div class="hs">${chips('kind', IDS.map(v => [v[0], v[1]]), o.kind)}</div>
    <div class="lab">背景</div><div class="hs">${chips('bg', IDBG, o.bg)}</div>
    ${slider('zoom', '大きさ', o.zoom, -30, 30)}${slider('dy', '上下', o.dy, -20, 20)}${slider('dx', '左右', o.dx, -20, 20)}${slider('bright', '明るさ', o.bright, -30, 40)}
    <button class="btn" data-a="sheet">L判にならべて保存(コンビニ印刷用)</button><button class="btn sub" data-a="one">1枚だけ保存</button>
    <p class="note">顔の大きさは自動で合わせています。提出先の決まり(帽子・正面・無背景など)も確かめてください。</p>`;
  let t; const re = () => { clearTimeout(t); t = setTimeout(() => { const im = sheetIn.querySelector('.idprev img'); if (im) im.src = one().toDataURL('image/jpeg', 0.9); }, 60); };
  const h = {
    kind: v => { o.kind = v; refill(html()); },
    bg: async v => {
      if (v !== 'orig' && !fg) {
        busy(true, '背景を見つけています…');
        try { const L = { id: 'idtmp', iw: src.width, ih: src.height }; RT.set(L.id, { src }); const m = await personMask(L); RT.delete(L.id); if (m) { fg = copyCanvas(src); const fx = fg.getContext('2d'); fx.globalCompositeOperation = 'destination-in'; fx.drawImage(m, 0, 0); } } catch (e) { console.error(e); }
        busy(false); if (!fg) return toast('人をうまく切り抜けませんでした');
      }
      o.bg = v; refill(html());
    },
    sheet: async () => { busy(true, 'つくっています…'); const { c, n } = sheetL(); const f = new File([await toBlob(c, 'image/jpeg', 0.95)], `id-photo-L-${n}.jpg`, { type: 'image/jpeg' }); busy(false); await shareOrDownload([f], '「画像を保存」で写真に入ります。コンビニのL判プリントで、そのままの大きさで印刷できます'); },
    one: async () => { const f = new File([await toBlob(one(), 'image/jpeg', 0.95)], 'id-photo.jpg', { type: 'image/jpeg' }); await shareOrDownload([f], '「画像を保存」で写真に入ります'); },
  };
  ['zoom', 'dy', 'dx', 'bright'].forEach(k => { h[k] = v => { o[k] = +v; re(); }; });
  openSheet(html(), h, { light: true });
};
$('#idBtn').onclick = idStart;

/* ---------- 13. 動くスタンプ(APNG) ---------- */
const ANIMS = [['bounce', 'ぴょんぴょん'], ['swing', 'ゆらゆら'], ['pulse', 'どきどき'], ['shake', 'ぶるぶる'], ['spin', 'くるっ'], ['pop', 'ぽんっ'], ['kira', 'キラキラ']];
const AW = 320, AH = 270, AF = 12;
const animFrames = (base, kind) => {
  const s = Math.min(AW / base.width, AH / base.height) * 0.8, bw = base.width * s, bh = base.height * s, out = [];
  for (let f = 0; f < AF; f++) {
    const t = f / AF, c = mk(AW, AH), x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
    let tx = 0, ty = 0, rot = 0, sx = 1, sy = 1, alpha = 1, pivotY = 0;
    if (kind === 'bounce') { const u = Math.abs(Math.sin(Math.PI * t * 2)); ty = -u * AH * 0.1; if (u < 0.15) { sy = 0.92; sx = 1.06; } pivotY = bh / 2; }
    if (kind === 'swing') { rot = Math.sin(t * Math.PI * 2) * 0.16; pivotY = bh / 2; }
    if (kind === 'pulse') { const u = Math.max(0, Math.sin(t * Math.PI * 4)); sx = sy = 1 + u * 0.09; }
    if (kind === 'shake') { tx = Math.sin(t * Math.PI * 8) * 7; rot = Math.sin(t * Math.PI * 8 + 1) * 0.03; }
    if (kind === 'spin') { rot = t * Math.PI * 2; sx = sy = 0.9; }
    if (kind === 'pop') { const u = Math.min(1, t * 3), e = u - 1; sx = sy = Math.max(0.01, 1 + 2.70158 * e * e * e + 1.70158 * e * e); alpha = Math.min(1, t * 4); }
    x.save(); x.globalAlpha = alpha; x.translate(AW / 2 + tx, AH / 2 + ty + pivotY); x.rotate(rot); x.scale(sx, sy); x.drawImage(base, -bw / 2, -bh / 2 - pivotY, bw, bh); x.restore();
    if (kind === 'kira') {
      x.drawImage(base, (AW - bw) / 2, (AH - bh) / 2, bw, bh);
      [[0.15, 0.2, 0], [0.85, 0.25, 0.33], [0.8, 0.8, 0.66], [0.2, 0.75, 0.5], [0.5, 0.08, 0.16]].forEach(([px, py, ph]) => { const a = Math.max(0, Math.sin((t + ph) * Math.PI * 2)); if (a < 0.05) return; x.save(); x.globalAlpha = a; x.translate(px * AW, py * AH); x.scale(a, a); x.fillStyle = '#ffd94a'; x.shadowColor = '#fff6a0'; x.shadowBlur = 8; x.beginPath(); for (let i = 0; i < 8; i++) { const an = i * Math.PI / 4, rr = i % 2 ? 3 : 16; x.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); } x.fill(); x.restore(); });
    }
    out.push(c);
  }
  return out;
};
// APNG をつくる: PNG の画像データを、コマ情報(fcTL)をつけてならべる
const pngChunks = u8 => { const v = new DataView(u8.buffer, u8.byteOffset), out = []; let p = 8; while (p < u8.length) { const len = v.getUint32(p), type = String.fromCharCode(...u8.subarray(p + 4, p + 8)); out.push({ type, data: u8.subarray(p + 8, p + 8 + len) }); p += 12 + len; } return out; };
const chunk = (type, data) => { const b = new Uint8Array(12 + data.length), v = new DataView(b.buffer); v.setUint32(0, data.length); for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i); b.set(data, 8); v.setUint32(8 + data.length, crc32(b.subarray(4, 8 + data.length))); return b; };
const makeAPNG = async (frames, fps, plays) => {
  // 2コマ目からは、前のコマと変わったところだけを入れる(ファイルが小さくなる)
  const W = frames[0].width, H = frames[0].height, datas = frames.map(f => f.getContext('2d').getImageData(0, 0, W, H).data), rects = [];
  frames.forEach((f, i) => {
    if (!i) return rects.push([0, 0, W, H, f]);
    const a = datas[i - 1], b = datas[i]; let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = (y * W + x) * 4; if (a[k] !== b[k] || a[k + 1] !== b[k + 1] || a[k + 2] !== b[k + 2] || a[k + 3] !== b[k + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    if (x1 < 0) { x0 = y0 = 0; x1 = y1 = 0; }
    const c = mk(x1 - x0 + 1, y1 - y0 + 1); c.getContext('2d').drawImage(f, x0, y0, c.width, c.height, 0, 0, c.width, c.height); rects.push([x0, y0, c.width, c.height, c]);
  });
  const pngs = []; for (const r of rects) pngs.push(new Uint8Array(await (await toBlob(r[4])).arrayBuffer()));
  const parts = [pngs[0].subarray(0, 8)], first = pngChunks(pngs[0]); let seq = 0;
  parts.push(chunk('IHDR', first.find(c => c.type === 'IHDR').data));
  const ac = new Uint8Array(8), av = new DataView(ac.buffer); av.setUint32(0, frames.length); av.setUint32(4, plays); parts.push(chunk('acTL', ac));
  pngs.forEach((png, i) => {
    const [rx, ry, rw, rh] = rects[i], fc = new Uint8Array(26), fv = new DataView(fc.buffer); fv.setUint32(0, seq++); fv.setUint32(4, rw); fv.setUint32(8, rh); fv.setUint32(12, rx); fv.setUint32(16, ry); fv.setUint16(20, 1); fv.setUint16(22, fps); fc[24] = 0; fc[25] = 0;
    parts.push(chunk('fcTL', fc));
    pngChunks(png).filter(c => c.type === 'IDAT').forEach(c => { if (i === 0) parts.push(chunk('IDAT', c.data)); else { const d = new Uint8Array(4 + c.data.length); new DataView(d.buffer).setUint32(0, seq++); d.set(c.data, 4); parts.push(chunk('fdAT', d)); } });
  });
  parts.push(chunk('IEND', new Uint8Array(0)));
  return new Blob(parts, { type: 'image/png' });
};
let animTimer = 0;
const animSheet = base => {
  let kind = 'bounce', frames = animFrames(base, kind), urls = frames.map(f => f.toDataURL()), fi = 0;
  const html = () => `<div class="sh">動くスタンプ</div><div class="stkprev"><img id="animImg" src="${urls[0]}" alt=""></div>
    <div class="lab">うごき</div><div class="hs">${chips('k', ANIMS, kind)}</div>
    <button class="btn" data-a="save">動くスタンプを保存(APNG)</button>
    <p class="note">LINEの「アニメーションスタンプ」用(320×270・${AF}コマ・1秒を3回くり返し)。LINE Creators Market で、1つずつアップロードできます。</p>`;
  clearInterval(animTimer); animTimer = setInterval(() => { const im = document.getElementById('animImg'); if (!im) return clearInterval(animTimer); fi = (fi + 1) % urls.length; im.src = urls[fi]; }, 1000 / AF);
  openSheet(html(), {
    k: v => { kind = v; frames = animFrames(base, v); urls = frames.map(f => f.toDataURL()); fi = 0; refill(html()); },
    save: async () => {
      busy(true, '動くスタンプをつくっています…');
      // LINEは300KBまで: 大きいときは色の数をへらして小さくする
      let blob = null;
      for (const step of [1, 8, 14, 20, 28]) {
        const fr = step === 1 ? frames : frames.map(f => { const c = copyCanvas(f), x = c.getContext('2d'), D = x.getImageData(0, 0, AW, AH), d = D.data; for (let i = 0; i < d.length; i += 4) { for (let k = 0; k < 3; k++) d[i + k] = Math.min(255, Math.round(d[i + k] / step) * step); d[i + 3] = d[i + 3] < 24 ? 0 : d[i + 3] > 232 ? 255 : Math.round(d[i + 3] / 32) * 32; } x.putImageData(D, 0, 0); return c; });
        blob = await makeAPNG(fr, AF, 3); if (blob.size <= 300 * 1024) break;
      }
      busy(false);
      const big = blob.size > 300 * 1024;
      await shareOrDownload([new File([blob], `anim-${kind}.png`, { type: 'image/png' })], '「ファイルに保存」でiPhoneに入ります');
      if (big) toast(`大きさが ${Math.round(blob.size / 1024)}KB です。LINEは300KBまでなので、写真を小さめに切り抜くか、シンプルな絵にしてください`);
    },
  }, { light: true, onClose: () => clearInterval(animTimer) });
};

/* ---------- ドット絵にする(えらんだレイヤーを、透明はそのままで) ---------- */
const kmeans = (px, k) => {   // 色をk色にまとめる
  if (px.length <= k) return px.map(p => p.slice());
  let cs = []; for (let i = 0; i < k; i++) cs.push(px[Math.floor((i + 0.5) / k * px.length)].slice());
  px.sort((a, b) => (a[0] * 0.3 + a[1] * 0.59 + a[2] * 0.11) - (b[0] * 0.3 + b[1] * 0.59 + b[2] * 0.11));
  cs = cs.map((_, i) => px[Math.floor((i + 0.5) / k * px.length)].slice());
  for (let it = 0; it < 8; it++) {
    const sum = cs.map(() => [0, 0, 0, 0]);
    for (const p of px) { let b = 0, bd = Infinity; for (let j = 0; j < cs.length; j++) { const c = cs[j], d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2; if (d < bd) { bd = d; b = j; } } const s = sum[b]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++; }
    cs = cs.map((c, j) => sum[j][3] ? [sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]] : c);
  }
  return cs;
};
const PX_COLS = [['0', 'そのまま'], ['32', '32色'], ['16', '16色'], ['8', '8色'], ['4', '4色']];
const pixelate = (base, n, ncol, outline) => {
  const W = base.width, H = base.height, sw = Math.max(4, Math.round(W >= H ? n : n * W / H)), sh = Math.max(4, Math.round(H >= W ? n : n * H / W));
  const sm = scaled(base, sw, sh), x = sm.getContext('2d'), D = x.getImageData(0, 0, sw, sh), d = D.data;
  for (let i = 0; i < sw * sh; i++) d[i * 4 + 3] = d[i * 4 + 3] > 110 ? 255 : 0;   // すけているところは、すけるか・ぬるかのどちらかに
  if (+ncol) {
    const px = []; for (let i = 0; i < sw * sh; i++) if (d[i * 4 + 3]) px.push([d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]);
    const pal = kmeans(px, +ncol);
    for (let i = 0; i < sw * sh; i++) if (d[i * 4 + 3]) { let b = pal[0], bd = Infinity; for (const c of pal) { const e = (d[i * 4] - c[0]) ** 2 + (d[i * 4 + 1] - c[1]) ** 2 + (d[i * 4 + 2] - c[2]) ** 2; if (e < bd) { bd = e; b = c; } } d[i * 4] = b[0]; d[i * 4 + 1] = b[1]; d[i * 4 + 2] = b[2]; }
  }
  let ow = sw, oh = sh, out = D;
  if (outline) {   // まわりに1マスの黒いふち
    ow = sw + 2; oh = sh + 2; out = new ImageData(ow, oh);
    const op = i => { const xx = i % sw, yy = (i / sw) | 0; return xx >= 0 && yy >= 0 && xx < sw && yy < sh && d[i * 4 + 3]; };
    for (let y = 0; y < oh; y++) for (let xx = 0; xx < ow; xx++) {
      const sx = xx - 1, sy = y - 1, o = (y * ow + xx) * 4;
      if (sx >= 0 && sy >= 0 && sx < sw && sy < sh && d[(sy * sw + sx) * 4 + 3]) { const i = (sy * sw + sx) * 4; out.data[o] = d[i]; out.data[o + 1] = d[i + 1]; out.data[o + 2] = d[i + 2]; out.data[o + 3] = 255; continue; }
      let near = false; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const tx = sx + dx, ty = sy + dy; if (tx >= 0 && ty >= 0 && tx < sw && ty < sh && op(ty * sw + tx)) near = true; }
      if (near) { out.data[o] = 34; out.data[o + 1] = 32; out.data[o + 2] = 40; out.data[o + 3] = 255; }
    }
  }
  const t = mk(ow, oh); t.getContext('2d').putImageData(out, 0, 0);
  const cell = Math.max(1, Math.ceil(Math.max(W, H) / Math.max(sw, sh))), c = mk(ow * cell, oh * cell), cx2 = c.getContext('2d'); cx2.imageSmoothingEnabled = false; cx2.drawImage(t, 0, 0, c.width, c.height);
  return { c, cell, ow, oh, sw, sh };
};
MORE_SUB.pixel = L => pixelSheet(L);
const pixelSheet = L => {
  const rt = RT.get(L.id), orig = { src: rt.src, mask: rt.mask, iw: L.iw, ih: L.ih, s: L.s, adj: L.adj, png: L.png }, base = copyCanvas(finOf(L));
  const o = { n: 48, col: '16', line: false }; let done = false;
  const apply = () => {
    const r = pixelate(base, o.n, o.col, o.line), k = orig.iw / (r.sw * r.c.width / r.ow);   // 見た目の大きさはそのまま
    rt.src = r.c; rt.mask = null; L.iw = r.c.width; L.ih = r.c.height; L.s = orig.s * k; L.adj = { ...ADJ0 }; L.png = true;
    rt.srcSaved = false; rt.maskSaved = false; touch(L, true); paint(); done = true;
  };
  const back = () => { rt.src = orig.src; rt.mask = orig.mask; L.iw = orig.iw; L.ih = orig.ih; L.s = orig.s; L.adj = orig.adj; L.png = orig.png; rt.srcSaved = false; rt.maskSaved = false; touch(L, true); paint(); done = false; };
  const html = () => `<div class="sh">ドット絵にする</div>
    ${slider('n', 'ドットの数', o.n, 12, 128)}<p class="note" style="margin-top:-4px">小さいほど、ドットが大きく、ゲームっぽくなります。</p>
    <div class="lab">色の数</div><div class="hs">${chips('col', PX_COLS, o.col)}</div>
    <div class="lab">ふち</div><div class="hs">${chips('line', [['0', 'なし'], ['1', '黒いふち']], o.line ? '1' : '0')}</div>
    <button class="btn" data-a="ok">できた</button><button class="btn sub" data-a="cancel">やめる(元にもどす)</button>`;
  let t;
  openSheet(html(), {
    n: v => { o.n = +v; clearTimeout(t); t = setTimeout(apply, 60); }, nEnd: v => { o.n = +v; apply(); },
    col: v => { o.col = v; apply(); refill(html()); }, line: v => { o.line = v === '1'; apply(); refill(html()); },
    ok: () => { closeSheet(); }, cancel: () => { back(); closeSheet(); },
  }, { light: true, onClose: () => { if (done) { commit(); toast('ドット絵にしました。「↶」で元にもどせます'); } } });
  apply();
};

/* ---------- 8. ゲーム画面(写真の上に、ゲーム風の窓や文字をのせる) ---------- */
let gameK = 'rpgbattle';
const gameO = { name: '', txt: '', txt2: '' };
const flatPhoto = (skip, max = 1600) => {   // いまの絵を1まいに(のせるゲーム画面はのぞく)
  const k = Math.min(1, max / Math.max(P.w, P.h)), c = mk(P.w * k, P.h * k), x = c.getContext('2d'); x.scale(k, k);
  if (P.bg !== 'transparent') { x.fillStyle = P.bg; x.fillRect(0, 0, P.w, P.h); }
  P.layers.forEach(L => { if (L !== skip && !L.game) drawLayer(x, L); }); return c;
};
const gameCanvas = (k, o, photo, max = 1600) => { const s = Math.min(1, max / Math.max(P.w, P.h)), c = mk(P.w * s, P.h * s); GS.draw(c.getContext('2d'), c.width, c.height, k, 0, { ...o, tiles: tileImgs(o), photo, still: true }); return c; };
const gameSheet = async (fresh = true) => {
  const L0 = selL() && selL().game ? selL() : null;
  if (L0 && fresh) { gameK = L0.game.k; Object.assign(gameO, { name: L0.game.name || '', txt: L0.game.txt || '', txt2: L0.game.txt2 || '' }); }
  busy(true, '準備しています…'); await GS.load(); busy(false);
  const thumb = flatPhoto(L0, 300);
  const fl = GS.FIELDS[gameK] || '', ph = { rpgtalk: 'ここは はじまりの むら です。\nゆっくり していってね！', rpgtreasure: 'ひかる いし', rpgchoice: 'ぼうけんに でかけますか？', fgspecial: 'ひっさつ パンチ！', title: 'わたしの ぼうけん' }[gameK] || '';
  const fields = (fl.includes('n') ? `<div class="lab">${fl.includes('2') ? '1Pの名前(左)' : 'なまえ'}</div><input type="text" id="gmN" maxlength="12" placeholder="${gameK.startsWith('fg') ? 'YOU' : 'ゆうしゃ'}" value="${esc(gameO.name)}">` : '')
    + (fl.includes('2') ? `<div class="lab">2Pの名前(右)</div><input type="text" id="gmT2" maxlength="12" placeholder="RIVAL" value="${esc(gameO.txt2)}">` : '')
    + (fl.includes('t') ? `<div class="lab">${{ rpgtalk: 'しゃべる文字(2行まで)', rpgtreasure: '手に入れたもの', rpgchoice: 'しつもん', fgspecial: 'わざの名前', title: 'タイトル' }[gameK]}</div><textarea id="gmT" style="min-height:${gameK === 'rpgtalk' ? 70 : 46}px" placeholder="${esc(ph)}">${esc(gameO.txt)}</textarea>` : '');
  const html = `<div class="sh">ゲーム画面</div>
    ${GS.GROUPS.map(([g, gn]) => `<div class="lab">${gn}</div><div class="stkgrid games">${GS.LIST.filter(x => x[2] === g).map(([k, n]) => `<button class="stk ${k === gameK ? 'on' : ''}" data-a="k" data-v="${k}"><canvas data-gk="${k}"></canvas><span>${esc(n)}</span></button>`).join('')}</div>`).join('')}
    ${fields}
    <button class="btn" data-a="ok">${L0 ? 'このゲーム画面を変える' : 'のせる'}</button>${L0 ? '<button class="btn sub" data-a="add">もう1つ のせる</button>' : ''}
    <p class="note">写真の上に1まいの絵としてのせます。${GS.PHOTO[gameK] ? 'この画面は、いまの写真を使って作ります。' : ''}のせたあと、画面の文字をタップすると、そのまま書きかえられます。${gameK === 'fgselect' ? '小さい枠をタップするとカーソルが動き、もう一度タップすると その枠の絵を変えられます。' : ''}種類を変えるときは、その絵をえらんでから もう一度「ゲーム画面」。</p>`;
  const read = () => { if ($('#gmN')) gameO.name = $('#gmN').value.trim(); if ($('#gmT')) gameO.txt = $('#gmT').value.trim(); if ($('#gmT2')) gameO.txt2 = $('#gmT2').value.trim(); };
  const opts = () => ({ name: gameO.name || undefined, txt: gameO.txt || undefined, txt2: gameO.txt2 || undefined });
  const put = async replace => {
    read(); closeSheet(); busy(true, '作っています…'); await sleep(30);
    const g = { k: gameK, ...opts(), ...(replace && replace.game.k === gameK ? { ov: replace.game.ov, tiles: replace.game.tiles, sel: replace.game.sel } : {}) };
    const c = gameCanvas(gameK, g, GS.PHOTO[gameK] ? flatPhoto(replace) : null); busy(false);
    if (replace) {
      Object.assign(replace, { iw: c.width, ih: c.height, s: P.w / c.width, x: P.w / 2, y: P.h / 2, r: 0, game: g });
      RT.set(replace.id, { src: c, mask: null, out: null, fin: null, dirty: true, adjDirty: true, srcSaved: false, maskSaved: true }); S.sel = replace.id;
    } else {
      const L = { id: uid(), t: 'img', png: true, name: 'ゲーム画面', game: g, x: P.w / 2, y: P.h / 2, s: P.w / c.width, r: 0, fx: 1, fy: 1, op: 1, blend: 'source-over', vis: true, iw: c.width, ih: c.height, img: null, edit: null, mask: null, adj: { ...ADJ0 } };
      RT.set(L.id, { src: c, mask: null, out: null, fin: null, dirty: true, adjDirty: true, srcSaved: false, maskSaved: true });
      P.layers.push(L); S.sel = L.id;
    }
    paint(); commit(); toast('ゲーム画面をのせました。文字をタップすると、そのまま書きかえられます');
  };
  openSheet(html, {
    k: v => { read(); gameK = v; gameSheet(false); },
    ok: () => put(L0), add: () => put(null),
  });
  // 見本を描く
  const pw = 96, phh = Math.min(170, Math.round(pw * P.h / P.w));
  sheetIn.querySelectorAll('canvas[data-gk]').forEach(cv => {
    const k = cv.dataset.gk, s = 2; cv.width = pw * s; cv.height = phh * s; cv.style.width = '100%'; cv.style.aspectRatio = `${pw}/${phh}`;
    const x = cv.getContext('2d'); x.drawImage(thumb, 0, 0, cv.width, cv.height); GS.draw(x, cv.width, cv.height, k, 0, { ...opts(), photo: thumb, still: true });
  });
};
