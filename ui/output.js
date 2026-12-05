// Signature sheet (one image: signatures in a grid, bold names below) and the .docx.
(function () {
  function wrap(ctx, text, maxW) {
    const words = text.split(/\s+/), lines = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur); return lines;
  }
  // people: [{ name, sigImg (ImageData-like) }]
  function sheet(people) {
    const n = people.length, cols = n <= 4 ? n : n <= 8 ? 4 : n <= 12 ? 6 : 6;
    const rows = Math.ceil(n / cols);
    const cw = 420, sigH = 240, nameH = 100, gap = 30, W = cols * cw;
    const H = rows * (sigH + nameH + gap) + gap;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
    x.textAlign = 'center'; x.textBaseline = 'top'; x.fillStyle = '#000';
    people.forEach((p, i) => {
      const r = Math.floor(i / cols), col = i % cols;
      // centre a shorter last row
      const inRow = r === rows - 1 ? n - r * cols : cols, off = (cols - inRow) * cw / 2;
      const X = off + col * cw, Y = gap + r * (sigH + nameH + gap);
      if (p.sigImg) {
        const s = Readers.imgToCanvas(p.sigImg);
        const k = Math.min((cw * 0.92) / s.width, sigH / s.height, 3);
        const w = s.width * k, h = s.height * k;
        x.imageSmoothingQuality = 'high';
        x.drawImage(s, X + (cw - w) / 2, Y + (sigH - h) / 2 + Math.min(0, (sigH - h) / 2 - 0), w, h);
      }
      x.font = 'bold 32px Arial, "Segoe UI", sans-serif';
      const ls = wrap(x, p.name, cw - 24).slice(0, 3);
      ls.forEach((l, k) => x.fillText(l, X + cw / 2, Y + sigH + 14 + k * 36));
    });
    return c;
  }
  const b64 = c => c.toDataURL('image/png').split(',')[1];
  const bytes = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };

  async function sheetDocx(people, title) {
    const D = window.docx, c = sheet(people), W = 640;
    const kids = [];
    if (title) kids.push(new D.Paragraph({ alignment: D.AlignmentType.CENTER, spacing: { after: 240 }, children: [new D.TextRun({ text: title, bold: true, font: 'Times New Roman', size: 26 })] }));
    kids.push(new D.Paragraph({ alignment: D.AlignmentType.CENTER, children: [new D.ImageRun({ data: bytes(b64(c)), transformation: { width: W, height: Math.round(c.height * W / c.width) } })] }));
    return D.Packer.toBase64String(new D.Document({ sections: [{ properties: { page: { margin: { top: 1134, bottom: 1134, left: 900, right: 900 } } }, children: kids }] }));
  }
  async function docxFile(lines, people) {
    const D = window.docx;
    const kids = lines.map((t, i) => new D.Paragraph({
      alignment: D.AlignmentType.JUSTIFIED, spacing: { after: 160, line: 300 },
      indent: { left: 360, hanging: 360 },
      children: [new D.TextRun({ text: `${i + 1}.\t${t}`, font: 'Times New Roman', size: 24 })],
      tabStops: [{ type: D.TabStopType.LEFT, position: 360 }],
    }));
    if (people.some(p => p.sigImg)) {
      const c = sheet(people);
      const maxW = 600;                    // points across the text width (A4 with 1" margins ≈ 451pt; docx uses px at 96dpi → 600px)
      const k = Math.min(1, maxW / c.width * 1);
      kids.push(new D.Paragraph({ spacing: { before: 360 }, children: [] }));
      kids.push(new D.Paragraph({ alignment: D.AlignmentType.CENTER, children: [new D.ImageRun({ data: bytes(b64(c)), transformation: { width: Math.round(c.width * (maxW / c.width)), height: Math.round(c.height * (maxW / c.width)) } })] }));
    }
    const doc = new D.Document({ sections: [{ properties: { page: { margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } }, children: kids }] });
    return D.Packer.toBase64String(doc);
  }
  window.Output = { sheet, docxFile, sheetDocx };
})();
