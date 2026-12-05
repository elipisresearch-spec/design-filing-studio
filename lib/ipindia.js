// Runs the resumable Form-1 filler inside the user's logged-in IP India session.
const FILL = require('./ipindia-fill');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const FORM_FIELD = 'ctl00_ctl00_ContentPlaceHolder1_ContentPlaceHolder2_ddlIDCClass';
const NEW_APP = "ctl00$ctl00$ContentPlaceHolder1$FilingPane_content$LnkPat1";

class IPIndia {
  constructor(wc, log) { this.wc = wc; this.log = log || (() => {}); }

  ev(js) { return this.wc.executeJavaScript(js, true).catch(() => null); }

  async onForm() { return !!(await this.ev(`!!document.getElementById('${FORM_FIELD}')`)); }
  async loggedIn() { return !!(await this.ev(`!!document.querySelector("a[href*='LnkLogout']")`)); }

  async fill(data, onWait) {
    if (!/ipindia\.gov\.in/.test(this.wc.getURL())) { await this.wc.loadURL('https://online.ipindia.gov.in/eDesign/'); await sleep(3000); }
    let warned = false;
    while (!(await this.loggedIn())) {
      if (!warned) { onWait && onWait(); warned = true; }
      await sleep(2000);
    }
    this.log('IP India: logged in');
    if (!(await this.onForm())) {
      this.log('Opening New Application (Form-1)…');
      await this.ev(`__doPostBack('${NEW_APP}','')`);
      for (let i = 0; i < 40 && !(await this.onForm()); i++) await sleep(500);
      if (!(await this.onForm())) throw new Error('Could not open Form-1. Open "New Application" yourself and press the button again.');
    }

    // re-inject after every page reload; the script resumes from sessionStorage
    const inject = () => this.ev(FILL);
    this.wc.on('did-finish-load', inject);
    try {
      await inject();
      await this.ev(`window.__dfaStart(${JSON.stringify(data)}); true`);
      let shown = 0;
      const t0 = Date.now();
      for (;;) {
        await sleep(1500);
        const s = await this.ev(`window.__dfaStatus && window.__dfaStatus()`);
        if (!s) { if (Date.now() - t0 > 8 * 60000) throw new Error('Form-1 timed out'); continue; }
        for (; shown < s.log.length; shown++) this.log(s.log[shown]);
        if (s.state === 'done') return s;
        if (s.state === 'error') throw new Error(s.log[s.log.length - 1].replace(/^ERROR:\s*/, ''));
        if (Date.now() - t0 > 8 * 60000) throw new Error('Form-1 timed out');
      }
    } finally { this.wc.removeListener('did-finish-load', inject); }
  }
}

module.exports = { IPIndia };
