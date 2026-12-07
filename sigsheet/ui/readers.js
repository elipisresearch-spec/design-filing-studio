// Reads each input into "pages": an image of the page + text lines with positions + signature candidates.
// Output: blocks in reading order for Parse.parse, and a page store for manual cropping.
(function () {
  const PAGES = [];            // { id, canvas, name }
  const SIGS = {};             // id -> { url, img, page, box, score }
  let sigN = 0, worker = null;

  const toImg = c => { const x = c.getContext('2d'); return x.getImageData(0, 0, c.width, c.height); };
  const imgToCanvas = (img) => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0); return c; };
  const loadImage = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Image could not be opened')); i.src = src; });
  const blobUrl = (bytes, type) => URL.createObjectURL(new Blob([bytes], { type }));
  async function canvasOf(src, maxW) {
    const im = await loadImage(src); let w = im.naturalWidth, h = im.naturalHeight;
    const k = maxW && w > maxW ? maxW / w : 1;
    const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height); return c;
  }
  function scaled(c, k) { const o = document.createElement('canvas'); o.width = Math.round(c.width * k); o.height = Math.round(c.height * k); const x = o.getContext('2d'); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, o.width, o.height); return o; }

  async function ocrWorker() {
    if (worker) return worker;
    const base = new URL('../vendor/tess/', location.href).href;
    if (window.__EMB) { worker = await Tesseract.createWorker('eng', 1, { workerPath: window.__EMB.worker, corePath: window.__EMB.core, langPath: 'https://embedded.invalid', gzip: true, cacheMethod: 'none', workerBlobURL: false }); return worker; }
    worker = await Tesseract.createWorker('eng', 1, { workerPath: base + 'worker.min.js', corePath: base, langPath: base, gzip: true, cacheMethod: 'none', workerBlobURL: false });
    return worker;
  }
  // OCR a canvas: lines with boxes, words with boxes
  async function ocr(c, log) {
    const w = await ocrWorker();
    const r = await w.recognize(c, {}, { blocks: true });
    const lines = [], words = [];
    for (const b of r.data.blocks || []) for (const p of b.paragraphs) for (const l of p.lines) {
      const ws = l.words.filter(x => x.confidence >= 45 || /\w{3,}/.test(x.text));
      words.push(...l.words.map(x => ({ ...x.bbox, conf: x.confidence, text: x.text })));
      if (!ws.length || l.confidence < 50) continue;
      lines.push({ text: ws.map(x => x.text).join(' '), y: l.bbox.y0, y1: l.bbox.y1, x: l.bbox.x0 });
    }
    return { lines, words };
  }

  // the original picture, only cut to the signature (a small margin around the strokes)
  function origCrop(img, b) {
    if (!b) return img;
    const m = Math.round(Math.max(b.w, b.h) * 0.06) + 6;
    const x = Math.max(0, b.x - m), y = Math.max(0, b.y - m);
    return Sig.crop(img, x, y, Math.min(img.width - x, b.w + 2 * m), Math.min(img.height - y, b.h + 2 * m));
  }
  function addSig(page, c, box, score) {
    const img = toImg(c);
    const crop = Sig.crop(img, box.x, box.y, box.w, box.h);
    const r = Sig.clean(crop, { screenshot: !box.photo });
    if (!r.img) return null;
    const id = 's' + (++sigN);
    const orig = origCrop(crop, r.box);
    SIGS[id] = { img: r.img, orig, url: imgToCanvas(r.img).toDataURL('image/png'), origUrl: imgToCanvas(orig).toDataURL('image/png'), page, box, score: score || r.img.width * r.img.height };
    return id;
  }
  function addSigImage(img, page, box) {
    const r = Sig.clean(img);
    if (!r.img) return null;
    const id = 's' + (++sigN);
    const orig = origCrop(img, r.box);
    SIGS[id] = { img: r.img, orig, url: imgToCanvas(r.img).toDataURL('image/png'), origUrl: imgToCanvas(orig).toDataURL('image/png'), page, box, score: r.img.width * r.img.height };
    return id;
  }

  // one page image (screenshot, photo, scanned page, rendered PDF page) → blocks
  async function pageBlocks(c, name, textLines, log) {
    // small screenshots read badly: enlarge
    let k = 1;
    if (c.width < 1200) { k = Math.min(4, 1600 / c.width); c = scaled(c, k); if (textLines) textLines = textLines.map(l => ({ ...l, x: l.x * k, y: l.y * k, y1: l.y1 * k, x1: l.x1 * k })); }
    const page = PAGES.length; PAGES.push({ canvas: c, name });
    let lines = textLines, words;
    if (!lines || lines.map(l => l.text).join('').replace(/\s/g, '').length < 20) {
      log && log(`  reading text in ${name}…`);
      // grey, more contrast: reads better; boxes stay the same size
      const g = document.createElement('canvas'); g.width = c.width; g.height = c.height;
      const gx = g.getContext('2d'); gx.filter = 'grayscale(1) contrast(1.35)'; gx.drawImage(c, 0, 0);
      const o = await ocr(g, log); lines = o.lines; words = o.words;
    } else words = lines.map(l => ({ x0: l.x, y0: l.y, x1: l.x1, y1: l.y1, conf: 99 }));
    const cands = window.NO_SIGS ? [] : Sig.findInPage(toImg(c), words);
    if (window.__dbg) log(`  ${name}: ${c.width}x${c.height}, ${words.length} words, ${cands.length} signature(s) ` + JSON.stringify(cands.map(b => [b.x, b.y, b.w, b.h, !!b.photo])));
    const items = lines.map(l => ({ y: l.y, type: 'text', text: l.text }));
    for (const b of cands) { const id = addSig(page, c, b, b.score); if (id) items.push({ y: b.y + b.h * 0.3, type: 'image', id }); }
    items.sort((a, b) => a.y - b.y);
    return items.map(it => it.type === 'text' ? { type: 'text', text: it.text } : { type: 'image', id: it.id });
  }

  // ---------- Word ----------
  async function readDocx(buf, name, log) {
    const zip = await JSZip.loadAsync(buf);
    const xml = new DOMParser().parseFromString(await zip.file('word/document.xml').async('string'), 'text/xml');
    const relsF = zip.file('word/_rels/document.xml.rels');
    const rels = {}; if (relsF) { const rx = new DOMParser().parseFromString(await relsF.async('string'), 'text/xml'); for (const r of rx.getElementsByTagName('Relationship')) rels[r.getAttribute('Id')] = r.getAttribute('Target'); }
    const body = xml.getElementsByTagName('w:body')[0];
    const blocks = [];
    const supMark = r => { const va = r.getElementsByTagName('w:vertAlign')[0]; if (!va || !/superscript/.test(va.getAttribute('w:val') || '')) return false; return /^[\s\d,*†‡#a-e]*$/.test([...r.getElementsByTagName('w:t')].map(x => x.textContent).join('')); };
    const textOf = el => { let s = ''; const walk = n => { for (let c = n.firstChild; c; c = c.nextSibling) { if (c.nodeType !== 1) continue; const t = c.tagName; if (t === 'w:r' && supMark(c)) continue; if (t === 'w:t') s += c.textContent; else if (t === 'w:tab') s += ' '; else if (t === 'w:br' || t === 'w:cr') s += '\n'; else if (t === 'w:p' && s && !s.endsWith('\n')) { walk(c); s += '\n'; } else walk(c); } }; walk(el); return s.trim(); };
    const imagesIn = el => [...el.getElementsByTagName('a:blip')].map(b => b.getAttribute('r:embed')).concat([...el.getElementsByTagName('v:imagedata')].map(b => b.getAttribute('r:id'))).filter(Boolean);
    const pushImages = async (el) => {
      for (const rid of imagesIn(el)) {
        const t = rels[rid]; if (!t) continue;
        const f = zip.file('word/' + t.replace(/^\.?\//, '').replace(/^\/word\//, '')); if (!f) continue;
        const bytes = await f.async('uint8array');
        const ext = (t.split('.').pop() || 'png').toLowerCase();
        if (/emf|wmf/.test(ext)) { log && log('  an image in ' + name + ' is in a Windows-only format (EMF/WMF) and is skipped'); continue; }
        let c; try { c = await canvasOf(blobUrl(bytes, 'image/' + (ext === 'jpg' ? 'jpeg' : ext))); } catch (e) { continue; }
        const img = toImg(c);
        if (window.NO_SIGS) { if (c.width * c.height > 350000 && !Sig.looksLikeSignature(img)) blocks.push(...await pageBlocks(c, name + ' (image)', null, log)); continue; }
        if (c.width * c.height > 350000 && !Sig.looksLikeSignature(img)) {   // a screenshot pasted into Word, or a phone photo of one signature
          const nPage = PAGES.length, got = await pageBlocks(c, name + ' (image)', null, log);
          const words = got.filter(b => b.type === 'text').map(b => b.text).join(' ').match(/[A-Za-z]{3,}/g) || [];
          if (words.length >= 4 || got.some(b => b.type === 'image')) blocks.push(...got);
          else { const id = addSig(nPage, PAGES[nPage].canvas, { x: 0, y: 0, w: PAGES[nPage].canvas.width, h: PAGES[nPage].canvas.height, photo: true }); if (id) blocks.push({ type: 'image', id }); }
        }
        else { const page = PAGES.length; PAGES.push({ canvas: c, name: name + ' (signature image)' }); const id = addSigImage(img, page, { x: 0, y: 0, w: c.width, h: c.height }); if (id) blocks.push({ type: 'image', id }); }
      }
    };
    for (let n = body.firstChild; n; n = n.nextSibling) {
      if (n.nodeType !== 1) continue;
      if (n.tagName === 'w:p') { const t = textOf(n); if (t) blocks.push({ type: 'text', text: t }); await pushImages(n); }
      else if (n.tagName === 'w:tbl') {
        blocks.push({ type: 'break' });
        const rows = [...n.getElementsByTagName('w:tr')], cellsOf = tr => [...tr.childNodes].filter(c => c.nodeType === 1 && c.tagName === 'w:tc');
        // a table with a heading row (S. No | Name | Address | Signature): one person per row
        const head = rows.length > 1 ? cellsOf(rows[0]).map(textOf) : [];
        const col = re => head.findIndex(h => re.test(h));
        const cN = col(/^\s*(full\s*)?name|name of/i), cA = col(/address|affiliation|designation|institut|details/i);
        if (cN >= 0 && cA >= 0) {
          for (const tr of rows.slice(1)) {
            const cells = cellsOf(tr), name = cells[cN] ? textOf(cells[cN]) : '';
            if (!name) continue;
            blocks.push({ type: 'text', text: name.replace(/\n+/g, ' ') });
            cells.forEach((c, k) => { if (k !== cN && k === cA) { const t = textOf(c); if (t) blocks.push({ type: 'text', text: t }); } });
            cells.forEach((c, k) => { if (k !== cN && k !== cA && !/^\s*\d*[.)]?\s*$/.test(textOf(c)) && !/s\.?\s*no/i.test(head[k] || '') && !/sign/i.test(head[k] || '')) { const t = textOf(c); if (t) blocks.push({ type: 'text', text: t }); } });
            for (const c of cells) await pushImages(c);
            blocks.push({ type: 'break' });
          }
          continue;
        }
        for (const tr of rows) {
          const cells = [...tr.childNodes].filter(c => c.nodeType === 1 && c.tagName === 'w:tc');
          const texts = cells.map(textOf).filter(Boolean);
          const uniq = texts.filter((t, i) => texts.indexOf(t) === i);
          if (uniq.length >= 2 && uniq[0].length < 60) blocks.push({ type: 'text', text: uniq[0].replace(/^\s*[A-Z]\.\s+/, '').replace(/[:\-–\s]+$/, '') + ': ' + uniq.slice(1).join(', ') });
          else if (uniq.length) blocks.push({ type: 'text', text: uniq.join('\n') });
          for (const c of cells) await pushImages(c);
        }
        blocks.push({ type: 'break' });
      }
    }
    return blocks;
  }

  // ---------- PDF ----------
  async function readPdf(buf, name, log) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = window.__EMB ? window.__EMB.pdf : new URL('../vendor/pdf.worker.min.js', location.href).href;
    const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
    const blocks = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const tc0 = await page.getTextContent();
      const hasText = tc0.items.map(i => i.str).join('').replace(/\s/g, '').length > 40;
      // pages that are only pictures (screenshots, scans): read the pictures themselves at full quality
      if (!hasText) {
        const imgs = await pageImages(page);
        if (imgs.length) { for (let k = 0; k < imgs.length; k++) blocks.push(...await pageBlocks(imgs[k], `${name} page ${p}` + (imgs.length > 1 ? ` picture ${k + 1}` : ''), null, log)); continue; }
      }
      const vp = page.getViewport({ scale: hasText ? 2 : 3 });
      const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: x, viewport: vp }).promise;
      // text lines with positions
      const tc = tc0;
      const rows = [];
      for (const it of tc.items) {
        if (!it.str || !it.str.trim()) { if (it.hasEOL && rows.length) rows[rows.length - 1].eol = true; continue; }
        const [, , , , e, f] = pdfjsLib.Util.transform(vp.transform, it.transform);
        const sc = vp.scale, hgt = Math.hypot(it.transform[2], it.transform[3]) * sc, wd = it.width * sc;
        const y = f - hgt;
        let row = rows.find(r => Math.abs(r.y - y) < hgt * 0.5);
        if (!row) { row = { y, y1: f, x: e, x1: e + wd, parts: [] }; rows.push(row); }
        row.parts.push({ x: e, x1: e + wd, s: it.str, hg: hgt }); row.x = Math.min(row.x, e); row.x1 = Math.max(row.x1, e + wd);
      }
      rows.sort((a, b) => a.y - b.y);
      const joinParts = ps => { ps.sort((a, b) => a.x - b.x); let t = '', end = -1e9; for (const q of ps) { const gap = q.x - end; t += (t && gap > q.hg * 0.18 && !/\s$/.test(t) && !/^\s/.test(q.s)) ? ' ' + q.s : q.s; end = Math.max(end, q.x1); } return t; };
      const lines = rows.map(r => ({ text: joinParts(r.parts).replace(/\s+/g, ' ').trim(), x: r.x, y: r.y, x1: r.x1, y1: r.y1 }));
      blocks.push(...await pageBlocks(c, `${name} page ${p}`, lines, log));
    }
    return blocks;
  }

  // the pictures drawn on a PDF page, as canvases, top to bottom
  async function pageImages(page) {
    const ops = await page.getOperatorList(), O = pdfjsLib.OPS, out = [];
    let ctm = [1, 0, 0, 1, 0, 0]; const stack = [];
    const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i], args = ops.argsArray[i];
      if (fn === O.save) stack.push(ctm.slice()); else if (fn === O.restore) ctm = stack.pop() || ctm; else if (fn === O.transform) ctm = mul(ctm, args);
      else if (fn === O.paintImageXObject || fn === O.paintJpegXObject) {
        const id = args[0];
        const obj = await new Promise(res => { try { (id.startsWith('g_') ? page.commonObjs : page.objs).get(id, res); } catch (e) { res(null); } });
        if (!obj || obj.width < 80 || obj.height < 40) continue;
        const c = document.createElement('canvas'); c.width = obj.width; c.height = obj.height; const x = c.getContext('2d');
        if (obj.bitmap) x.drawImage(obj.bitmap, 0, 0);
        else if (obj.data) {
          const n = obj.width * obj.height, d = obj.data, rgba = new Uint8ClampedArray(n * 4);
          const k = d.length / n;
          for (let j = 0; j < n; j++) { if (k >= 3) { rgba[j * 4] = d[j * k]; rgba[j * 4 + 1] = d[j * k + 1]; rgba[j * 4 + 2] = d[j * k + 2]; } else { const v = d[j]; rgba[j * 4] = rgba[j * 4 + 1] = rgba[j * 4 + 2] = v; } rgba[j * 4 + 3] = 255; }
          x.putImageData(new ImageData(rgba, obj.width, obj.height), 0, 0);
        } else continue;
        out.push({ c, top: -(ctm[5] + ctm[3]) });
      }
    }
    out.sort((a, b) => a.top - b.top);
    return out.map(o => o.c);
  }

  async function readFile(file, log) {
    const name = file.name, buf = new Uint8Array(await file.arrayBuffer());
    if (/\.docx$/i.test(name)) return readDocx(buf, name, log);
    if (/\.pdf$/i.test(name)) return readPdf(buf, name, log);
    if (/\.(png|jpe?g|webp|bmp|gif)$/i.test(name)) return pageBlocks(await canvasOf(blobUrl(buf, file.type || 'image/png'), 2400), name, null, log);
    if (/\.(txt|csv)$/i.test(name)) return [{ type: 'text', text: new TextDecoder().decode(buf) }];
    if (/\.(doc|rtf|odt)$/i.test(name)) { log && log('  ' + name + ': old Word format — ChatGPT will read it.'); return []; }
    throw new Error(name + ': this file type is not supported');
  }

  // manual crop: a box on a stored page → new cleaned signature
  function cropSig(page, box) { const P = PAGES[page]; return P ? addSig(page, P.canvas, box) : null; }
  async function sigFromFile(file) { const c = await canvasOf(URL.createObjectURL(file), 2000); const page = PAGES.length; PAGES.push({ canvas: c, name: file.name }); return addSigImage(toImg(c), page, { x: 0, y: 0, w: c.width, h: c.height }); }
  function reset() { PAGES.length = 0; for (const k in SIGS) delete SIGS[k]; }

  window.Readers = { ocr, readFile, PAGES, SIGS, cropSig, sigFromFile, reset, imgToCanvas };
})();
