// Finds "signature sheets": a grid of signatures with the printed name under each one.
// Returns [{name, canvas}] or null when the picture is not such a sheet.
(() => {
  const bands = (proj, minGap, len) => { const out = []; let s = -1, gap = 0; for (let i = 0; i < len; i++) { if (proj[i] > 0) { if (s < 0) s = i; gap = 0; } else if (s >= 0 && ++gap > minGap) { out.push([s, i - gap]); s = -1; gap = 0; } } if (s >= 0) out.push([s, len - 1 - gap]); return out; };
  async function split(cv, log) {
    const W = cv.width, H = cv.height; if (W < 500 || H < 250) return null;
    const x = cv.getContext('2d'), d = x.getImageData(0, 0, W, H).data, ink = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) { const L = d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11; ink[i] = L < 190 ? 1 : 0; }
    const rows = new Int32Array(H); for (let y = 0; y < H; y++) { let c = 0; for (let xx = 0; xx < W; xx++) c += ink[y * W + xx]; rows[y] = c > 0 ? c : 0; }
    let bs = bands(rows, Math.round(H * 0.006), H).filter(b => b[1] - b[0] >= 5);
    // merge bands that are close compared with their height (two caption lines, dots under a signature)
    let merged = true; while (merged) { merged = false; for (let i = 0; i + 1 < bs.length; i++) { const h1 = bs[i][1] - bs[i][0], h2 = bs[i + 1][1] - bs[i + 1][0], g = bs[i + 1][0] - bs[i][1]; if (g < 0.5 * Math.min(h1, h2) || g < H * 0.012) { bs.splice(i, 2, [bs[i][0], bs[i + 1][1]]); merged = true; break; } } }
    if (bs.length < 2 || bs.length % 2) return null;
    const hs = bs.map(b => b[1] - b[0]);
    // pairs: tall signature band then a shorter caption band
    const pairs = []; for (let i = 0; i < bs.length; i += 2) { if (!(hs[i] > hs[i + 1] * 1.15)) return null; pairs.push([bs[i], bs[i + 1]]); }
    const cells = [];
    for (const [sb, cb] of pairs) {
      // connected pieces of ink inside the signature band (at half size, slightly thickened)
      const f = 2, w2 = Math.ceil(W / f), y0 = sb[0], h2 = Math.ceil((sb[1] - sb[0] + 1) / f), m = new Uint8Array(w2 * h2);
      for (let y = sb[0]; y <= sb[1]; y++) for (let xx = 0; xx < W; xx++) if (ink[y * W + xx]) m[Math.floor((y - y0) / f) * w2 + Math.floor(xx / f)] = 1;
      const R = 3, dm = new Uint8Array(w2 * h2);
      for (let y = 0; y < h2; y++) for (let xx = 0; xx < w2; xx++) if (m[y * w2 + xx]) for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const yy = y + dy, x2 = xx + dx; if (yy >= 0 && yy < h2 && x2 >= 0 && x2 < w2) dm[yy * w2 + x2] = 1; }
      const lab = new Int32Array(w2 * h2).fill(-1), comps = [];
      for (let i = 0; i < w2 * h2; i++) { if (!dm[i] || lab[i] >= 0) continue; const id = comps.length, st = [i]; lab[i] = id; let x0 = 1e9, x1 = -1, ya = 1e9, yb = -1, n = 0;
        while (st.length) { const p = st.pop(), py = (p / w2) | 0, px = p % w2; if (m[p]) { n++; if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < ya) ya = py; if (py > yb) yb = py; }
          for (const q of [p - 1, p + 1, p - w2, p + w2]) { if (q < 0 || q >= w2 * h2 || !dm[q] || lab[q] >= 0) continue; if ((q === p - 1 && px === 0) || (q === p + 1 && px === w2 - 1)) continue; lab[q] = id; st.push(q); } }
        comps.push({ x0: x0 * f, x1: (x1 + 1) * f, n }); }
      let cs = comps.filter(c => c.n >= 6).sort((a, b) => a.x0 - b.x0);
      if (!cs.length) return null;
      // pieces that sit inside / mostly under another piece (dots, a detached stroke) join it
      const big = Math.max(...cs.map(c => c.x1 - c.x0)); const out = [];
      for (const c of cs) { const o = out.find(q => Math.min(q.x1, c.x1) - Math.max(q.x0, c.x0) >= 0.6 * Math.min(q.x1 - q.x0, c.x1 - c.x0)); if (o) { o.x0 = Math.min(o.x0, c.x0); o.x1 = Math.max(o.x1, c.x1); } else out.push({ ...c }); }
      cells.push(...out.filter(c => c.x1 - c.x0 >= Math.max(12, big * 0.08)).map(c => ({ x0: c.x0, x1: c.x1, sb, cb })));
    }
    if (cells.length < 2) return null;
    // caption words by OCR, per caption band
    const names = new Array(cells.length).fill('');
    for (const [, cb] of pairs) {
      const pad = 6, y0 = Math.max(0, cb[0] - pad), h = Math.min(H, cb[1] + pad) - y0, k = 2;
      const c = document.createElement('canvas'); c.width = W * k; c.height = h * k; const cx = c.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, c.width, c.height); cx.drawImage(cv, 0, y0, W, h, 0, 0, c.width, c.height);
      const r = await Readers.ocr(c, log);
      const mine = cells.map((cl, i) => [cl, i]).filter(([cl]) => cl.cb === cb);
      const ws = r.words.filter(w => w.text && /[\p{L}]/u.test(w.text)).map(w => ({ t: w.text, cx: (w.x0 + w.x1) / 2 / k, cy: (w.y0 + w.y1) / 2 / k }));
      const per = mine.map(() => []);
      for (const w of ws) { let bi = 0, bd = 1e9; mine.forEach(([cl], j) => { const dd = Math.abs(w.cx - (cl.x0 + cl.x1) / 2); if (dd < bd) { bd = dd; bi = j; } }); per[bi].push(w); }
      mine.forEach(([, i], j) => { const lh = (cb[1] - cb[0]) / 2 || 20; const lines = []; per[j].sort((a, b) => a.cy - b.cy).forEach(w => { const L = lines.find(l => Math.abs(l.cy - w.cy) < lh * 0.6); if (L) L.w.push(w); else lines.push({ cy: w.cy, w: [w] }); }); names[i] = lines.map(l => l.w.sort((a, b) => a.cx - b.cx).map(w => w.t).join(' ')).join(' ').replace(/\s+/g, ' ').trim(); });
    }
    return cells.map((cl, i) => { const m = Math.round((cl.sb[1] - cl.sb[0]) * 0.08) + 6, X = Math.max(0, cl.x0 - m), Y = Math.max(0, cl.sb[0] - m), w = Math.min(W - X, cl.x1 - cl.x0 + 2 * m), hh = Math.min(H - Y, cl.sb[1] - cl.sb[0] + 2 * m);
      const c = document.createElement('canvas'); c.width = w; c.height = hh; c.getContext('2d').drawImage(cv, X, Y, w, hh, 0, 0, w, hh); return { name: names[i], canvas: c }; });
  }
  const fileCanvas = f => new Promise((res, rej) => { const u = URL.createObjectURL(f), im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0); URL.revokeObjectURL(u); res(c); }; im.onerror = rej; im.src = u; });
  window.Grid = { split, fileCanvas };
})();
