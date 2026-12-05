// Fills the Design Disclosure (preliminary information) form from the template: applicants, article name,
// the 4-part description, the 7 views and the signature sheet. Runs in the app page (JSZip + DOMParser).
(function (root) {
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const text = p => [...p.getElementsByTagNameNS(W, 't')].map(t => t.textContent).join('');
  const b64bytes = b64 => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
  const pngSize = u => ({ w: (u[16] << 24 | u[17] << 16 | u[18] << 8 | u[19]) >>> 0, h: (u[20] << 24 | u[21] << 16 | u[22] << 8 | u[23]) >>> 0 });

  async function fill({ template, applicants, article, sections, views, sig, email, phone }) {
    // template: ArrayBuffer; applicants: [line]; sections: {desc, purpose, func, adv}; views: [png b64] x7; sig: png b64
    const zip = await JSZip.loadAsync(template);
    const xml = await zip.file('word/document.xml').async('string');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const paras = () => [...doc.getElementsByTagNameNS(W, 'p')];
    const find = re => paras().find(p => re.test(text(p).trim()));
    const cellOf = p => { let n = p; while (n && n.localName !== 'tc') n = n.parentNode; return n; };
    const nextCell = tc => { let n = tc && tc.nextSibling; while (n && n.localName !== 'tc') n = n.nextSibling; return n; };
    const frag = s => { const d = new DOMParser().parseFromString(`<x xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">${s}</x>`, 'application/xml'); return [...d.documentElement.childNodes].map(n => doc.importNode(n, true)); };
    const run = (t, bold) => `<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/>${bold ? '<w:b/>' : ''}<w:sz w:val="22"/></w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
    const para = (t, o = {}) => `<w:p><w:pPr>${o.jc ? `<w:jc w:val="${o.jc}"/>` : ''}<w:spacing w:after="80"/></w:pPr>${run(t, o.bold)}</w:p>`;
    // put paragraphs into a cell, replacing its empty first paragraph
    const putIn = (tc, xmls) => {
      const ps = [...tc.childNodes].filter(n => n.localName === 'p');
      const first = ps.find(p => !text(p).trim());
      const nodes = frag(xmls.join(''));
      nodes.forEach(n => tc.insertBefore(n, first || null));
      ps.filter(p => !text(p).trim()).forEach(p => tc.removeChild(p));
      if (![...tc.childNodes].some(n => n.localName === 'p')) tc.appendChild(frag('<w:p/>')[0]);
    };
    // pictures
    let ct = await zip.file('[Content_Types].xml').async('string');
    if (!/Extension="png"/.test(ct)) { ct = ct.replace('<Types ', '<Types ').replace(/(<Types[^>]*>)/, '$1<Default Extension="png" ContentType="image/png"/>'); zip.file('[Content_Types].xml', ct); }
    let rels = await zip.file('word/_rels/document.xml.rels').async('string'), nImg = 0;
    const picture = (b64, maxWin, maxHin) => {
      const u = b64bytes(b64), { w, h } = pngSize(u), k = Math.min(maxWin * 914400 / w, maxHin * 914400 / h);
      const cx = Math.round(w * k), cy = Math.round(h * k), id = ++nImg, rid = 'rIdDfs' + id;
      zip.file(`word/media/dfs${id}.png`, u);
      rels = rels.replace('</Relationships>', `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/dfs${id}.png"/></Relationships>`);
      return `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${900 + id}" name="Picture ${id}"/>` +
        `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${900 + id}" name="dfs${id}.png"/><pic:cNvPicPr/></pic:nvPicPr>` +
        `<pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    };
    // applicants
    const ap = find(/^Full name and address of the applicant/i);
    if (ap) putIn(nextCell(cellOf(ap)), applicants.map(t => para(t, { jc: 'both' })));
    const addAfter = (re, t) => { const p = find(re); if (!p || !t) return; p.appendChild(frag(`<w:r><w:rPr><w:bCs/></w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`)[0]); };
    addAfter(/^Email:/i, email); addAfter(/^Cell Phone No/i, phone);
    const ti = find(/^Name \/ Title or Description of the article/i);
    if (ti) putIn(nextCell(cellOf(ti)), [para(article, { bold: true })]);
    // description: text under each subheading (subheadings kept)
    const heads = [[/^Description of Article\s*:?$/i, 'desc'], [/^Purpose\/Use of Article\s*:?$/i, 'purpose'], [/^Functionality\s*:?$/i, 'func'], [/^Advantages\s*:?$/i, 'adv']];
    // "Description of Article: text…" in one justified paragraph (heading bold), like the rest of the form
    const label = { desc: 'Description of Article:', purpose: 'Purpose/Use of Article:', func: 'Functionality:', adv: 'Advantages:' };
    for (const [re, k] of heads) {
      const h = find(re); if (!h) continue;
      const nodes = frag(`<w:p><w:pPr><w:jc w:val="both"/><w:spacing w:before="60" w:after="100" w:line="264" w:lineRule="auto"/></w:pPr>${run(label[k] + ' ', true)}${run(sections[k] || '')}</w:p>`);
      nodes.forEach(n => h.parentNode.insertBefore(n, h));
      h.parentNode.removeChild(h);
    }
    // views
    const labels = [/^Perspective view/i, /^Front view/i, /^Rear\/Back View/i, /^Right Side View/i, /^Left Side View/i, /^Top View/i, /^Bottom View/i];
    labels.forEach((re, i) => { const l = find(re); if (l && views[i]) putIn(nextCell(cellOf(l)), [picture(views[i], 4.9, 2.6)]); });
    // signatures
    const sg = find(/^Sign of Applicants/i);
    if (sg && sig) { const nodes = frag(picture(sig, 7.2, 2.2)); let at = sg.nextSibling; nodes.forEach(n => sg.parentNode.insertBefore(n, at)); }
    zip.file('word/_rels/document.xml.rels', rels);
    zip.file('word/document.xml', new XMLSerializer().serializeToString(doc));
    return zip.generateAsync({ type: 'base64' });
  }
  // ChatGPT's answer → the 4 parts
  function sectionsFrom(t) {
    const s = String(t || '').replace(/\*\*/g, '').replace(/^#+\s*/gm, '');
    const keys = [['desc', /Description\s+of\s+(?:the\s+)?Article\s*:?/i], ['purpose', /Purpose\s*\/\s*Use of (?:the )?Article\s*:?/i], ['func', /Functionality\s*:?/i], ['adv', /Advantages\s*:?/i]];
    const pos = keys.map(([k, re]) => { const m = re.exec(s); return m ? { k, i: m.index, e: m.index + m[0].length } : null; }).filter(Boolean).sort((a, b) => a.i - b.i);
    const out = {};
    pos.forEach((p, j) => { out[p.k] = s.slice(p.e, j + 1 < pos.length ? pos[j + 1].i : s.length).replace(/\s+/g, ' ').replace(/^[:\-–\s]+/, '').trim(); });
    // no "Description of Article" heading: the text before the first heading is the description
    if (!out.desc && pos.length) { const pre = s.slice(0, pos[0].i).replace(/^.*(?:title|design description)[^\n]*\n/i, '').replace(/^Description\s*:?/i, '').replace(/\s+/g, ' ').trim(); if (pre.split(' ').length > 12) out.desc = pre; }
    Object.keys(out).forEach(k => { if (!out[k]) delete out[k]; });
    return out;
  }
  root.Disclosure = { fill, sectionsFrom };
})(typeof window !== 'undefined' ? window : globalThis);
