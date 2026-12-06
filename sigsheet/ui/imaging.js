// Picture helpers: put views on a white "slide" (like the PowerPoint step), find the views again in ChatGPT's answer,
// crop each one and make the background pure white (the bgeraser step, done here).
(function () {
  const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('picture could not be opened')); i.src = src; });
  const canvas = (w, h, white = true) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); if (white) { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); } return c; };
  const toCanvas = async src => { const i = typeof src === 'string' ? await loadImg(src) : src; const c = canvas(i.naturalWidth || i.width, i.naturalHeight || i.height); c.getContext('2d').drawImage(i, 0, 0); return c; };

  // the part of a picture that is not background (background = colour of the border)
  function contentBox(c, tol = 28) {
    const { width: W, height: H } = c, d = c.getContext('2d').getImageData(0, 0, W, H).data;
    const bg = bgColour(d, W, H);
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
      const i = (y * W + x) * 4;
      if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > tol * 3 && d[i + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  function bgColour(d, W, H) {
    const s = [0, 0, 0]; let n = 0;
    const add = (x, y) => { const i = (y * W + x) * 4; s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2]; n++; };
    for (let x = 0; x < W; x += 4) { add(x, 0); add(x, H - 1); } for (let y = 0; y < H; y += 4) { add(0, y); add(W - 1, y); }
    return s.map(v => v / n);
  }
  // a view trimmed to its object (Meshy views have a grey or dark background)
  // the plain background (colour of the border) that touches the edge becomes white
  // Background removal that keeps dark parts of the object (e.g. a black monitor screen):
  // the background is only what can be reached from the picture border without crossing an edge line.
  function bgMask(c) {
    const W = c.width, H = c.height, d = c.getContext('2d').getImageData(0, 0, W, H).data, n = W * H;
    const g = new Float32Array(n); for (let i = 0; i < n; i++) g[i] = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2];
    const bgc = bgColour(d, W, H), bgl = .299 * bgc[0] + .587 * bgc[1] + .114 * bgc[2], lim = bgl + 50, thr = 30;
    const edge = new Uint8Array(n);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const p = y * W + x;
      const gx = g[p - W + 1] + 2 * g[p + 1] + g[p + W + 1] - g[p - W - 1] - 2 * g[p - 1] - g[p + W - 1], gy = g[p + W - 1] + 2 * g[p + W] + g[p + W + 1] - g[p - W - 1] - 2 * g[p - W] - g[p - W + 1];
      if (Math.hypot(gx, gy) > thr) edge[p] = 1; }
    const R = 2, ed = new Uint8Array(n);   // dilate edges (5 x 5)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (edge[y * W + x]) for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H) ed[Y * W + X] = 1; }
    const ok = p => g[p] < lim && !ed[p], bg = new Uint8Array(n), st = [];
    for (let i = 0; i < W; i++) st.push(i, (H - 1) * W + i); for (let j = 0; j < H; j++) st.push(j * W, j * W + W - 1);
    while (st.length) { const p = st.pop(); if (bg[p] || !ok(p)) continue; bg[p] = 1; const px = p % W; if (px > 0) st.push(p - 1); if (px < W - 1) st.push(p + 1); if (p >= W) st.push(p - W); if (p < W * (H - 1)) st.push(p + W); }
    const out = new Uint8Array(bg);        // the thin dark rim next to the background goes too
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!bg[y * W + x] && g[y * W + x] < lim) { let near = false; for (let dy = -R; dy <= R && !near; dy++) for (let dx = -R; dx <= R; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H && bg[Y * W + X]) { near = true; break; } } if (near) out[y * W + x] = 1; }
    return out;
  }
  function bgToWhite(c, tol = 22, fill = 255) {
    const W = c.width, H = c.height, x = c.getContext('2d'), im = x.getImageData(0, 0, W, H), d = im.data, bg = bgColour(d, W, H);
    if (fill === 255 ? bg.every(v => v > 245) : bg.every(v => v < 10)) return c;
    if (bg.every(v => v < 110)) { const m = bgMask(c); for (let p = 0; p < W * H; p++) if (m[p]) { const i = p * 4; d[i] = d[i + 1] = d[i + 2] = fill; d[i + 3] = 255; } x.putImageData(im, 0, 0); return c; }
    const near = p => { const i = p * 4; return Math.abs(d[i] - bg[0]) < tol && Math.abs(d[i + 1] - bg[1]) < tol && Math.abs(d[i + 2] - bg[2]) < tol; };
    const seen = new Uint8Array(W * H), st = [];
    for (let i = 0; i < W; i++) st.push(i, (H - 1) * W + i); for (let j = 0; j < H; j++) st.push(j * W, j * W + W - 1);
    while (st.length) { const p = st.pop(); if (seen[p] || !near(p)) continue; seen[p] = 1; const i = p * 4; d[i] = d[i + 1] = d[i + 2] = fill; d[i + 3] = 255;
      const px = p % W; if (px > 0) st.push(p - 1); if (px < W - 1) st.push(p + 1); if (p >= W) st.push(p - W); if (p < W * (H - 1)) st.push(p + W); }
    x.putImageData(im, 0, 0); return c;
  }
  async function trimmed(src, mode) {
    const asis = mode === 'asis', black = mode === true || mode === 'black';
    const c0 = await toCanvas(src), c = asis ? c0 : bgToWhite(c0, 22, black ? 0 : 255), b = contentBox(c) || { x: 0, y: 0, w: c.width, h: c.height }; const o = canvas(b.w, b.h);
    if (black || asis) { const q = o.getContext('2d'), bc = asis ? bgColour(c.getContext('2d').getImageData(0, 0, c.width, c.height).data, c.width, c.height).map(Math.round) : [0, 0, 0]; q.fillStyle = `rgb(${bc})`; q.fillRect(0, 0, b.w, b.h); } o.getContext('2d').drawImage(c, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h); return o; }

  // views on a white 16:9 slide, 2 x 2, with clear space between them (Part 1 = 4 views, Part 2 = the rest)
  async function slide(srcs, W = 1920, H = 1080, black = false) {
    const c = canvas(W, H), x = c.getContext('2d');
    if (black === 'asis') { const f = await toCanvas(srcs[0]); x.fillStyle = `rgb(${bgColour(f.getContext('2d').getImageData(0, 0, f.width, f.height).data, f.width, f.height).map(Math.round)})`; x.fillRect(0, 0, W, H); } else if (black === true || black === 'black') { x.fillStyle = '#000'; x.fillRect(0, 0, W, H); }
    const cols = srcs.length > 1 ? 2 : 1, rows = Math.ceil(srcs.length / cols);
    const gap = 110, cw = (W - gap * (cols + 1)) / cols, ch = (H - gap * (rows + 1)) / rows, cells = [];
    for (let i = 0; i < srcs.length; i++) {
      const v = await trimmed(srcs[i], black), r = Math.floor(i / cols), col = i % cols;
      const inRow = r === rows - 1 ? srcs.length - r * cols : cols, off = (cols - inRow) * (cw + gap) / 2;
      const k = Math.min(cw / v.width, ch / v.height), w = v.width * k, h = v.height * k;
      const X = gap + off + col * (cw + gap) + (cw - w) / 2, Y = gap + r * (ch + gap) + (ch - h) / 2;
      x.imageSmoothingQuality = 'high'; x.drawImage(v, X, Y, w, h);
      cells.push({ cx: (X + w / 2) / W, cy: (Y + h / 2) / H });
    }
    return { canvas: c, cells, jpeg: c.toDataURL('image/jpeg', 0.95) };
  }

  // find the separate objects in a white picture: marks on a small grid, joined when they touch
  function objects(c) {
    const S = 4, W = Math.ceil(c.width / S), H = Math.ceil(c.height / S);
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, bg = bgColour(d, c.width, c.height);
    const m = new Uint8Array(W * H);
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      const i = (y * c.width + x) * 4;
      if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 60) m[Math.floor(y / S) * W + Math.floor(x / S)] = 1;
    }
    // close small gaps inside one object (a 3-cell reach)
    const R = 3, g = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (m[y * W + x]) for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H) g[Y * W + X] = 1; }
    const lab = new Int32Array(W * H), out = []; let n = 0;
    for (let s = 0; s < W * H; s++) if (g[s] && !lab[s]) {
      n++; const st = [s]; lab[s] = n; let x0 = W, y0 = H, x1 = 0, y1 = 0, area = 0;
      while (st.length) { const p = st.pop(), x = p % W, y = (p / W) | 0; area += m[p]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (const q of [p - 1, p + 1, p - W, p + W]) if (q >= 0 && q < W * H && g[q] && !lab[q] && Math.abs((q % W) - x) <= 1) { lab[q] = n; st.push(q); } }
      out.push({ x: x0 * S, y: y0 * S, w: (x1 - x0 + 1) * S, h: (y1 - y0 + 1) * S, area: area * S * S });
    }
    return out.filter(o => o.area > c.width * c.height * 0.0015);
  }

  // cut ChatGPT's picture back into the views, using where each view was on our slide
  async function split(src, cells) {
    const c = await toCanvas(src), objs = objects(c), boxes = cells.map(() => null);
    for (const o of objs) {
      const ox = (o.x + o.w / 2) / c.width, oy = (o.y + o.h / 2) / c.height;
      let best = 0, bd = 1e9; cells.forEach((cl, i) => { const dd = (cl.cx - ox) ** 2 + (cl.cy - oy) ** 2; if (dd < bd) { bd = dd; best = i; } });
      const b = boxes[best];
      boxes[best] = b ? { x: Math.min(b.x, o.x), y: Math.min(b.y, o.y), w: Math.max(b.x + b.w, o.x + o.w) - Math.min(b.x, o.x), h: Math.max(b.y + b.h, o.y + o.h) - Math.min(b.y, o.y) } : { ...o };
    }
    const problems = [];
    if (boxes.some(b => !b)) problems.push('some views are missing');
    // two views merged into one object
    const big = boxes.filter(Boolean).some(b => cells.filter(cl => { const X = cl.cx * c.width, Y = cl.cy * c.height; return X > b.x && X < b.x + b.w && Y > b.y && Y < b.y + b.h; }).length > 1);
    if (big) problems.push('views are joined together');
    const views = boxes.map(b => b ? cleanCrop(c, b) : null);
    return { views, problems };
  }

  // crop with an even white margin and make the background pure white; the object itself is not touched
  function cleanCrop(c, b) {
    const pad = Math.round(Math.max(b.w, b.h) * 0.06);
    const x0 = Math.max(0, b.x - 2), y0 = Math.max(0, b.y - 2), x1 = Math.min(c.width, b.x + b.w + 2), y1 = Math.min(c.height, b.y + b.h + 2);
    const w = x1 - x0, h = y1 - y0, o = canvas(w + pad * 2, h + pad * 2);
    const t = canvas(w, h, false), tx = t.getContext('2d'); tx.drawImage(c, x0, y0, w, h, 0, 0, w, h);
    whiten(t); o.getContext('2d').drawImage(t, pad, pad); return o.toDataURL('image/png');
  }
  // background whitening: near-white, low-colour pixels connected to the edge become 255 (faint shadows too)
  function whiten(c, lim = 232) {
    const W = c.width, H = c.height, x = c.getContext('2d'), im = x.getImageData(0, 0, W, H), d = im.data;
    const light = p => { const i = p * 4, mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]); return mn >= lim && mx - mn < 14; };
    const seen = new Uint8Array(W * H), st = [];
    for (let i = 0; i < W; i++) { st.push(i, (H - 1) * W + i); } for (let j = 0; j < H; j++) { st.push(j * W, j * W + W - 1); }
    while (st.length) { const p = st.pop(); if (seen[p] || !light(p)) continue; seen[p] = 1; const i = p * 4; d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = 255;
      const px = p % W; if (px > 0) st.push(p - 1); if (px < W - 1) st.push(p + 1); if (p >= W) st.push(p - W); if (p < W * (H - 1)) st.push(p + W); }
    // any pixel left that is almost pure white anywhere also becomes pure white
    for (let p = 0; p < W * H; p++) { const i = p * 4; if (d[i] > 248 && d[i + 1] > 248 && d[i + 2] > 248) d[i] = d[i + 1] = d[i + 2] = 255; }
    x.putImageData(im, 0, 0); return c;
  }
  async function whiteView(src) { const c = await toCanvas(src); const b = contentBox(c) || { x: 0, y: 0, w: c.width, h: c.height }; return cleanCrop(c, b); }
  // the original screenshot cleaned and centred on pure white or pure black (dark parts of the object are kept)
  async function onColour(src, black) {
    const t = await trimmed(src, black), pad = Math.round(Math.max(t.width, t.height) * 0.06), o = canvas(t.width + pad * 2, t.height + pad * 2, !black), x = o.getContext('2d');
    if (black) { x.fillStyle = '#000'; x.fillRect(0, 0, o.width, o.height); }
    x.drawImage(t, pad, pad); return o.toDataURL('image/png');
  }
  // the whole screenshot with its background turned pure black (dark parts of the object are kept)
  async function blackBg(src) { return bgToWhite(await toCanvas(src), 22, 0).toDataURL('image/png'); }
  const b64 = url => url.split(',')[1];
  window.Imaging = { blackBg, onColour, slide, split, whiteView, trimmed, toCanvas, b64, loadImg };
})();
