// Signature images: clean to pure white (no shadow, no paper tint), keep the ink colour, trim,
// and find signature photos inside screenshots. Images are { data: Uint8ClampedArray RGBA, width, height }.
(function (root) {
  const mkImg = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });

  // background brightness: max filter (removes ink) then box blur, on a small copy for speed
  function background(L, w, h) {
    const f = Math.max(1, Math.round(Math.max(w, h) / 320));
    const sw = Math.ceil(w / f), sh = Math.ceil(h / f);
    const s = new Float32Array(sw * sh);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      let m = 0; for (let yy = y * f; yy < Math.min(h, y * f + f); yy++) for (let xx = x * f; xx < Math.min(w, x * f + f); xx++) m = Math.max(m, L[yy * w + xx]);
      s[y * sw + x] = m;
    }
    const r = Math.max(3, Math.round(Math.min(sw, sh) / 14));
    const maxf = (src) => { // separable max
      const a = new Float32Array(sw * sh), b = new Float32Array(sw * sh);
      for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) { let m = 0; for (let k = Math.max(0, x - r); k <= Math.min(sw - 1, x + r); k++) m = Math.max(m, src[y * sw + k]); a[y * sw + x] = m; }
      for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) { let m = 0; for (let k = Math.max(0, y - r); k <= Math.min(sh - 1, y + r); k++) m = Math.max(m, a[k * sw + x]); b[y * sw + x] = m; }
      return b;
    };
    const blur = (src, rr) => {
      const a = new Float32Array(sw * sh), b = new Float32Array(sw * sh);
      for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) { let t = 0, n = 0; for (let k = Math.max(0, x - rr); k <= Math.min(sw - 1, x + rr); k++) { t += src[y * sw + k]; n++; } a[y * sw + x] = t / n; }
      for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) { let t = 0, n = 0; for (let k = Math.max(0, y - rr); k <= Math.min(sh - 1, y + rr); k++) { t += a[k * sw + x]; n++; } b[y * sw + x] = t / n; }
      return b;
    };
    const bgS = blur(maxf(s), r);
    const bg = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const fx = Math.min(sw - 1.001, x / f), fy = Math.min(sh - 1.001, y / f), x0 = fx | 0, y0 = fy | 0, dx = fx - x0, dy = fy - y0;
      const v = bgS[y0 * sw + x0] * (1 - dx) * (1 - dy) + bgS[y0 * sw + x0 + 1] * dx * (1 - dy) + bgS[(y0 + 1) * sw + x0] * (1 - dx) * dy + bgS[(y0 + 1) * sw + x0 + 1] * dx * dy;
      bg[y * w + x] = Math.max(40, v);
    }
    return bg;
  }
  function lum(img) { const { data, width: w, height: h } = img, L = new Float32Array(w * h); for (let i = 0; i < w * h; i++) L[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]; return L; }

  // connected components on a mask (8-neighbour)
  function components(mask, w, h) {
    const lab = new Int32Array(w * h), comps = []; const st = [];
    for (let i = 0; i < w * h; i++) {
      if (!mask[i] || lab[i]) continue;
      const c = { id: comps.length + 1, n: 0, x0: w, y0: h, x1: 0, y1: 0, strong: 0 }; comps.push(c);
      lab[i] = c.id; st.push(i);
      while (st.length) {
        const j = st.pop(), x = j % w, y = (j / w) | 0; c.n++; if (mask[j] === 2) c.strong++;
        if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const k = yy * w + xx; if (mask[k] && !lab[k]) { lab[k] = c.id; st.push(k); }
        }
      }
    }
    return { lab, comps };
  }

  // ink mask: 2 = strong ink, 1 = faint ink
  function inkMask(img, opt) {
    const { width: w, height: h } = img, L = lum(img), bg = background(L, w, h);
    const mask = new Uint8Array(w * h), str = new Float32Array(w * h);
    const hi = (opt && opt.hi) || 0.30, lo = (opt && opt.lo) || 0.13;
    for (let i = 0; i < w * h; i++) {
      const d = img.data, r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
      let s = 1 - L[i] / bg[i];
      const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;            // blue / coloured ink shows as colour even when light
      if (sat > 0.18 && s > 0.06) s = Math.max(s, sat * 0.9);
      str[i] = s; mask[i] = s > hi ? 2 : s > lo ? 1 : 0;
    }
    return { mask, str, bg, L };
  }

  // clean one signature crop: white background, ink in its own colour, specks and edges removed, trimmed
  function clean(img, opt) {
    opt = opt || {};
    const { width: w, height: h } = img;
    const { mask, str, bg } = inkMask(img, opt);
    if (opt.frame) removeFrame(img, mask, w, h);
    if (opt.screenshot) cutBar(img, mask, w, h);
    const { lab, comps } = components(mask, w, h);
    const total = comps.reduce((a, c) => a + c.n, 0) || 1;
    const big = Math.max(...comps.map(c => c.n), 1);
    const keep = new Uint8Array(comps.length + 1);
    for (const c of comps) {
      const cw = c.x1 - c.x0 + 1, ch = c.y1 - c.y0 + 1;
      if (!c.strong) continue;                                                // faint only: paper texture, shadow
      if (c.n < Math.max(6, total * 0.004) && c.n < big * 0.05) continue;     // specks
      const touches = c.x0 === 0 || c.y0 === 0 || c.x1 === w - 1 || c.y1 === h - 1;
      const straight = (cw > w * 0.7 && ch < h * 0.06) || (ch > h * 0.7 && cw < w * 0.06);
      if (touches && (straight || c.n / (cw * ch) > 0.5)) continue;           // photo edges, dark corners
      if (c.n / (cw * ch) > 0.62 && c.n > w * h * 0.01) continue;             // solid bars and blobs, not pen strokes
      if ((cw > w * 0.45 && ch <= Math.max(5, cw * 0.035)) || (ch > h * 0.45 && cw <= Math.max(5, ch * 0.035))) continue;   // ruler-straight frame edges
      keep[c.id] = 1;
    }
    // the signature = the large strokes, plus any stroke close to them (grown step by step, so "S i n c e a" stays together)
    const main = comps.filter(c => keep[c.id] && c.n >= big * 0.12);
    if (typeof process !== "undefined" && process.env && process.env.SIGDBG2) console.log(comps.filter(c => c.n > 20).map(c => [c.id, c.n, c.x0, c.y0, c.x1, c.y1, c.strong, keep[c.id]].join(",")).join(" | "));
    if (main.length) {
      let X0 = Math.min(...main.map(c => c.x0)), Y0 = Math.min(...main.map(c => c.y0)), X1 = Math.max(...main.map(c => c.x1)), Y1 = Math.max(...main.map(c => c.y1));
      const inSet = new Set(main.map(c => c.id));
      for (let round = 0; round < 6; round++) {
        const pad = Math.round(Math.max(Y1 - Y0, (X1 - X0) * 0.25) * 0.35);
        let grew = false;
        for (const c of comps) {
          if (inSet.has(c.id) || c.n < 4 || (!c.strong && c.n < big * 0.04)) continue;
          if (!keep[c.id] && !(c.n < big * 0.6 && c.n / ((c.x1 - c.x0 + 1) * (c.y1 - c.y0 + 1)) < 0.6)) continue;
          if (c.x1 < X0 - pad || c.x0 > X1 + pad || c.y1 < Y0 - pad || c.y0 > Y1 + pad) continue;
          inSet.add(c.id); grew = true;
          X0 = Math.min(X0, c.x0); Y0 = Math.min(Y0, c.y0); X1 = Math.max(X1, c.x1); Y1 = Math.max(Y1, c.y1);
        }
        if (!grew) break;
      }
      for (const c of comps) keep[c.id] = inSet.has(c.id) ? 1 : 0;
    }
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    const out = mkImg(w, h); out.data.fill(255);
    const gain = opt.gain || 1.25;
    for (let i = 0; i < w * h; i++) {
      if (!keep[lab[i]]) continue;
      const x = i % w, y = (i / w) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      const k = 255 / bg[i], s = Math.min(1, Math.max(0, (str[i] - 0.08) / 0.35));   // soft edge
      for (let c = 0; c < 3; c++) {
        const v = Math.min(255, img.data[i * 4 + c] * k);                  // remove paper tint / shadow
        const ink = Math.max(0, 255 - (255 - v) * gain);                    // a little richer
        out.data[i * 4 + c] = Math.round(255 - (255 - ink) * s);
      }
      out.data[i * 4 + 3] = 255;
    }
    if (x1 < 0) return { img: null, empty: true };
    const m = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04) + 2;
    return { img: crop(out, x0 - m, y0 - m, x1 - x0 + 1 + 2 * m, y1 - y0 + 1 + 2 * m), box: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } };
  }
  // WhatsApp-style photo frames: grey bands along the edges and the dark timestamp bar.
  // Rows/columns where most pixels are grey (not white, not ink) belong to the frame.
  function removeFrame(img, mask, w, h) {
    const d = img.data;
    const sat = i => Math.max(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) - Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    const lumi = i => 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    // dark timestamp bar: rows in the lower part where most pixels are mid/dark grey
    for (let y = Math.floor(h * 0.45); y < h; y++) {
      let n = 0; for (let x = 0; x < w; x++) { const i = y * w + x; if (sat(i) < 30 && lumi(i) < 215) n++; }
      if (n / w > 0.5) for (let x = 0; x < w; x++) { const i = y * w + x; if (sat(i) < 40 || lumi(i) > 200) mask[i] = 0; }
    }
    // grey frame edges: columns / rows next to the crop edge that are grey from top to bottom
    const colGrey = x => { let n = 0; for (let y = 0; y < h; y++) { const i = y * w + x; if (sat(i) < 30 && lumi(i) < 240) n++; } return n / h; };
    const rowGrey = y => { let n = 0; for (let x = 0; x < w; x++) { const i = y * w + x; if (sat(i) < 30 && lumi(i) < 240) n++; } return n / w; };
    const clearCol = x => { for (let y = 0; y < h; y++) { const i = y * w + x; if (sat(i) < 30) mask[i] = 0; } };
    const clearRow = y => { for (let x = 0; x < w; x++) { const i = y * w + x; if (sat(i) < 30) mask[i] = 0; } };
    const lim = v => Math.max(3, Math.round(v * 0.12));
    for (let x = 0; x < lim(w) && colGrey(x) > 0.7; x++) clearCol(x);
    for (let x = w - 1; x > w - 1 - lim(w) && colGrey(x) > 0.7; x--) clearCol(x);
    for (let y = 0; y < lim(h) && rowGrey(y) > 0.7; y++) clearRow(y);
  }
  // timestamp bar at the bottom of a chat photo: rows that are mostly mid-grey
  function cutBar(img, mask, w, h) {
    const d = img.data;
    for (let y = Math.floor(h * 0.45); y < h; y++) {
      let n = 0;
      for (let x = 0; x < w; x += 2) { const i = (y * w + x) * 4, mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]); if (mx - mn < 30 && mx < 205 && mx > 60) n++; }
      if (n / (w / 2) > 0.55) { for (let yy = y; yy < h; yy++) for (let x = 0; x < w; x++) mask[yy * w + x] = 0; return y; }
    }
    return -1;
  }
  function crop(img, x, y, cw, ch) {
    const o = mkImg(cw, ch); o.data.fill(255);
    for (let yy = 0; yy < ch; yy++) for (let xx = 0; xx < cw; xx++) {
      const sx = x + xx, sy = y + yy; if (sx < 0 || sy < 0 || sx >= img.width || sy >= img.height) continue;
      const s = (sy * img.width + sx) * 4, d = (yy * cw + xx) * 4;
      o.data[d] = img.data[s]; o.data[d + 1] = img.data[s + 1]; o.data[d + 2] = img.data[s + 2]; o.data[d + 3] = 255;
    }
    return o;
  }

  // Signature photos inside a screenshot. words = OCR word boxes [{x0,y0,x1,y1,conf}] to ignore.
  function findInPage(img, words) {
    const { width: w, height: h } = img;
    const { mask } = inkMask(img, { hi: 0.35, lo: 0.2 });
    // blank out recognised text (a bit larger than the words)
    for (const b of words || []) {
      if (b.conf != null && b.conf < 55) continue;
      const pad = Math.round((b.y1 - b.y0) * 0.35);
      for (let y = Math.max(0, b.y0 - pad); y < Math.min(h, b.y1 + pad); y++) for (let x = Math.max(0, b.x0 - pad); x < Math.min(w, b.x1 + pad); x++) mask[y * w + x] = 0;
    }
    const lineH = words && words.length ? median(words.map(b => b.y1 - b.y0)) : h / 40;
    // pen strokes: long connected lines; letters of text are about one line high, bars are solid
    const raw = components(mask, w, h);
    const stroke = new Uint8Array(raw.comps.length + 1);
    for (const c of raw.comps) {
      const cw = c.x1 - c.x0 + 1, ch = c.y1 - c.y0 + 1, dens = c.n / (cw * ch);
      if (!c.strong || Math.max(cw, ch) < lineH * 2.2 || dens > 0.4) continue;
      if (cw > w * 0.6 && ch < lineH * 1.2) continue;                         // divider lines
      stroke[c.id] = 1;
    }
    const sm = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) if (stroke[raw.lab[i]]) sm[i] = 2;
    // nearby strokes form one signature
    const g = Math.max(2, Math.round(lineH * 1.6)), step = Math.max(1, g >> 2);
    const dil = new Uint8Array(w * h);
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) if (sm[y * w + x]) {
      for (let yy = Math.max(0, y - g); yy <= Math.min(h - 1, y + g); yy += step) for (let xx = Math.max(0, x - g); xx <= Math.min(w - 1, x + g); xx += step) dil[yy * w + xx] = 2;
    }
    const { comps } = components(dil, w, h);
    const cands = [];
    for (const c of comps) {
      // tight box of the strokes inside
      let x0 = w, y0 = h, x1 = 0, y1 = 0, ink = 0;
      for (let y = c.y0; y <= c.y1; y++) for (let x = c.x0; x <= c.x1; x++) if (sm[y * w + x]) { ink++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (!ink) continue;
      const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
      if (cw < w * 0.1 || ch < lineH * 1.2) continue;
      cands.push({ x: x0, y: y0, w: cw, h: ch, score: ink });
    }
    cands.sort((a, b) => a.y - b.y);
    const L = lum(img);
    return cands.map(c => photoAround(img, L, c, lineH) || pad(c, w, h));
  }
  function pad(c, w, h) { const m = Math.round(Math.max(c.w, c.h) * 0.05) + 4; const x = Math.max(0, c.x - m), y = Math.max(0, c.y - m); return { x, y, w: Math.min(w - x, c.w + 2 * m), h: Math.min(h - y, c.h + 2 * m), score: c.score }; }
  // the photo that holds the strokes: grow from the strokes over non-white pixels (chat bubbles are pure white)
  function photoAround(img, L, c, lineH) {
    const { width: w, height: h } = img;
    const seen = new Int32Array(w * h);
    let best = null, id = 0;
    const flood = (start) => {
      id++; const st = [start]; seen[start] = id;
      let x0 = w, y0 = h, x1 = 0, y1 = 0, n = 0;
      while (st.length) {
        const j = st.pop(), x = j % w, y = (j / w) | 0; n++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (const k of [j - 1, j + 1, j - w, j + w]) if (k >= 0 && k < w * h && !seen[k] && L[k] < 249 && L[k] > 150 && Math.abs(L[k] - L[j]) <= 4 && Math.abs((k % w) - x) <= 1) { seen[k] = id; st.push(k); }
      }
      return { x0, y0, x1, y1, n };
    };
    // seeds: paper pixels in the middle of the stroke box
    for (let y = c.y + Math.round(c.h * 0.2); y < c.y + c.h * 0.8; y += 3) for (let x = c.x + Math.round(c.w * 0.2); x < c.x + c.w * 0.8; x += 9) {
      const i = y * w + x; if (seen[i] || L[i] >= 249 || L[i] <= 195) continue;
      const r = flood(i), pw = r.x1 - r.x0 + 1, ph = r.y1 - r.y0 + 1;
      const ok = r.n >= pw * ph * 0.45 && r.x0 <= c.x + c.w * 0.1 && r.x1 >= c.x + c.w * 0.9 && r.y0 <= c.y + c.h * 0.1 && r.y1 >= c.y + c.h * 0.9 && ph < h * 0.8 && pw * ph < w * h * 0.6;
      if (ok && (!best || pw * ph < (best.x1 - best.x0) * (best.y1 - best.y0))) best = r;
    }
    if (typeof process !== 'undefined' && process.env && process.env.SIGDBG) console.log('photo?', best && [best.x0, best.y0, best.x1 - best.x0, best.y1 - best.y0]);
    if (!best) return null;
    const { x0, y0, x1, y1 } = best, pw = x1 - x0 + 1, ph = y1 - y0 + 1;
    // timestamp bar: dark band at the bottom of the photo
    const rowMean = y => { const a = []; for (let x = x0; x <= x1; x += 3) a.push(L[y * w + x]); a.sort((p, q) => p - q); return a[a.length >> 1]; };   // median: ink does not count
    const mid = rowMean(Math.round(y0 + ph * 0.4));
    let bottom = y1;
    for (let y = y1; y > y0 + ph * 0.5; y--) if (rowMean(y) < mid - 18) bottom = y - 1; else if (bottom < y1 && y < bottom - lineH) break;
    const inset = Math.max(3, Math.round(Math.min(pw, ph) * 0.035));   // rounded corners and edge shading
    return { x: x0 + inset, y: y0 + inset, w: pw - 2 * inset, h: bottom - y0 - 2 * inset, score: c.score, photo: true };
  }
  const median = a => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1] || 10; };

  // does an embedded image look like a signature (few dark strokes on light paper) or a screenshot / photo / logo?
  function looksLikeSignature(img) {
    const { width: w, height: h } = img; if (w < 30 || h < 15) return false;
    const { mask } = inkMask(img);
    let ink = 0, dark = 0; const L = lum(img);
    for (let i = 0; i < w * h; i++) { if (mask[i] === 2) ink++; if (L[i] < 90) dark++; }
    const dens = ink / (w * h);
    return dens > 0.004 && dens < 0.25 && dark / (w * h) < 0.25 && w / h > 0.8;
  }

  const api = { clean, crop, findInPage, looksLikeSignature, inkMask, mkImg };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Sig = api;
})(typeof window !== 'undefined' ? window : this);
