// Representation sheets (.docx) in the DR29 format. With sigImage the applicants' signatures are placed under
// "Signature of the Applicant,"; without it that space is left blank.
(function (root) {
const NODE = typeof module !== 'undefined' && module.exports;
const { Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell,
  WidthType, AlignmentType, BorderStyle, PageBreak } = NODE ? require('./docx.cjs') : root.docx;

const VIEW_TITLES = ['PERSPECTIVE VIEW', 'FRONT VIEW', 'REAR VIEW', 'RIGHT SIDE VIEW', 'LEFT SIDE VIEW', 'TOP VIEW', 'BOTTOM VIEW'];

function ordinal(n) { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
function dateText(d = new Date()) {
  return `${ordinal(d.getDate())} day of ${d.toLocaleString('en-GB', { month: 'long' })} ${d.getFullYear()}`;
}

async function buildSheet({ article, applicants, views, date, sigImage, titles }) {
  // views: [{ buffer, width, height }] in VIEW_TITLES order
  const F = 'Times New Roman', SZ = 21, W = 10466;
  const run = (t, o = {}) => new TextRun({ text: t, font: F, size: SZ, ...o });
  const P = (children, o = {}) => new Paragraph({ children, spacing: { after: 80 }, ...o });
  const b = { style: BorderStyle.SINGLE, size: 6, color: '000000' };
  const borders = { top: b, bottom: b, left: b, right: b };
  const J = AlignmentType.JUSTIFIED, IND = { left: 5200 };
  const total = views.length, dated = date || dateText();
  const T = titles || VIEW_TITLES;
  // with signatures the view picture is a little smaller so each sheet still fits on one page
  const maxW = 500, maxH = sigImage ? 270 : 330;
  const out = [];
  views.forEach((v, i) => {
    const sc = Math.min(maxW / v.width, maxH / v.height);
    out.push(new Table({
      width: { size: W, type: WidthType.DXA }, columnWidths: [7966, 2500],
      rows: [new TableRow({ children: [
        new TableCell({ borders, width: { size: 7966, type: WidthType.DXA }, margins: { left: 100, right: 100, top: 60, bottom: 60 },
          children: [P([run('NAME OF THE APPLICANTS: ', { bold: true }), run(applicants.join(', '))], { spacing: { after: 0 } })] }),
        new TableCell({ borders, width: { size: 2500, type: WidthType.DXA }, margins: { left: 100, right: 100, top: 60, bottom: 60 },
          children: [P([run(`Total Sheets: ${total}`)], { alignment: AlignmentType.CENTER }),
            P([run(`Sheet No.${i + 1}`)], { alignment: AlignmentType.CENTER, spacing: { after: 0 } })] }),
      ] })],
    }));
    out.push(
      P([new ImageRun({ type: 'png', data: v.buffer, transformation: { width: Math.round(v.width * sc), height: Math.round(v.height * sc) } })],
        { alignment: AlignmentType.CENTER, spacing: { before: 200, after: 140 } }),
      P([run(T[i] || '', { bold: true, underline: {} })], { alignment: AlignmentType.CENTER, spacing: { after: 140 } }),
      P([run('The novelty resides in the shape & configuration of “'), run(article, { bold: true }), run('” as illustrated.')], { alignment: J }),
      P([run('No claim is made by virtue of this registration to any right to the exclusive use of the colour or colour combination appearing in the design.')], { alignment: J }),
      P([run('No claim is made by virtue of this registration in respect of any mechanical or other action of any mechanism whatever or in respect of any mode or principle of construction of the Article.')], { alignment: J }),
      P([run('No claim is made by virtue of this registration to any right to the exclusive use of the words, letters, numbers, trademarks, etc. appearing in the design.')], { alignment: J }),
      P([run(`Dated: ${dated}`)], { spacing: { after: 120 } }),
      P([run('For,')], { indent: IND }),
      ...applicants.map((n, k) => P([run(`${k + 1}.  ${n}`)], { indent: IND, spacing: { after: 20 } })),
      P([run('Signature of the Applicant,')], { indent: IND, spacing: { before: 120, after: sigImage ? 60 : 0 } }),
    );
    if (sigImage) {
      // the whole signature sheet, as wide as the page allows, not taller than about 175 px (about 4.6 cm)
      const s = Math.min(500 / sigImage.width, 175 / sigImage.height);
      out.push(P([new ImageRun({ type: 'png', data: sigImage.buffer, transformation: { width: Math.round(sigImage.width * s), height: Math.round(sigImage.height * s) } })],
        { alignment: AlignmentType.CENTER, spacing: { after: 0 } }));
    }
    if (i < total - 1) out.push(new Paragraph({ children: [new PageBreak()] }));
  });
  const doc = new Document({ sections: [{ properties: { page: { size: { width: 11906, height: 16838 },
    margin: { top: 720, bottom: 720, left: 720, right: 720 } } }, children: out }] });
  return NODE ? Packer.toBuffer(doc) : Packer.toBase64String(doc);
}

const api = { buildSheet, VIEW_TITLES, dateText };
if (NODE) module.exports = api; else root.Sheet = api;
})(typeof window !== 'undefined' ? window : globalThis);
