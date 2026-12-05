// In-page, resumable filler for IP India e-Design Form-1.
// The portal reloads the whole page on many changes, so progress is kept in sessionStorage
// and this script must be injected again after every page load: it carries on where it stopped.
// It never ticks the declaration and never clicks Save: those stay with the applicant.
module.exports = String.raw`
(function () {
  if (window.__dfaLoaded) return;
  const KEY = '__dfaForm1';
  const P = 'ctl00_ctl00_ContentPlaceHolder1_ContentPlaceHolder2_';
  const g = id => document.getElementById(P + id);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const load = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (e) { return null; } };
  const save = s => sessionStorage.setItem(KEY, JSON.stringify(s));
  function log(s, m) { s.log.push(m); save(s); }
  function fire(e) { e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }
  async function need(id, ms = 15000) {
    const t = Date.now();
    while (Date.now() - t < ms) { const e = g(id); if (e) return e; await sleep(250); }
    throw new Error('Field not found on Form-1: ' + id);
  }
  const norm = t => String(t).toLowerCase().replace(/\band\b/g, '&').replace(/[^a-z&0-9]+/g, ' ').trim().replace(/odisha/, 'orissa').replace(/puducherry/, 'pondicherry').replace(/uttaranchal/, 'uttarakhand');
  function option(e, want) {
    const w = String(want).trim().toLowerCase();
    const nw = norm(want), byNorm = [...e.options].find(o => norm(o.text) === nw);
    if (byNorm && ![...e.options].some(o => o.value.toLowerCase() === w || o.text.trim().toLowerCase() === w)) return byNorm;
    return [...e.options].find(o => o.value.toLowerCase() === w) ||
           [...e.options].find(o => o.text.trim().toLowerCase() === w) ||
           [...e.options].find(o => o.text.trim().toLowerCase().startsWith(w));
  }

  // Each step: [kind, id, value]. kinds: text, pick (no reload), pickR (may reload), press (may reload), show (wait visible)
  function plan(d) {
    const s = [];
    const cls = String(d.subclass).slice(0, 2) + '-00';
    s.push(['pickR', 'ddlIDCClass', cls, 'Class ' + cls]);
    s.push(['pickR', 'ddlapptype', d.applicationType, 'Application type: ' + d.applicationType]);
    const [a1, ...rest] = d.applicants;
    s.push(['text', 'txtname', a1.name, '1st applicant: ' + a1.name]);
    s.push(['text', 'txtapplicantAddress', a1.address]);
    s.push(['pickR', 'ddlapplicantcountry', a1.country || 'India']);
    s.push(['text', 'txtname', a1.name]); s.push(['text', 'txtapplicantAddress', a1.address]);
    s.push(['pickR', 'ddlState', a1.state || 'Not Applicable']);
    s.push(['text', 'txtname', a1.name]); s.push(['text', 'txtapplicantAddress', a1.address]);
    s.push(['pickR', 'ddlCountry', a1.nationality || 'India']);
    for (const a of rest) {
      s.push(['press', 'btnAppApplicants', null, 'Adding applicant: ' + a.name]);
      s.push(['show', 'txtAppName']);
      s.push(['pick', 'ddl_ApplicantType', a.type || 'NP']);
      s.push(['text', 'txtAppName', a.name]);
      s.push(['pick', 'ddl_aNationality', a.nationality || 'India']);
      s.push(['text', 'txt_ApplicantAddress', a.address]);
      if (a.pin) s.push(['text', 'txt_PinCode', a.pin]);
      s.push(['pick', 'ddl_aCountry', a.country || 'India']);
      s.push(['pick', 'ddl_aState', a.state || 'Not Applicable']);
      s.push(['press', 'btnAdd']);
    }
    s.push(['press', 'btnAddarticles', null, 'Article: ' + d.article]);
    s.push(['show', 'Txtarticles']);
    s.push(['text', 'Txtarticles', d.article]);
    s.push(['pick', 'dsubclass', d.subclass]);
    s.push(['press', 'btnaddarticle']);
    s.push(['pickR', 'designapplicant_type', d.applicantType, 'Applicant type: ' + d.applicantType]);
    s.push(['text', 'txtaddressservice', d.addressForService, 'Contact details']);
    s.push(['text', 'txtEmail', d.email]); s.push(['text', 'txtConfirmEmail', d.email]);
    s.push(['text', 'txtMobile', d.mobile]); s.push(['text', 'txtConfirmMobile', d.mobile]);
    s.push(['done']);
    return s;
  }

  window.alert = function (m) { const st = load(); if (st && st.state === 'running') { st.log.push('Portal message: ' + m); save(st); } };
  window.__dfaStart = function (data) {
    save({ data, steps: plan(data), i: 0, log: ['Started'], state: 'running' });
    return window.__dfaResume();
  };
  window.__dfaStatus = function () { const s = load(); return s ? { i: s.i, n: s.steps.length, state: s.state, log: s.log } : null; };
  window.__dfaCancel = function () { sessionStorage.removeItem(KEY); };

  let running = false;
  window.__dfaResume = async function () {
    if (running) return 'already running';
    const s = load(); if (!s || s.state !== 'running') return 'idle';
    running = true;
    try {
      while (s.i < s.steps.length) {
        const [kind, id, val, note] = s.steps[s.i];
        if (note) log(s, note);
        if (kind === 'done') {
          s.i++; s.state = 'done';
          const fee = ((document.body.innerText.match(/Computed Fee:\s*([^\n]+)/) || [])[1] || '').trim();
          log(s, 'Form-1 filled. Computed fee: ' + (fee || 'see form') + '. Tick the declaration and click Save.');
          const c = g('chkTermCond'); if (c) c.scrollIntoView({ block: 'center' });
          save(s); return 'done';
        }
        const e = await need(id);
        if (kind === 'show') { for (let k = 0; k < 60 && e.offsetParent === null; k++) await sleep(250); s.i++; save(s); continue; }
        if (kind === 'text') { e.value = val == null ? '' : String(val); fire(e); s.i++; save(s); continue; }
        if (kind === 'pick' || kind === 'pickR') {
          const o = option(e, val); if (!o) throw new Error('Option "' + val + '" not available for ' + id);
          s.i++; save(s);                         // advance first: a reload resumes at the next step
          if (e.value !== o.value) { e.value = o.value; fire(e); if (kind === 'pickR') { await sleep(6000); } }
          continue;
        }
        if (kind === 'press') { s.i++; save(s); e.click(); await sleep(6000); continue; }
      }
    } catch (err) { s.state = 'error'; log(s, 'ERROR: ' + err.message); save(s); return 'error'; }
    finally { running = false; }
  };
  window.__dfaLoaded = true;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => window.__dfaResume());
  else window.__dfaResume();
})();`;
