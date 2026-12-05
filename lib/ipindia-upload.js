// Uploads the signed Form-1, the signed Representation sheet and the Design Disclosure to a DRAFTED Form-1 on IP India.
// Path on the portal: Form History > Drafted Forms > select the draft > Upload. It never signs, pays or submits.
const sleep = ms => new Promise(r => setTimeout(r, ms));
const LIST = 'https://online.ipindia.gov.in/eDesign/DraftedForm/ListofDraftedForm';
const P = 'ctl00_ctl00_ContentPlaceHolder1_ContentPlaceHolder2_';
class IPUpload {
  constructor(wc, log) { this.wc = wc; this.log = log || (() => {}); }
  ev(js) { return this.wc.executeJavaScript(js, true).catch(() => null); }
  async loggedIn() { return !!(await this.ev(`!!document.querySelector("a[href*='LnkLogout']")`)); }
  async wait(fn, ms = 20000) { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(400); } return false; }
  onUpload() { return /UploadDocumentNew/i.test(this.wc.getURL()); }
  async cdp(m, p) { try { this.wc.debugger.attach('1.3'); } catch (e) { } return this.wc.debugger.sendCommand(m, p || {}); }
  // put a file into <input type=file id=...> (real file from disk, via the browser's debugging channel)
  async setFile(id, file) {
    const d = await this.cdp('DOM.getDocument', { depth: 0 });
    const q = await this.cdp('DOM.querySelector', { nodeId: d.root.nodeId, selector: '#' + P + id });
    if (!q.nodeId) throw new Error('Upload box not found: ' + id);
    await this.cdp('DOM.setFileInputFiles', { nodeId: q.nodeId, files: [file] });
  }
  async openUpload(onWait) {
    if (this.onUpload() && await this.loggedIn()) return;
    if (!/ipindia\.gov\.in/.test(this.wc.getURL())) { await this.wc.loadURL('https://online.ipindia.gov.in/eDesign/'); await sleep(3000); }
    let warned = false;
    while (!(await this.loggedIn())) { if (!warned) { onWait && onWait(); warned = true; } await sleep(2000); }
    if (this.onUpload()) return;
    await this.wc.loadURL(LIST); await sleep(2500);
    const n = await this.ev(`[...document.querySelectorAll('tr')].filter(r => /TEMP\\/D/.test(r.innerText) && r.getAttribute('onclick')).length`);
    if (!n) throw new Error('There is no drafted Form-1 on this IP India login. Fill and Save Form-1 first.');
    if (n === 1) {
      this.log('Drafted Forms: selecting the draft…');
      await this.ev(`(() => { const r = [...document.querySelectorAll('tr')].find(r => /TEMP\\/D/.test(r.innerText) && r.getAttribute('onclick')); r.click(); })()`);
      await sleep(1500);
      await this.ev(`(() => { const a = [...document.querySelectorAll('a,input')].find(a => /^upload$/i.test((a.innerText || a.value || '').trim())); a && a.click(); })()`);
    } else this.log(`There are ${n} drafts. Click the right one and then "Upload" in the panel; the app continues from there.`);
    if (!(await this.wait(() => this.onUpload(), n === 1 ? 20000 : 600000))) throw new Error('The Upload page did not open.');
    await sleep(1500);
  }
  rows(prefix, btn) { return this.ev(`[...document.querySelectorAll('input[type=file][id*="${prefix}"]')].map(e => e.id.replace('${P}', ''))`); }
  async press(id) {
    await this.ev(`document.getElementById('${P}${id}').click()`); await sleep(1500);
    await this.wait(async () => !!(await this.ev(`!!document.querySelector('input[type=file]')`)), 30000); await sleep(800);
  }
  async uploaded() { return (await this.ev(`(() => { const t = [...document.querySelectorAll('table')].find(t => /Uploaded\\s*Documents/i.test(t.innerText) && t.innerText.length < 3000); return document.body.innerText.split(/Uploaded\\s*Documents/i).pop().slice(0, 1500); })()`)) || ''; }
  async run({ form1, rep, disc }, onWait) {
    await this.openUpload(onWait);
    const jobs = [];
    const done = [];
    // Representation sheet: one box per article (the same file goes in each), Form-1: one box per article, Design Disclosure: "OTHER DOCUMENTS"
    for (const [what, file, key, btn] of [['Representation sheet', rep, 'FileUploadre', 'btnuploadre'], ['Form-1', form1, 'FileUploadform1', 'btnuploadform1']]) {
      if (!file) { this.log(what + ': no file chosen, skipped.'); continue; }
      const ids = await this.rows(key);
      if (!ids.length) { this.log(what + ': upload box not found on this page.'); continue; }
      for (const id of ids) {
        this.log(`${what}: uploading ${require('path').basename(file)}…`);
        await this.setFile(id, file); await this.press(id.replace(key, btn));
        done.push(what);
      }
    }
    if (disc) {
      const ids = await this.rows('FileUploadcommon');
      const row = await this.ev(`(() => { const out = []; document.querySelectorAll('input[type=file][id*="FileUploadcommon"]').forEach(e => { const tr = e.closest('tr'); out.push(e.id.replace('${P}', '') + '|' + (tr ? tr.innerText.slice(0, 40) : '')); }); return out; })()`) || [];
      const hit = row.find(x => /OTHER DOCUMENTS/i.test(x));
      if (!hit) this.log('Design Disclosure: the "OTHER DOCUMENTS" box was not found.');
      else { const id = hit.split('|')[0]; this.log('Design Disclosure: uploading ' + require('path').basename(disc) + ' under OTHER DOCUMENTS…'); await this.setFile(id, disc); await this.press(id.replace('FileUploadcommon', 'btnuploadcommon')); done.push('Design Disclosure'); }
    } else this.log('Design Disclosure: no file chosen, skipped.');
    const list = await this.uploaded();
    return { done, list: list.replace(/\s+/g, ' ').trim() };
  }
}
module.exports = IPUpload;
