(() => {
  const $ = id => document.getElementById(id);
  const log = t => { const l = $('log'); l.textContent += t + '\n'; l.scrollTop = l.scrollHeight; };
  let files = [], people = [], pool = [], rawLines = [], active = -1;
  const MODES = [['auto', 'Auto clean'], ['strong', 'Darker ink'], ['noline', 'Remove underline / line'], ['plain', 'Whiten paper only (keep everything)']];

  // ---------- files ----------
  const addFiles = fs => { for (const f of fs) files.push(f); showFiles(); };
  const showFiles = () => { $('files').innerHTML = files.map((f, i) => `<div>📄 ${f.name} <a href="#" data-i="${i}">✕</a></div>`).join(''); $('files').querySelectorAll('a').forEach(a => a.onclick = e => { e.preventDefault(); files.splice(+a.dataset.i, 1); showFiles(); }); };
  $('drop').onclick = () => $('file').click(); $('file').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
  ['dragover', 'dragenter'].forEach(ev => $('drop').addEventListener(ev, e => { e.preventDefault(); $('drop').classList.add('on'); }));
  ['dragleave', 'drop'].forEach(ev => $('drop').addEventListener(ev, e => { e.preventDefault(); $('drop').classList.remove('on'); }));
  $('drop').addEventListener('drop', e => addFiles(e.dataTransfer.files));
  document.addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); addFiles(f.map((x, i) => new File([x], x.name || `pasted-${Date.now()}-${i}.png`, { type: x.type }))); } });
  $('clear').onclick = () => { files = []; people = []; pool = []; rawLines = []; Readers.reset(); showFiles(); $('txt').value = ''; $('log').textContent = ''; drawAll(); $('sheetPrev').hidden = true; };

  // ---------- read ----------
  $('go').onclick = async () => {
    $('go').disabled = true; Readers.reset(); people = []; pool = []; rawLines = []; $('log').textContent = '';
    try {
      const blocks = [];
      const gridCells = [];
      for (const f of files) {
        if (/^image\//.test(f.type) || /\.(png|jpe?g|webp|bmp)$/i.test(f.name)) {
          try { const cells = await Grid.split(await Grid.fileCanvas(f), log); if (cells && cells.length >= 2) { log(f.name + ': signature sheet with ' + cells.length + ' signatures and printed names.'); gridCells.push(...cells); continue; } } catch (e) { log('  (grid check failed: ' + e.message + ')'); }
        }
        log('Reading ' + f.name + '…');
        try { const b = await Readers.readFile(f, log); blocks.push(...b, { type: 'break' }); } catch (e) { log('  could not read ' + f.name + ': ' + e.message); }
      }
      if ($('txt').value.trim()) blocks.push({ type: 'text', text: $('txt').value });
      rawLines = blocks.filter(b => b.type === 'text').flatMap(b => String(b.text).split(/\n/).map(s => s.trim()).filter(Boolean));
      const found = Parse.parse(blocks);
      const used = new Set();
      for (const a of found) {
        const id = (a.sigs || []).find(s => Readers.SIGS[s]); if (id) used.add(id);
        people.push(mk(a.name, id));
      }
      const tok = n => String(n).toLowerCase().replace(/\b(dr|prof|mr|mrs|ms|miss|shri|smt|er)\b\.?/g, ' ').split(/[^a-z]+/).filter(t => t.length > 2);
      for (const g of gridCells) {
        const gt = tok(g.name); let best = null, bs = 0;
        people.forEach(p => { if (p.src) return; const pt = tok(p.name), sc = gt.filter(t => pt.some(u => u === t || (u.length > 3 && t.length > 3 && (u.startsWith(t.slice(0, 4)) && Math.abs(u.length - t.length) <= 2)))).length / Math.max(1, Math.min(gt.length, pt.length)); if (sc > bs) { bs = sc; best = p; } });
        const img = g.canvas.getContext('2d').getImageData(0, 0, g.canvas.width, g.canvas.height);
        if (best && bs >= 0.5) setSigImg(best, img); else { const p = mk(tidyName(g.name), null); setSigImg(p, img); people.push(p); }
      }
      pool = Object.keys(Readers.SIGS).filter(id => !used.has(id));
      const bare = people.filter(p => !p.id);
      if (bare.length && pool.length === bare.length) { bare.forEach(p => { setSig(p, pool.shift()); p.guess = true; }); log('Pictures matched to people in the order they arrived – please check.'); }
      log(`Found ${people.length} applicant(s), ${Object.keys(Readers.SIGS).length} picture(s).`);
    } catch (e) { log('Error: ' + e.message); }
    $('go').disabled = false; drawAll();
  };

  function mk(name, id) { const p = { name: name || '', id: null, rot: 0, edits: [], mode: 'auto', out: null, warn: [] }; if (id) setSig(p, id); return p; }
  function setSigImg(p, img) { p.id = 'g' + Math.random().toString(36).slice(2, 7); p.rot = 0; p.edits = []; p.mode = 'auto'; p.src = img; p.guess = false; recompute(p); }
  function setSig(p, id) { p.id = id; p.rot = 0; p.edits = []; p.mode = 'auto'; p.src = id ? Readers.SIGS[id].orig : null; p.guess = false; if (id) autoRotate(p); recompute(p); }

  // ---------- image pipeline ----------
  const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  function rotC(c, k) { k = ((k % 4) + 4) % 4; if (!k) return c; const o = k === 2 ? cv(c.width, c.height) : cv(c.height, c.width), x = o.getContext('2d'); x.translate(o.width / 2, o.height / 2); x.rotate(k * Math.PI / 2); x.drawImage(c, -c.width / 2, -c.height / 2); return o; }
  function paper(img) { const d = img.data, n = img.width * img.height, L = []; for (let i = 0; i < n; i += 7) L.push(d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11); L.sort((a, b) => a - b); return L[Math.floor(L.length * .85)] || 255; }
  function baseCanvas(p) {
    let c = rotC(Readers.imgToCanvas(p.src), p.rot);
    for (const e of p.edits) {
      if (e.t === 'crop') { const o = cv(e.w, e.h); o.getContext('2d').drawImage(c, e.x, e.y, e.w, e.h, 0, 0, e.w, e.h); c = o; }
      else { const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(e.x, e.y, e.w, e.h); }
    }
    return c;
  }
  function stripLines(img) {
    const { width: w, height: h, data: d } = img, bg = paper(img), dark = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) dark[i] = (d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11) < bg * 0.62 ? 1 : 0;
    const maxT = Math.max(6, Math.round(h * 0.045)); const kill = new Uint8Array(w * h);
    // horizontal lines
    for (let y = 0; y < h; y++) { let x = 0; while (x < w) { if (!dark[y * w + x]) { x++; continue; } let s = x; while (x < w && dark[y * w + x]) x++; if (x - s >= w * 0.4) for (let k = s; k < x; k++) { let t = 1, u = y - 1, v = y + 1; while (u >= 0 && dark[u * w + k]) { t++; u--; } while (v < h && dark[v * w + k]) { t++; v++; } if (t <= maxT) kill[y * w + k] = 1; } } }
    // vertical lines (ruled borders, bars)
    const maxTw = Math.max(6, Math.round(w * 0.045));
    for (let x = 0; x < w; x++) { let y = 0; while (y < h) { if (!dark[y * w + x]) { y++; continue; } let s = y; while (y < h && dark[y * w + x]) y++; if (y - s >= h * 0.6) for (let k = s; k < y; k++) { let t = 1, u = x - 1, v = x + 1; while (u >= 0 && dark[k * w + u]) { t++; u--; } while (v < w && dark[k * w + v]) { t++; v++; } if (t <= maxTw) kill[k * w + x] = 1; } } }
    const o = new ImageData(new Uint8ClampedArray(d), w, h);
    for (let i = 0; i < w * h; i++) if (kill[i]) { o.data[i * 4] = o.data[i * 4 + 1] = o.data[i * 4 + 2] = Math.min(255, bg); }
    // grow the removal by 1px so no grey fringe stays
    return o;
  }
  function plain(img) {
    const { width: w, height: h } = img, bg = paper(img) || 255, o = new ImageData(new Uint8ClampedArray(img.data), w, h), k = 255 / Math.max(120, bg);
    for (let i = 0; i < w * h; i++) { const L = (img.data[i * 4] * .3 + img.data[i * 4 + 1] * .59 + img.data[i * 4 + 2] * .11); const white = L > bg * 0.88;
      for (let c = 0; c < 3; c++) o.data[i * 4 + c] = white ? 255 : Math.max(0, Math.min(255, 255 - (255 - Math.min(255, img.data[i * 4 + c] * k)) * 1.25)); o.data[i * 4 + 3] = 255; }
    return trim(o);
  }
  function trim(img) {
    const { width: w, height: h, data: d } = img; let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11 < 225) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    if (x1 < 0) return img; const m = Math.round(Math.max(x1 - x0, y1 - y0) * .04) + 3;
    return Sig.crop(img, x0 - m, y0 - m, x1 - x0 + 1 + 2 * m, y1 - y0 + 1 + 2 * m);
  }
  const imgOf = c => c.getContext('2d').getImageData(0, 0, c.width, c.height);
  function run(img, mode) {
    let r;
    if (mode === 'plain') return plain(img);
    if (mode === 'noline') r = Sig.clean(stripLines(img), { gain: 1.3 }); else r = Sig.clean(img, mode === 'strong' ? { gain: 1.8 } : {});
    return r && r.img ? r.img : plain(img);
  }
  function recompute(p) {
    p.warn = [];
    if (!p.src) { p.out = null; p.base = null; return; }
    p.base = baseCanvas(p); const bi = imgOf(p.base);
    p.out = run(bi, p.mode);
    // warnings
    const o = p.out, d = o.data; let ink = 0; for (let i = 0; i < o.width * o.height; i++) if (d[i * 4] < 140) ink++;
    const cover = ink / (o.width * o.height);
    if (o.width < 170) p.warn.push('Low resolution – the signature may look blurry on the sheet.');
    if (cover > 0.38) p.warn.push('Very heavy ink (marker / scribble / filled shape?). Try “Remove underline” or crop.');
    if (cover < 0.012) p.warn.push('Almost no ink found – the picture may be empty or too faint.');
    if (o.height > o.width * 1.25) p.warn.push('Taller than wide – it may need rotating.');
    const bw = bi.width, bh = bi.height, bd = bi.data, bgv = paper(bi); let edge = 0;
    for (let y = 0; y < bh; y += 2) for (const x of [0, 1, bw - 1, bw - 2]) { const i = (y * bw + x) * 4; if (bd[i] * .3 + bd[i + 1] * .59 + bd[i + 2] * .11 < bgv * .5) edge++; }
    if (edge > bh * .08) p.warn.push('Ink touches the picture edge – the signature may be cut off. Ask for a fuller photo or crop out the line.');
    try { if (!Sig.looksLikeSignature(p.src)) p.warn.push('This may be a face photo or a document, not a signature.'); } catch (e) { }
  }
  function autoRotate(p) {   // choose the quarter-turn that gives the widest result
    let best = 0, bs = -1;
    for (const k of [0, 1, 3]) { const c = rotC(Readers.imgToCanvas(p.src), k); let r; try { r = Sig.clean(imgOf(c), {}); } catch (e) { continue; } if (!r || !r.img) continue; const s = r.img.width / r.img.height * (k === 0 ? 1.0 : 0.55); if (s > bs) { bs = s; best = k; } }
    p.rot = best;
  }

  // ---------- UI ----------
  const warnName = (p, i) => { const n = p.name.trim(), out = []; if (!n) out.push('Name is empty'); else { if (/\d|@/.test(n)) out.push('Name contains numbers or @'); if (n.split(/\s+/).length > 6) out.push('Very long – is this a line of address?'); if (/(department|university|college|institute|school of|hospital)/i.test(n)) out.push('Looks like an institute, not a person'); if (people.some((q, j) => j !== i && q.name.trim().toLowerCase() === n.toLowerCase())) out.push('Duplicate name'); } return out; };
  const tidyName = s => { s = s.replace(/\s+/g, ' ').replace(/^[\d.)\s]+/, '').replace(/[,;:\s]+$/, '').trim(); if (s === s.toUpperCase() || s === s.toLowerCase()) s = s.toLowerCase().replace(/(^|[\s.'-])([a-z])/g, (m, a, b) => a + b.toUpperCase()); return s.replace(/^(dr|prof|mr|mrs|ms)\b\.?\s*/i, (m, a) => a[0].toUpperCase() + a.slice(1).toLowerCase() + '. '); };
  $('tidy').onclick = () => { people.forEach(p => p.name = tidyName(p.name)); drawAll(); };
  $('add').onclick = () => { people.push(mk('', null)); active = people.length - 1; drawAll(); };

  function drawAll() { drawPeople(); drawPool(); drawRaw(); }
  function drawRaw() { const r = $('raw'); r.innerHTML = ''; rawLines.forEach(t => { const d = document.createElement('div'); d.textContent = t; d.onclick = () => { if (active < 0 || !people[active]) return alert('Pick a person first (press ⌖ on their row).'); people[active].name = tidyName(t.split(/[,(]/)[0]); drawPeople(); }; r.appendChild(d); }); }
  function drawPool() { const P = $('pool'); P.innerHTML = pool.length ? '' : '<small>None. Pictures not matched to anyone appear here – select a person (⌖) then click a picture.</small>'; pool.forEach(id => { const im = new Image(); im.src = Readers.SIGS[id].origUrl; im.title = 'Give to the selected person'; im.onclick = () => { const p = people[active]; if (!p) return alert('Pick a person first (press ⌖ on their row).'); if (p.id && Readers.SIGS[p.id]) pool.push(p.id); pool = pool.filter(x => x !== id); setSig(p, id); drawAll(); }; P.appendChild(im); }); }

  function drawPeople() {
    const L = $('people'); L.innerHTML = people.length ? '' : '<small>Nothing yet. Add files and press “Read everything”.</small>';
    people.forEach((p, i) => {
      const d = document.createElement('div'); d.className = 'person';
      const nw = warnName(p, i);
      d.innerHTML = `<div class="num">${i + 1}</div><div>
        <div class="row"><input class="nm${nw.length ? ' w' : ''}" value="${p.name.replace(/"/g, '&quot;')}" placeholder="Full name" style="flex:1;min-width:200px">
          <button class="s" data-a="act" title="Select this person, then click a text line or a picture to assign">${active === i ? '⌖ selected' : '⌖'}</button>
          <button class="s" data-a="up">↑</button><button class="s" data-a="dn">↓</button><button class="d" data-a="del">✕</button></div>
        ${nw.map(w => `<div class="warn">⚠ ${w}</div>`).join('')}${p.guess ? '<div class="warn">⚠ Picture matched by order – check it belongs to this person.</div>' : ''}
        <div class="cv"><div></div><div></div></div><div class="ctl"></div></div>`;
      d.querySelector('.nm').oninput = e => { p.name = e.target.value; };
      d.querySelector('.nm').onchange = () => drawPeople();
      d.querySelector('[data-a=act]').onclick = () => { active = i; drawPeople(); };
      d.querySelector('[data-a=up]').onclick = () => { if (i) { [people[i - 1], people[i]] = [people[i], people[i - 1]]; drawPeople(); } };
      d.querySelector('[data-a=dn]').onclick = () => { if (i < people.length - 1) { [people[i + 1], people[i]] = [people[i], people[i + 1]]; drawPeople(); } };
      d.querySelector('[data-a=del]').onclick = () => { if (p.id && Readers.SIGS[p.id]) pool.push(p.id); people.splice(i, 1); active = -1; drawAll(); };
      if (p.src) sigUI(d, p); else d.querySelector('.ctl').innerHTML = '<small>No signature yet – select ⌖ and click a picture below, or drop a photo and read again.</small>';
      L.appendChild(d);
    });
  }

  function sigUI(d, p) {
    const [A, B] = d.querySelectorAll('.cv>div'), ctl = d.querySelector('.ctl');
    A.innerHTML = '<small>Original (drag to select an area)</small><br>'; B.innerHTML = '<small>Result on sheet</small><br>';
    const ed = p.base; const e = cv(ed.width, ed.height); e.getContext('2d').drawImage(ed, 0, 0); e.className = 'pv ed'; A.appendChild(e);
    const rs = Readers.imgToCanvas(p.out); rs.className = 'pv'; B.appendChild(rs);
    let sel = null, st = null; const g = ev => { const r = e.getBoundingClientRect(); return { x: (ev.clientX - r.left) * e.width / r.width, y: (ev.clientY - r.top) * e.height / r.height }; };
    const paint = () => { const x = e.getContext('2d'); x.drawImage(ed, 0, 0); if (sel) { x.strokeStyle = '#d22'; x.lineWidth = Math.max(2, e.width / 180); x.setLineDash([8, 6]); x.strokeRect(sel.x, sel.y, sel.w, sel.h); } };
    e.onpointerdown = ev => { e.setPointerCapture(ev.pointerId); st = g(ev); sel = null; };
    e.onpointermove = ev => { if (!st) return; const q = g(ev); sel = { x: Math.min(st.x, q.x), y: Math.min(st.y, q.y), w: Math.abs(q.x - st.x), h: Math.abs(q.y - st.y) }; paint(); };
    e.onpointerup = () => { st = null; if (sel && (sel.w < 4 || sel.h < 4)) sel = null; paint(); };
    const B2 = (t, f, cls = 's') => { const b = document.createElement('button'); b.className = cls; b.textContent = t; b.onclick = f; b.style.margin = '2px 4px 2px 0'; ctl.appendChild(b); return b; };
    const redo = () => { recompute(p); drawPeople(); };
    ctl.innerHTML = '';
    B2('⟲ 90°', () => { p.rot = (p.rot + 3) % 4; p.edits = []; redo(); }); B2('⟳ 90°', () => { p.rot = (p.rot + 1) % 4; p.edits = []; redo(); }); B2('⇅ 180° (upside down)', () => { p.rot = (p.rot + 2) % 4; p.edits = []; redo(); });
    const ms = document.createElement('select'); ms.style.cssText = 'width:auto;margin:2px 6px'; MODES.forEach(([v, t]) => ms.add(new Option(t, v, false, v === p.mode))); ms.onchange = () => { p.mode = ms.value; redo(); }; ctl.appendChild(ms);
    B2('Crop to selection', () => { if (!sel) return alert('Drag a rectangle on the original first.'); p.edits.push({ t: 'crop', x: Math.round(sel.x), y: Math.round(sel.y), w: Math.round(sel.w), h: Math.round(sel.h) }); redo(); });
    B2('Erase selection', () => { if (!sel) return alert('Drag a rectangle on the original first.'); p.edits.push({ t: 'erase', x: Math.round(sel.x), y: Math.round(sel.y), w: Math.round(sel.w), h: Math.round(sel.h) }); redo(); });
    B2('Undo edit', () => { p.edits.pop(); redo(); }); B2('Reset', () => { p.rot = 0; p.edits = []; p.mode = 'auto'; autoRotate(p); redo(); });
    B2('Remove picture', () => { if (Readers.SIGS[p.id]) pool.push(p.id); p.id = null; p.src = null; p.out = null; drawAll(); }, 'd');
    p.warn.forEach(w => { const x = document.createElement('div'); x.className = 'warn'; x.textContent = '⚠ ' + w; ctl.appendChild(x); });
  }

  // ---------- output ----------
  const list = () => people.filter(p => p.name.trim()).map(p => ({ name: p.name.trim(), sigImg: p.out }));
  function issues() { const m = []; people.forEach((p, i) => { if (!p.name.trim()) m.push(`#${i + 1} has no name`); if (!p.out) m.push(`${p.name || '#' + (i + 1)}: no signature`); p.warn.forEach(w => m.push(`${p.name || '#' + (i + 1)}: ${w}`)); }); return m; }
  $('mk').onclick = () => {
    const l = list(); if (!l.length) return alert('Add at least one person.');
    const c = Output.sheet(l); $('sheetPrev').src = c.toDataURL('image/png'); $('sheetPrev').hidden = false; $('png').disabled = $('dx').disabled = false;
    const m = issues(); $('issues').innerHTML = m.length ? '<b>Check before using:</b><br>• ' + m.join('<br>• ') : '✓ No problems found.';
  };
  const dl = (name, href) => { const a = document.createElement('a'); a.href = href; a.download = name; a.click(); };
  $('png').onclick = () => dl('Signature sheet.png', Output.sheet(list()).toDataURL('image/png'));
  $('dx').onclick = async () => { const b = await Output.sheetDocx(list(), $('title').value.trim()); dl('Signature sheet.docx', 'data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,' + b); };
  window.__app = { get people() { return people; }, get pool() { return pool; } };
  drawAll();
})();
