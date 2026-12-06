const $ = id => document.getElementById(id);
const HOST = window.host;
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
window.log = m => { const L = $('log'); L.textContent += (L.textContent ? '\n' : '') + m; L.scrollTop = 1e9; };
const VIEW_TITLES = ['Perspective', 'Front', 'Back', 'Right', 'Left', 'Top', 'Bottom'];

// ---------- prompts (the user's own first) ----------
const PROMPTS = {
  sig: 'Work as per your allowed policy. Generate image with signature (from file only) and name (Only name) below Make background white. All names in 2 lines so text is clearly visible. No numbers..Single row (more than 6 in 2 rows )..No attachments. Do as per your allowed policy.',
  v1: 'Increase the resolution, change bg to pure white. Remember these are different views of same object so structure for all and color for all should be streamlined. Keep distance between the views.',
  v2: 'Here is Part 2. Apply the same high-resolution enhancement, pure white background, shadow-free finish, consistent structure and colors with Part 1, and keep the spacing between views.',
};
// firmer prompts used only when the first answer is poor
const FIRM = {
  sig: n => `Take the ${n} signatures from the attached file only. Draw ONE image here in the chat (no file attachment, no download link): each signature on a pure white background (#FFFFFF), no shadows, and under each signature only that person's name in clear black text (2 lines if long). No numbers, no addresses, no designations, no borders. ${n > 6 ? 'Put them in 2 rows.' : 'Put all of them in a single row.'}`,
  views: (n, black) => `This picture shows ${n} separate views of ONE product${black ? ' on a black background' : ''}. Produce the same picture at higher resolution: keep every view in exactly the same position and size, keep clear space between the views, do not merge them, do not add or remove views. Do not change the shape, proportions or details. Make the colours and materials consistent across all views. Background pure white (#FFFFFF), no shadows, no floor, no text.`,
  one: 'This is one view of a product. Return the same view at higher resolution, same shape, same proportions, same details and colours. Background pure white (#FFFFFF), no shadow, no floor, no text, object centred.',
};
let P = { ...PROMPTS };
try { Object.assign(P, JSON.parse(localStorage.getItem('prompts') || '{}')); } catch (e) { }
['sig', 'v1', 'v2'].forEach(k => { const el = $({ sig: 'prSig', v1: 'prV1', v2: 'prV2' }[k]); el.value = P[k]; el.oninput = () => { P[k] = el.value; try { localStorage.setItem('prompts', JSON.stringify(P)); } catch (e) { } }; });
$('prReset').onclick = () => { P = { ...PROMPTS }; $('prSig').value = P.sig; $('prV1').value = P.v1; $('prV2').value = P.v2; try { localStorage.removeItem('prompts'); } catch (e) { } };

// ---------- tabs ----------
document.querySelectorAll('header .tab[data-p]').forEach(b => b.onclick = () => {
  document.querySelectorAll('header .tab[data-p]').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('section.pane').forEach(s => s.classList.toggle('on', s.id === b.dataset.p));
  if (b.dataset.p === 'p2') check2();
  if (b.dataset.p === 'pF') { web('ipindia'); }
  if (!window.Android) { if (b.dataset.p === 'p1') web(document.querySelector('input[name=vsrc]:checked').value === 'meshy' ? 'meshy' : 'chatgpt'); else if (b.dataset.p === 'p0') web('chatgpt'); else if (b.dataset.p === 'pS') web(''); }
});
function web(name) {
  document.querySelectorAll('#web .tab').forEach(x => x.classList.toggle('on', x.dataset.w === name));
  document.documentElement.style.setProperty('--lw', window.DEMO || (name && !window.Android && !HOST.isWeb) ? '44%' : '100%');
  HOST.site(name);
}
document.querySelectorAll('#web .tab').forEach(b => b.onclick = () => web(b.dataset.w));
document.querySelectorAll('a[data-l]').forEach(a => a.onclick = e => { e.preventDefault(); HOST.openLink(a.dataset.l); });
web(window.Android ? '' : 'welcome');

// ---------- settings ----------
let how = HOST.isWeb ? 'api' : 'site';
try { how = localStorage.getItem('how') || 'site'; } catch (e) { }
document.querySelectorAll('input[name=how]').forEach(r => { r.checked = r.value === how; r.onchange = () => { how = r.value; try { localStorage.setItem('how', how); } catch (e) { } }; });
async function showCfg() { const c = await HOST.cfgGet(); $('keyState').textContent = c.hasKey ? '(saved, ends …' + c.keyEnd + ')' : '(none saved)'; $('model').value = c.model; $('quality').value = c.quality; }
showCfg();
$('keySave').onclick = async () => { const k = $('key').value.trim(); await HOST.cfgSet({ ...(k ? { key: k } : {}), model: $('model').value, quality: $('quality').value }); $('key').value = ''; showCfg(); log('Settings saved.'); };
$('keyDel').onclick = async () => { await HOST.cfgSet({ key: '' }); showCfg(); log('Key removed.'); };
$('keyTest').onclick = async () => { log('Testing the key…'); const r = await HOST.aiTest(); log(r.ok ? 'Key works. Image models: ' + (r.imageModels.join(', ') || 'none listed') : 'Key problem: ' + r.error); };

// ---------- ChatGPT: one job (pictures + prompt) → pictures back ----------
// images: [{ name, url (data url) }]; returns array of data urls ([] when only text came back)
let STOP = false, BUSY = 0;
const busy = d => { BUSY = Math.max(0, BUSY + d); $('stopAll').hidden = !BUSY; if (!BUSY) STOP = false; };
$('stopAll').onclick = async () => { STOP = true; $('stopAll').textContent = 'Stopping…'; await HOST.stop(); log('Stopped. Nothing more is clicked on ChatGPT or Meshy.'); setTimeout(() => { $('stopAll').textContent = '■ Stop'; }, 3000); };
async function chatgpt(images, prompt, opts = {}) {
  if (STOP) throw new Error('Stopped by you.');
  busy(1);
  try { return await chatgpt0(images, prompt, opts); } finally { busy(-1); }
}
async function chatgpt0(images, prompt, { newChat = true, size } = {}) {
  if (how === 'api') {
    const r = await HOST.aiEdit({ prompt, images: images.map(i => Imaging.b64(i.url)), size });
    if (!r.ok) throw new Error(r.error);
    return { images: ['data:image/png;base64,' + r.b64], text: '' };
  }
  web('chatgpt');
  const r = await HOST.gptRun({ images: images.map(i => ({ name: i.name, b64: Imaging.b64(i.url), type: i.url.slice(5, i.url.indexOf(';')) })), prompt, newChat });
  if (window.Android) web('');
  if (!r.ok) throw new Error(r.error);
  return r;
}
// ChatGPT sometimes shows 2 pictures and asks which one is better: let the user pick
function pick(title, urls) {
  if (urls.length < 2) return Promise.resolve(urls[0] || null);
  return new Promise(res => {
    $('mT').textContent = title; $('mC').innerHTML = urls.map((u, i) => `<img src="${u}" data-i="${i}" title="Use this one">`).join('');
    $('modal').style.display = 'flex';
    const done = v => { $('modal').style.display = 'none'; res(v); };
    $('mC').querySelectorAll('img').forEach(im => im.onclick = () => done(urls[+im.dataset.i]));
    $('mX').onclick = () => done(urls[0]);
  });
}

// ================= STEP 0: applicants + signatures =================
let files0 = [], kept = [], people = [], sigUrl = null;
const kind = 'design';
const io = { fetchJSON: u => HOST.fetchJSON(u), googleText: q => HOST.googleText(q) };
function dropZone(zone, input, onFiles) {
  zone.onclick = () => input.click(); input.onchange = () => { onFiles([...input.files]); input.value = ''; };
  zone.ondragover = e => { e.preventDefault(); zone.classList.add('hot'); }; zone.ondragleave = () => zone.classList.remove('hot');
  zone.ondrop = e => { e.preventDefault(); zone.classList.remove('hot'); onFiles([...e.dataTransfer.files]); };
}
dropZone($('drop0'), $('file0'), f => { files0.push(...f); $('files0').textContent = files0.map(x => x.name).join(', '); });
// the article name is typed once at the start and used everywhere
const syncArt = (from, to) => { $(from).addEventListener('input', () => { $(to).value = $(from).value; }); };
syncArt('article0', 'article'); syncArt('article', 'article0');
$('clear0').onclick = () => { files0 = []; kept = []; people = []; sigUrl = null; Readers.reset(); $('files0').textContent = ''; $('paste0').value = ''; render0(); };
// one bracket only: "Name (Designation, Address, State – Pin)." — brackets inside the address become commas
const noInner = t => String(t || '').replace(/\s*\(([^()]*)\)/g, ', $1').replace(/,\s*,/g, ',').trim();
const lineOf = a => { const b = { ...a, gender: '', name: noInner(a.name), desig: noInner(a.desig), parts: (a.parts || []).map(noInner) }; return Parse.filingLine(b, kind).replace(/\.$/, '') + '.'; };
const missingOf = a => Parse.missing(a, kind);
$('read0').onclick = async () => {
  const text = $('paste0').value.trim();
  if (!files0.length && !text) return log('Choose the applicant file first (or paste the details).');
  if (!files0.length && (text.match(/\|/g) || []).length >= 3 && applyGptText(text)) { log(`Read ${people.length} applicant(s) from the pasted answer.`); if (people.length && kept.length && !sigUrl && sigWanted()) await makeSig(true); return; }
  if (files0.length) { kept = files0.slice(); people = []; sigUrl = null; $('sigImg').hidden = $('sigSave').hidden = true; }
  $('read0').disabled = true; $('read0').textContent = 'Reading…';
  try {
    Readers.reset(); const blocks = [];
    for (const f of files0) { log('Reading ' + f.name + '…'); try { blocks.push(...await Readers.readFile(f, log), { type: 'break' }); } catch (e) { log('  ' + e.message); } }
    if (text) blocks.push({ type: 'text', text });
    files0 = []; $('files0').textContent = '';
    people = Parse.parse(blocks).map(a => {
      const ids = (a.sigs || []).filter(id => Readers.SIGS[id]).sort((x, y) => Readers.SIGS[y].score - Readers.SIGS[x].score);
      return { ...a, sig: ids[0] || null, line: null };
    });
    log(`Found ${people.length} applicant(s), ${people.filter(p => p.sig).length} with a signature.`);
  } catch (e) { log('Error: ' + e.message); }
  $('read0').disabled = false; $('read0').textContent = 'Read applicants';
  render0();
  if (!people.length) log('The app could not find applicants in this file. You can try "Read with ChatGPT".');
  if (people.length && kept.length && !sigUrl && sigWanted()) await makeSig(true);
};
$('readGpt').onclick = async () => {
  if (files0.length) { kept = files0.slice(); files0 = []; $('files0').textContent = ''; }
  if (!kept.length) return log('Choose the applicant file first.');
  await readWithGpt(); if (people.length && !sigUrl && sigWanted()) await makeSig(true);
};
// the original files, as ChatGPT attachments
const MIME = { docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword', pdf: 'application/pdf', rtf: 'application/rtf', odt: 'application/vnd.oasis.opendocument.text', txt: 'text/plain' };
async function keptFiles() { return Promise.all(kept.map(async f => ({ name: f.name, url: 'data:' + (f.type || MIME[(f.name.split('.').pop() || '').toLowerCase()] || 'application/octet-stream') + ';base64,' + Imaging.b64(await fileUrl(f)) }))); }
const GPT_LIST = 'From the attached file, extract every applicant (author/inventor). Reply ONLY with one line per applicant in exactly this form, nothing else:\nNo. | Name with title | Designation (leave empty if not given) | Address (department, institution, city; without state and pincode) | State | Pincode';
function applyGptText(text) {
  const got = [];
  for (const line of String(text || '').split(/\n/)) {
    if (!/\|/.test(line) || /^[-:\s|]+$/.test(line)) continue;
    let c = line.split('|').map(x => x.replace(/\*\*/g, '').trim());
    if (c.length && c[0] === '' || /^\s*\d{1,3}[.)]?\s*$/.test(c[0])) c.shift();      // "1. |" or "| " before the name
    if (c.length && /^\s*\d{1,3}[.)]?\s*$/.test(c[0])) c.shift();
    if (c.length && c[c.length - 1] === '') c.pop();
    if (c.length < 4 || !/[A-Za-z]/.test(c[0]) || /^name/i.test(c[0])) continue;
    const pinCell = c.slice(3).find(x => /\b\d{3}\s?\d{3}\b/.test(x)) || '';
    const pin = pinCell.replace(/\D/g, '').slice(0, 6);
    const state = (c[3] && !/^\d/.test(c[3]) ? c[3] : '') || Parse.stateFromPin(pin);
    got.push({ name: c[0], desig: c[1] && !/^[-–—]?$|not given|n\/a/i.test(c[1]) ? c[1] : '', parts: (c[2] || '').split(/\s*,\s*/).filter(Boolean),
      state, pin, district: '', gender: '', sigs: [], sig: null });
  }
  if (!got.length) return 0;
  // keep signatures the app already found, in order
  got.forEach((a, i) => { if (people[i] && people[i].sig) a.sig = people[i].sig; });
  people = got; render0(); return got.length;
}
async function readWithGpt() {
  $('readGpt').disabled = true;
  try {
    let r = null, n = 0;
    for (let tries = 1; tries <= 3 && !n; tries++) {
      r = await chatgpt(await keptFiles(), GPT_LIST);
      n = applyGptText(r.text);
      // ChatGPT says it cannot see the file: the upload did not go through, so try again in a fresh chat
      if (!n && /attach|upload|no file|did(?: not|n't) (?:receive|see)|provide the file/i.test(String(r.text || '')) && tries < 3) { log('ChatGPT did not receive the file (try ' + tries + ' of 3). Sending it again…'); continue; }
      break;
    }
    if (n) log(`ChatGPT found ${n} applicant(s).`);
    else log('ChatGPT did not give a list: ' + String(r && r.text || '').slice(0, 200) + '\nYou can use "Read with weblink" (Gemini or another site) instead, or paste the details below.');
  } catch (e) { log('ChatGPT: ' + e.message); }
  $('readGpt').disabled = false;
}
// Read with weblink: any AI website on the right; the prompt is copied, the user attaches the file, pastes the answer back
$('readWeb').onclick = () => { $('webRow').hidden = !$('webRow').hidden; };
$('webSite').onchange = () => { if ($('webSite').value) $('webUrl').value = $('webSite').value; };
$('webGo').onclick = async () => {
  let u = $('webUrl').value.trim(); if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  if (!/^https:\/\//.test(u)) return log('Please type a link that starts with https://');
  if (files0.length) { kept = files0.slice(); files0 = []; $('files0').textContent = ''; }
  try { await navigator.clipboard.writeText(GPT_LIST); } catch (e) { $('paste0').value = ''; }
  await HOST.siteUrl('bgeraser', u); web('bgeraser');
  log('1) On the right page: attach the applicant file' + (kept.length ? ' (' + kept[0].name + ')' : '') + '. 2) Press Ctrl+V to paste the question (it is already copied) and send. 3) Copy the answer, paste it in the box “…or paste the details here”, and click Read applicants.');
};
function render0() {
  try { prefillContact(); } catch (e) { }
  $('list0').hidden = $('sig0').hidden = !people.length;
  $('people').innerHTML = people.map((a, i) => {
    const m = missingOf(a), s = a.sig && Readers.SIGS[a.sig];
    return `<div class="person ${m.length ? 'miss' : ''}"><div>
      <div class="row"><b>${i + 1}.</b><input type="text" data-i="${i}" data-f="name" value="${esc(a.name)}" style="max-width:260px"><input type="text" data-i="${i}" data-f="desig" placeholder="Designation (optional)" value="${esc(a.desig || '')}" style="max-width:220px"></div>
      <div class="row"><input type="text" data-i="${i}" data-f="addr" value="${esc(a.parts.join(', '))}" placeholder="Address"></div>
      <div class="row"><input type="text" data-i="${i}" data-f="state" value="${esc(a.state || '')}" placeholder="State" style="max-width:200px"><input type="text" data-i="${i}" data-f="pin" value="${esc(a.pin || '')}" placeholder="Pin" style="max-width:110px">
      ${m.length ? `<span class="bad">missing: ${m.join(', ')}</span> <button class="b" data-find="${i}">Find online</button>` : ''}</div></div>
      <div>${s ? `<img src="${s.origUrl}" title="signature from the file">` : '<span class="mut">no signature found</span>'}<div class="row"><button class="b" data-sig="${i}">Signature image…</button></div></div></div>`;
  }).join('');
  $('people').querySelectorAll('input[data-f]').forEach(el => el.onchange = () => {
    const a = people[+el.dataset.i], f = el.dataset.f, v = el.value.trim();
    if (f === 'addr') a.parts = v ? v.split(/\s*,\s*/).filter(Boolean) : []; else a[f] = v;
    if (f === 'pin' && !a.state) a.state = Parse.stateFromPin(v);
    render0();
  });
  $('people').querySelectorAll('[data-find]').forEach(b => b.onclick = () => findOnline(+b.dataset.find).then(render0));
  $('people').querySelectorAll('[data-sig]').forEach(b => b.onclick = () => pickFile('image/*').then(async f => { if (!f) return; const id = await Readers.sigFromFile(f); if (id) { people[+b.dataset.sig].sig = id; render0(); } else log('No pen strokes found in that picture.'); }));
  const miss = people.filter(a => missingOf(a).length).length;
  $('missRow').hidden = !miss; $('missTxt').textContent = miss + ' applicant(s) have something missing.';
  $('listOut').value = people.map((a, i) => (i + 1) + '. ' + lineOf(a)).join('\n');
  $('namesOut').value = people.map(a => a.name).join('\n');
}
async function findOnline(i) {
  const a = people[i]; log(`${i + 1}. ${a.name}: looking up…`);
  try { const { a: b, notes } = await Lookup.fill(io, a, kind, log); Object.assign(a, { parts: b.parts, pin: b.pin, state: b.state, district: b.district }); notes.forEach(n => log('  ' + n));
    const still = missingOf(a); log(still.length ? '  still missing: ' + still.join(', ') + '. Please type it in.' : '  done.'); } catch (e) { log('  lookup failed: ' + e.message); }
}
$('findAll').onclick = async () => { for (let i = 0; i < people.length; i++) if (missingOf(people[i]).length) await findOnline(i); render0(); };
$('copyNames').onclick = () => { HOST.copy($('namesOut').value); log('Names copied.'); };
$('copyList').onclick = () => { HOST.copy($('listOut').value); log('List copied.'); };
$('saveList').onclick = async () => { const lines = $('listOut').value.split('\n').map(s => s.trim()).filter(Boolean); const b = await Output.docxFile(lines, []); const p = await HOST.save('Applicants.docx', b); if (p) log('Saved ' + p); };
function pickFile(accept) { return new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => res(i.files[0] || null); i.click(); }); }
const fileUrl = f => new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });

// signatures → ChatGPT
const names = () => { const t = ($('namesOut').value || '').split('\n').map(x => x.trim()).filter(Boolean); return t.length === people.length ? t : people.map(a => a.name); };
function sigInputs() {
  return people.map((a, i) => { const s = a.sig && Readers.SIGS[a.sig]; return s ? { name: `${i + 1} ${a.name}.png`, url: s.origUrl } : null; }).filter(Boolean);
}
async function nonEmpty(url) { const c = await Imaging.toCanvas(url); return c.width > 100 && c.height > 60; }
try { const w = localStorage.getItem('sigWay'); $('sigWay').value = ['file', 'compose', 'composeApp'].includes(w) ? w : 'composeApp'; } catch (e) { }
$('sigWay').onchange = () => { try { localStorage.setItem('sigWay', $('sigWay').value); } catch (e) { } };
$('sigGo').onclick = () => makeSig();
$('sigForm1').onclick = () => { if (!sigUrl) return log('Make the signature sheet first.'); HOST.sigOpen({ type: 'design', sig: sigUrl }); };
// skipping: no signature sheet (the sheets "with signatures" are then not made)
const sigWanted = () => $('sigOn').checked;
try { $('sigOn').checked = localStorage.getItem('sigOn') !== '0'; } catch (e) { }
$('sigOn').onchange = () => { try { localStorage.setItem('sigOn', $('sigOn').checked ? '1' : '0'); } catch (e) { } };
$('sigSkip').onclick = async () => { $('sigOn').checked = false; $('sigOn').onchange(); if (BUSY) { STOP = true; await HOST.stop(); } sigUrl = null; $('sigImg').hidden = $('sigSave').hidden = true; log('Signatures skipped. Only the sheets without signatures will be made.'); };
async function makeSig(auto) {
  // started by itself (after reading names): never ChatGPT, only the app's own sheet
  const way0 = $('sigWay').value, way = auto && (way0 === 'file' || way0 === 'compose') ? 'composeApp' : way0;
  if (way === 'compose') return makeSigCompose();
  if (way === 'composeApp') return makeSigCompose(true);
  if (way === 'app') { await ensureCrops(); if (sigInputs().length) setSig(localSheet()); else log('No signatures found in the file.'); return; }
  const crops = sigInputs(), file = kept.length ? await keptFiles() : [];
  if (!file.length && !crops.length) return log('No signatures found. Add the applicant file, or add them with "Signature image…".');
  $('sigGo').disabled = true;
  const n = people.length, rows = n > 6 ? 'Put them in 2 rows.' : 'Put all of them in a single row.';
  const list = 'Names in order (only names, nothing else): ' + names().join('; ') + '. ' + rows + ' No attachments — draw the image here only.';
  const tries = [
    { ins: file.length ? file : crops, p: P.sig + '\n' + list },
    { ins: file.length ? file : crops, p: FIRM.sig(n) + '\n' + list },
    { ins: crops.length ? crops : file, p: FIRM.sig(n).replace('from the attached file only', 'from the attached pictures') + '\n' + list },
  ];
  let got = null;
  for (let t = 0; t < tries.length && !got; t++) {
    log(t ? `Signature sheet: trying again (${t + 1}/3)…` : 'Signature sheet: sending to ChatGPT…');
    try { const r = await chatgpt(tries[t].ins, tries[t].p); const u = await pick('ChatGPT made 2 pictures. Which one?', r.images || []);
      if (u && await nonEmpty(u)) got = await Imaging.whiteView(u); else log('  ChatGPT answered without a picture: ' + String(r.text || '').slice(0, 200)); }
    catch (e) { log('  ' + e.message); if (/log in|key|credit|stopped/i.test(e.message)) break; }
  }
  if (!got && crops.length) { log('ChatGPT did not make the sheet. Using the app\'s own clean signature sheet instead.'); got = localSheet(); }
  if (got) setSig(got);
  $('sigGo').disabled = false;
}
// signatures found by the app in the file (needed for the "line up" way and the app-only way)
async function ensureCrops() {
  if (sigInputs().length || !kept.length) return;
  Readers.reset(); const ids = [];
  for (const f of kept) { try { (await Readers.readFile(f, () => {})).forEach(b => { if (b.type === 'image' && Readers.SIGS[b.id]) ids.push(b.id); }); } catch (e) { } }
  if (ids.length >= people.length) people.forEach((a, i) => { a.sig = ids[i]; });
  else log(`The app found ${ids.length} signature(s) in the file for ${people.length} applicant(s). Add the missing ones with "Signature image…".`);
  render0();
}
// line up the original signatures with the names (like PowerPoint), then ChatGPT makes it clean
async function makeSigCompose(appOnly) {
  await ensureCrops();
  const list = people.map(a => ({ name: a.name, s: a.sig && Readers.SIGS[a.sig] })).filter(x => x.s);
  if (!list.length) return log('No signatures found. Add them with "Signature image…".');
  $('sigGo').disabled = true;
  const sheet = await composeSheet(list, true);
  let got = null;
  if (appOnly) { setSig(await Imaging.whiteView(sheet)); log('Signature sheet made by the app (white background, no shadow).'); $('sigGo').disabled = false; return; }
  try {
    log('Signature sheet: ChatGPT is cleaning the lined-up signatures…');
    let r = await chatgpt([{ name: 'signatures.png', url: sheet }], 'Make bg of image pure white. Increase resolution and No shadow');
    let u = await pick('Which one?', r.images || []);
    for (let k = 0; k < 2 && u && await notWhite(u); k++) {
      log('  the background is not pure white yet; asking again…');
      r = await chatgpt([], 'Background is not pure white. Make the whole background pure white (#FFFFFF), also behind every signature. No shadow. Keep the signatures and names the same.', { newChat: false });
      u = (await pick('Which one?', r.images || [])) || u;
    }
    if (u) got = await Imaging.whiteView(u); else log('  ChatGPT answered without a picture: ' + String(r.text || '').slice(0, 160));
  } catch (e) { log('  ' + e.message); }
  if (!got) { log('Using the lined-up sheet cleaned by the app.'); got = await Imaging.whiteView(sheet); }
  setSig(got); $('sigGo').disabled = false;
}
async function composeSheet(list, clean) {
  const rows = list.length > 6 ? 2 : 1, per = Math.ceil(list.length / rows), CW = 420, SH = 210, NH = 110;
  const c = document.createElement('canvas'); c.width = CW * per + 40; c.height = (SH + NH) * rows + 40;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < list.length; i++) {
    const r = Math.floor(i / per), col = i % per, X = 20 + col * CW, Y = 20 + r * (SH + NH);
    const im = await Imaging.trimmed(clean && list[i].s.url ? list[i].s.url : list[i].s.origUrl), k = Math.min((CW - 60) / im.width, (SH - 30) / im.height);
    x.drawImage(im, X + (CW - im.width * k) / 2, Y + (SH - im.height * k) / 2, im.width * k, im.height * k);
    // name in 2 lines, bold
    x.fillStyle = '#000'; x.font = 'bold 30px "Times New Roman", serif'; x.textAlign = 'center';
    const w = list[i].name.split(/\s+/), half = Math.ceil(w.length / 2), lines = w.length > 2 ? [w.slice(0, half).join(' '), w.slice(half).join(' ')] : [w.join(' ')];
    lines.forEach((t, j) => x.fillText(t, X + CW / 2, Y + SH + 38 + j * 36));
  }
  return c.toDataURL('image/png');
}
// any light-grey / tinted background left (e.g. a pink box behind one signature)?
async function notWhite(u) {
  const c = await Imaging.toCanvas(u), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let tint = 0, n = 0;
  for (let i = 0; i < d.length; i += 16) { const mn = Math.min(d[i], d[i + 1], d[i + 2]); if (mn > 200) { n++; if (mn < 246) tint++; } }
  return n && tint / n > 0.03;
}
function localSheet() { return Output.sheet(people.map(a => ({ name: a.name, sigImg: a.sig && Readers.SIGS[a.sig] ? Readers.SIGS[a.sig].img : null }))).toDataURL('image/png'); }
$('sigLocal').onclick = () => setSig(localSheet());
$('sigPick').onclick = async () => { const f = await pickFile('image/*'); if (f) setSig(await Imaging.whiteView(await fileUrl(f))); };

// paste a signature sheet picture (Ctrl+V, or the button): from ChatGPT, Gemini, any site or file
async function pasteSheet(blob) { const u = await fileUrl(blob); if (!(await nonEmpty(u))) return log('That picture is too small to be a signature sheet.'); setSig(await Imaging.whiteView(u)); log('Signature sheet pasted.'); }
$('sigPaste').onclick = async () => {
  try {
    for (const it of await navigator.clipboard.read()) for (const t of it.types) if (/^image\//.test(t)) return pasteSheet(await it.getType(t));
    log('There is no picture on the clipboard. Copy the picture first (right-click → Copy image).');
  } catch (e) { log('Could not read the clipboard. Click on this window and press Ctrl+V instead.'); }
};
document.addEventListener('paste', e => {
  const t = e.target; if (t && /^(TEXTAREA|INPUT)$/.test(t.tagName) && !(e.clipboardData.files || []).length) return;
  const f = [...(e.clipboardData?.files || [])].find(x => /^image\//.test(x.type)); if (!f) return;
  if ($('sig0').hidden || !document.getElementById('p0')?.classList.contains('on')) return;
  e.preventDefault(); pasteSheet(f);
});
$('sigGrab').onclick = async () => {
  const r = await HOST.gptLatest(); if (!r || !r.ok) return log('No picture found on the ChatGPT tab. Open the chat with the picture on the right (ChatGPT tab), then try again.');
  setSig(await Imaging.whiteView(r.url)); log('Took the latest picture from ChatGPT.');
};
function setSig(u) { sigUrl = u; $('sigImg').src = u; $('sigImg').hidden = $('sigSave').hidden = false; log('Signature sheet ready.'); }
$('sigSave').onclick = async () => { const p = await HOST.save('Signature sheet.png', Imaging.b64(sigUrl)); if (p) log('Saved ' + p); };

// ================= STEP 1: views =================
let V = []; // [{ orig, enh, use: 'enh'|'orig', bg (bgeraser) }]
let designPic = null;
document.querySelectorAll('input[name=vsrc]').forEach(r => r.onchange = () => { const m = document.querySelector('input[name=vsrc]:checked').value; if (!window.Android && m === 'meshy') web('meshy'); $('srcMeshy').hidden = m !== 'meshy'; $('srcFiles').hidden = m !== 'files'; });
$('mMode').onchange = () => { $('mPicRow').hidden = $('texL').hidden = $('mMode').value !== 'new'; };
$('mPick').onclick = async () => { const f = await pickFile('image/*'); if (f) { designPic = { name: f.name, type: f.type || 'image/png', b64: Imaging.b64(await fileUrl(f)) }; $('mPicName').textContent = f.name; } };
let meshyRunning = false;
$('mGo').onclick = async () => {
  if (meshyRunning) return log('Meshy is already working on a job. Wait for it, or press Stop.');
  const mode = $('mMode').value;
  if (mode === 'new' && !designPic) return log('Choose the design picture first.');
  web('meshy');
  const r = await HOST.meshyStart({ mode, texture: $('mTex').checked, ...(mode === 'new' ? { imageB64: designPic.b64, imageName: designPic.name, imageType: designPic.type } : {}) });
  if (!r.ok) return log(r.error);
  meshyRunning = true; busy(1);
  $('mGo').disabled = true; let seen = 0;
  for (; ;) {
    await sleep(2000); const s = await HOST.meshyStatus(); if (!s) continue;
    s.log.slice(seen).forEach(l => log('Meshy: ' + l)); seen = s.log.length;
    if (s.state === 'done') { const vs = []; for (let i = 0; i < 7; i++) vs.push(await HOST.meshyView(i)); setViews(vs.filter(Boolean)); break; }
    if (s.state === 'error') break;
  }
  $('mGo').disabled = false; meshyRunning = false; busy(-1);
};
dropZone($('drop1'), $('file1'), async f => { f = f.filter(x => /^image\//.test(x.type)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })); const u = []; for (const x of f.slice(0, 7)) u.push(await fileUrl(x)); setViews(u); });
function setViews(urls) { V = urls.map(u => ({ orig: u, enh: null, use: 'orig' })); if (V.length !== 7) log(`Got ${V.length} view(s); 7 are expected.`); else log('7 views ready.'); render1(); try { $('v1').scrollIntoView({ block: 'start' }); } catch (e) { } }
function render1() {
  $('v1').hidden = !V.length;
  $('vgridOrig').innerHTML = V.map((v, i) => `<div class="view"><div class="t">${i + 1}. ${VIEW_TITLES[i] || 'View'}</div><img src="${v.orig}"></div>`).join('');
  const clean = v => v.enh || ((v.use === 'owhite' || v.use === 'oblack') && v[v.use]) || null;
  $('vgrid').innerHTML = V.map((v, i) => `<div class="view"><div class="t">${i + 1}. ${VIEW_TITLES[i] || 'View'}</div>
    ${clean(v) ? `<img src="${clean(v)}">` : '<div class="mut" style="padding:40px 8px;text-align:center">Not cleaned yet.<br>Click “Enhance with ChatGPT” or “Redo”.</div>'}
    <div class="row"><select data-u="${i}"><option value="orig"${v.use === 'orig' ? ' selected' : ''}>Use the original (with background)</option><option value="owhite"${v.use === 'owhite' ? ' selected' : ''}>Original on white</option><option value="oblack"${v.use === 'oblack' ? ' selected' : ''}>Original on black</option>${v.enh ? `<option value="enh"${v.use === 'enh' ? ' selected' : ''}>Use the clean ChatGPT view</option>` : ''}</select>
    <button class="b" data-redo="${i}" title="Make only this view clean with ChatGPT again">Redo</button><button class="b" data-bge="${i}" title="Clean this view on bgeraser.com">bg</button></div></div>`).join('');
  $('vgrid').querySelectorAll('[data-u]').forEach(s => s.onchange = async () => { await setUse(+s.dataset.u, s.value); render1(); });
  $('vgrid').querySelectorAll('[data-redo]').forEach(b => b.onclick = () => redoOne(+b.dataset.redo));
  $('vgrid').querySelectorAll('[data-bge]').forEach(b => b.onclick = () => toBgeraser(+b.dataset.bge));
}
const viewUrl = v => v.use === 'enh' && v.enh ? v.enh : (v.use === 'owhite' || v.use === 'oblack') && v[v.use] ? v[v.use] : v.orig;
async function setUse(i, u) { const v = V[i]; if ((u === 'owhite' || u === 'oblack') && !v[u]) { try { v[u] = await Imaging.onColour(v.orig, u === 'oblack'); } catch (e) { log('  ' + e.message); u = 'orig'; } } v.use = u; }
const finalView = async v => v.use === 'enh' && v.enh ? v.enh : (v.use === 'owhite' || v.use === 'oblack') && v[v.use] ? v[v.use] : await Imaging.whiteView(v.orig);

// one part (a slide of up to 4 views) → ChatGPT → split back. Returns true when every view came back cleanly.
const bgMode = () => $('slideBg').value;
async function enhancePart(idx, label, firstPrompt, sameChat, srcKey = 'orig') {
  const mode = srcKey === 'enh' ? 'white' : bgMode(), black = mode === 'black';
  const sl = await Imaging.slide(idx.map(i => V[i][srcKey]), 1920, 1080, mode);
  const img = [{ name: label + '.jpg', url: sl.jpeg }];
  const tries = [{ p: firstPrompt, newChat: !sameChat }, { p: FIRM.views(idx.length, black), newChat: true }, { p: FIRM.views(idx.length, black) + ' Important: exactly ' + idx.length + ' views, each in its own place.', newChat: true }];
  for (let t = 0; t < tries.length; t++) {
    log(`${label}: ${t ? 'trying again with a firmer prompt' : 'sending to ChatGPT'}…`);
    try {
      const r = await chatgpt(img, tries[t].p, { newChat: tries[t].newChat, size: '1536x864' });
      if (!r.images || !r.images.length) { log('  no picture back: ' + String(r.text || '').slice(0, 160)); continue; }
      const u = await pick(label + ': ChatGPT made 2 pictures. Which one?', r.images);
      const s = await Imaging.split(u, sl.cells);
      if (s.problems.length) { log('  ' + s.problems.join(', ') + '.'); s.views.forEach((v, k) => { if (v && !V[idx[k]].enh) V[idx[k]].enh = v; }); continue; }
      s.views.forEach((v, k) => { V[idx[k]].enh = v; V[idx[k]].use = 'enh'; });
      render1(); log(`  ${label} done.`); return true;
    } catch (e) { log('  ' + e.message); if (/log in|key|credit|stopped/i.test(e.message)) return false; }
  }
  render1(); return false;
}
async function redoOne(i) {
  const m = bgMode(), u = m === 'white' ? await Imaging.whiteView((await Imaging.trimmed(V[i].orig)).toDataURL('image/png')) : (await Imaging.trimmed(V[i].orig, m)).toDataURL('image/png');
  log(`${VIEW_TITLES[i]} view: sending alone to ChatGPT…`);
  try { const r = await chatgpt([{ name: VIEW_TITLES[i] + '.png', url: u }], FIRM.one, { size: '1024x1024' });
    const g = await pick(VIEW_TITLES[i] + ': which one?', r.images || []);
    if (!g) return log('  no picture back: ' + String(r.text || '').slice(0, 160));
    V[i].enh = await Imaging.whiteView(g); V[i].use = 'enh'; render1(); log('  done.');
  } catch (e) { log('  ' + e.message); }
}
async function enhanceEach() {   // method C (and the first step of B): every view alone
  for (let i = 0; i < V.length && !STOP; i++) await redoOne(i);
}
async function enhance(all) {
  if (V.length < 2) return log('Get the views first.');
  const method = $('gMethod').value;
  if (method !== 'A') {
    $('enh').disabled = $('enhAll').disabled = true;
    if (all) V.forEach(v => { v.enh = null; v.use = 'orig'; });
    for (let i = 0; i < V.length && !STOP; i++) if (!V[i].enh) await redoOne(i);
    if (method === 'B' && V.every(v => v.enh) && !STOP) {
      log('Second pass: the finished views go on slides so ChatGPT can make them match each other…');
      const keep = V.map(v => v.enh), p1 = [0, 1, 2, 3].filter(i => i < V.length), p2 = [4, 5, 6].filter(i => i < V.length);
      const ok1 = await enhancePart(p1, 'Part 1', P.v1, false, 'enh');
      if (p2.length) await enhancePart(p2, 'Part 2', ok1 ? P.v2 : P.v1, ok1, 'enh');
      V.forEach((v, i) => { if (!v.enh) v.enh = keep[i]; });
    }
    log(V.every(v => v.enh) ? 'All views done. Check each one; use the menu or Redo where needed.' : 'Some views could not be done; they stay as the original.');
    $('enh').disabled = $('enhAll').disabled = false; render1(); return;
  }

  $('enh').disabled = $('enhAll').disabled = true;
  if (all) V.forEach(v => { v.enh = null; v.use = 'orig'; });
  const p1 = [0, 1, 2, 3].filter(i => i < V.length), p2 = [4, 5, 6].filter(i => i < V.length);
  const todo1 = p1.some(i => !V[i].enh), todo2 = p2.some(i => !V[i].enh);
  let ok1 = !todo1 || await enhancePart(p1, 'Part 1', P.v1, false);
  let ok2 = !p2.length || !todo2 || await enhancePart(p2, 'Part 2', ok1 && todo1 ? P.v2 : P.v1, ok1 && todo1);
  // anything still missing: one view at a time
  for (const i of [...p1, ...p2]) if (!V[i].enh && !STOP) await redoOne(i);
  log(V.every(v => v.enh) ? 'All views enhanced. Check each one; pick "Original" or "Redo" where needed.' : 'Some views could not be enhanced; they stay as the original.');
  $('enh').disabled = $('enhAll').disabled = false;
}
$('noGpt').onclick = async () => { if (V.length < 1) return log('Get the views first.'); const k = $('slideBg').value === 'black' ? 'oblack' : $('slideBg').value === 'white' ? 'owhite' : 'orig'; for (let i = 0; i < V.length; i++) await setUse(i, k); render1(); log('Views set to the Meshy screenshots' + (k === 'oblack' ? ' on black' : k === 'owhite' ? ' on white' : ' as captured') + ' (no ChatGPT). You can still change any view.'); };
$('enh').onclick = () => enhance(false); $('enhAll').onclick = () => enhance(true);
$('saveViews').onclick = async () => {
  const files = await Promise.all(V.map(async (v, i) => ({ name: `${i + 1} ${VIEW_TITLES[i]} view.png`, b64: Imaging.b64(await finalView(v)) })));
  const d = await HOST.saveFolder('Views - ' + ($('article').value.trim() || 'design'), files); if (d) log('Saved in ' + d);
};
// bgeraser: open the site, the user uploads + downloads; the download comes back here
let bgeFor = -1;
async function toBgeraser(i) {
  bgeFor = i; web('bgeraser');
  const u = viewUrl(V[i]);
  const p = await HOST.save(`${i + 1} ${VIEW_TITLES[i]} view.png`, Imaging.b64(u));
  log(p ? `Saved ${p}. Upload it on bgeraser (right), then click its Download button — the result comes back to view ${i + 1}.` : 'Upload this view on bgeraser (right) and download the result; it comes back here.');
}
window.onDownloaded = async (type, b64) => {
  if (bgeFor < 0 || !/image/.test(type)) return log('Downloaded a file, but no view was waiting for it.');
  const u = await Imaging.whiteView(`data:${type};base64,${b64}`);
  V[bgeFor].enh = u; V[bgeFor].use = 'enh'; log(`View ${bgeFor + 1} replaced with the bgeraser result.`); bgeFor = -1; render1();
};

// ================= STEP 2: sheets =================
function check2() {
  const c = [
    [people.length > 0, `Applicants: ${people.length}`],
    [V.length === 7, `Views: ${V.length} of 7`],
    [!!$('article').value.trim(), 'Article name: ' + ($('article').value.trim() || '(type it in Step 1)')],
    [!!sigUrl || !$('outSig').checked, 'Signature sheet: ' + (sigUrl ? 'ready' : $('outSig').checked ? 'not made (the sheets with signatures will be skipped)' : 'not needed')],
  ];
  updMake && updMake();
  $('chk2').innerHTML = c.map(([ok, t]) => `<div class="${ok ? 'okc' : 'bad'}">${ok ? '✓' : '•'} ${esc(t)}</div>`).join('');
}
// ---- Design Disclosure: the 4-part description ----
const DESC_PROMPT = a => `Write the description for a design registration form for the article "${a}". Total about 200 words (between 190 and 225 is fine). Use exactly these four subheadings, each on its own line followed by its text:\nDescription of Article:\nPurpose/Use of Article:\nFunctionality:\nAdvantages:\nWrite original sentences in plain formal English. Do not refer to the picture, figures or views (no "as shown", no "the image"). No title, no other headings, no notes, no additional information.`;
const words = t => (String(t).replace(/Description of Article:|Purpose\/Use of Article:|Functionality:|Advantages:/gi, '').match(/\S+/g) || []).length;
function showDescCount() { const n = words($('descTxt').value); $('descN').textContent = n ? n + ' words' : ''; }
$('descTxt').oninput = showDescCount;
async function writeDesc() {
  const article = $('article').value.trim(); if (!article) { log('Type the article name first.'); return false; }
  $('descGo').disabled = true;
  try {
    log('Writing the description…');
    let r = await chatgpt([], DESC_PROMPT(article));
    let sec = Disclosure.sectionsFrom(r.text), t = fmtDesc(sec);
    if (Object.keys(sec).length === 4 && (words(t) < 170 || words(t) > 235)) {
      r = await chatgpt([], `That has ${words(t)} words. Rewrite it to about 200 words in total (190–225 is fine), same four subheadings, nothing else.`, { newChat: false });
      const s2 = Disclosure.sectionsFrom(r.text); if (Object.keys(s2).length === 4) t = fmtDesc(s2);
    }
    if (Object.keys(Disclosure.sectionsFrom(t)).length < 4) {
      log('The description did not come in the 4 parts; asking again…');
      r = await chatgpt([], DESC_PROMPT(article) + '\nAll four subheadings are required, each followed by 2–3 sentences.');
      const s3 = Disclosure.sectionsFrom(r.text); if (Object.keys(s3).length === 4) t = fmtDesc(s3);
    }
    if (Object.keys(Disclosure.sectionsFrom(t)).length < 4) { log('The description is missing a part: ' + String(r.text || '').slice(0, 160) + ' — please complete it in the box.'); $('descTxt').value = t; showDescCount(); return false; }
    $('descTxt').value = t; showDescCount(); log('Description ready (' + words(t) + ' words).'); return true;
  } catch (e) { log('Description: ' + e.message); return false; }
  finally { $('descGo').disabled = false; }
}
const fmtDesc = s => ['Description of Article: ' + (s.desc || ''), 'Purpose/Use of Article: ' + (s.purpose || ''), 'Functionality: ' + (s.func || ''), 'Advantages: ' + (s.adv || '')].join('\n\n');
$('descGo').onclick = writeDesc;
$('descRe').onclick = async () => {
  if (!$('descTxt').value.trim()) return writeDesc();
  $('descRe').disabled = true;
  try {
    log('Asking ChatGPT to rework the description…');
    const cur = $('descTxt').value;
    const r = await chatgpt([], 'Rework this description with fresh wording, about 200 words in total (190–225 is fine), same four subheadings, nothing else:\n\n' + cur, { newChat: false });
    const sec = Disclosure.sectionsFrom(r.text);
    if (Object.keys(sec).length === 4) { $('descTxt').value = fmtDesc(sec); showDescCount(); log('Description reworked (' + words($('descTxt').value) + ' words).'); }
    else log('ChatGPT did not give the 4 parts: ' + String(r.text || '').slice(0, 160));
  } catch (e) { log('Rework: ' + e.message); }
  $('descRe').disabled = false;
};
const loadTemplate = () => window.TEMPLATE_B64 ? Promise.resolve(Uint8Array.from(atob(window.TEMPLATE_B64), c => c.charCodeAt(0)).buffer) : new Promise((res, rej) => { const x = new XMLHttpRequest(); x.open('GET', '../templates/Design_Disclosure_Template.docx'); x.responseType = 'arraybuffer'; x.onload = () => res(x.response); x.onerror = () => rej(new Error('template missing')); x.send(); });
async function disclosureFile(article, views) {
  if (!$('descTxt').value.trim()) await writeDesc();
  const sections = Disclosure.sectionsFrom($('descTxt').value);
  const applicants = $('listOut').value.split('\n').map(x => x.trim()).filter(Boolean);
  const b64 = await Disclosure.fill({ template: await loadTemplate(), applicants, article, sections, views, sig: sigUrl ? Imaging.b64(sigUrl) : null, email: contact().email, phone: contact().phone });
  return { name: 'Design Disclosure.docx', b64 };
}
// what to make: each output can be skipped
['outPlain', 'outSig', 'outDisc'].forEach(id => { try { const v = localStorage.getItem(id); if (v) $(id).checked = v === '1'; } catch (e) { } $(id).onchange = () => { try { localStorage.setItem(id, $(id).checked ? '1' : '0'); } catch (e) { } check2(); }; });
$('onlyDisc').onclick = () => { $('outPlain').checked = false; $('outSig').checked = false; $('outDisc').checked = true; ['outPlain', 'outSig', 'outDisc'].forEach(id => $(id).onchange()); };
const updMake = () => { const n = ['outPlain', 'outSig', 'outDisc'].filter(id => $(id).checked).length; $('make2').textContent = n === 3 ? 'Make all' : n ? 'Make selected' : 'Nothing selected'; $('make2').disabled = !n; };
$('make2').onclick = async () => {
  check2();
  const wantPlain = $('outPlain').checked, wantSig = $('outSig').checked, wantDisc = $('outDisc').checked;
  if (!wantPlain && !wantSig && !wantDisc) return log('Tick at least one thing to make.');
  if (!V.length || !$('article').value.trim()) return log('The views and the article name are needed first.');
  if ((wantPlain || wantSig) && !people.length) return log('The applicants are needed for the representation sheets (Step 0).');
  if (wantSig && !sigUrl && !wantPlain && !wantDisc) return log('There is no signature sheet. Make it in Step 0, or tick the sheets without signatures.');
  if (wantSig && !sigUrl) log('No signature sheet, so the sheets with signatures are skipped.');
  const article = $('article').value.trim().toUpperCase();
  const views = [];
  for (const v of V) views.push(Imaging.b64(await finalView(v)));
  const extra = views.map((b, i) => ({ name: `${i + 1} ${VIEW_TITLES[i]} view.png`, b64: b }));
  if (sigUrl) extra.push({ name: 'Signature sheet.png', b64: Imaging.b64(sigUrl) });
  if ($('listOut').value.trim()) extra.push({ name: 'Applicants.txt', b64: btoa(unescape(encodeURIComponent($('listOut').value))) });
  if (wantDisc) { try { extra.unshift(await disclosureFile(article, views)); } catch (e) { log('Design Disclosure form: ' + e.message); } }
  log('Saving…');
  const r = await HOST.sheets({ article, applicants: names(), views, sig: sigUrl && wantSig ? Imaging.b64(sigUrl) : null, plain: wantPlain, withSig: wantSig, extra });
  log(r && r.dir ? 'Saved in ' + r.dir : 'Not saved.');
};

// ================= DEMO: one screen, everything runs by itself =================
(async () => {
  if (!HOST.isDemo || !await HOST.isDemo()) return;
  window.DEMO = true; document.body.classList.add('demo'); document.documentElement.style.setProperty('--lw', '44%');
  // owner: password → inside view (all steps, the working pages, the log); back → simple screen
  $('dInside').onclick = () => { $('pwBox').style.display = 'flex'; $('pwIn').value = ''; $('pwMsg').textContent = ''; $('pwIn').focus(); };
  $('pwX').onclick = () => { $('pwBox').style.display = 'none'; };
  const tryPw = async () => { if (await HOST.inside($('pwIn').value)) { $('pwBox').style.display = 'none'; document.body.classList.remove('demo'); $('dBack').hidden = false; document.querySelector('header .tab[data-p=p0]').click(); } else $('pwMsg').textContent = 'Wrong password.'; };
  $('pwOk').onclick = tryPw; $('pwIn').onkeydown = e => { if (e.key === 'Enter') tryPw(); };
  $('dBack').onclick = async () => { await HOST.inside(false); document.body.classList.add('demo'); $('dBack').hidden = true; document.querySelector('header .tab[data-p=p0]').click(); document.querySelectorAll('section.pane').forEach(x => x.classList.remove('on')); };
  const STAGES = [
    ['read', 'Reading applicant details'],
    ['sig', 'Preparing the signature sheet'],
    ['model', 'Building the 3D model of the design'],
    ['views', 'Taking the 7 views'],
    ['enh', 'Finishing the views (high resolution, white background)'],
    ['sheets', 'Making the representation sheets and the disclosure form'],
  ];
  $('dStages').innerHTML = STAGES.map(([k, t]) => `<div class="stage" id="st_${k}"><div class="ic"></div><div><div>${t}</div><div class="d" id="sd_${k}"></div></div></div>`).join('');
  const st = (k, cls, d) => { const el = $('st_' + k); el.className = 'stage ' + (cls || ''); el.querySelector('.ic').textContent = cls === 'ok' ? '✓' : cls === 'bad' ? '!' : ''; if (d != null) $('sd_' + k).textContent = d; };
  // the normal log becomes plain progress notes (no service names)
  const raw = window.log; let cur = '';
  window.log = m => { raw(m); if (!cur) return;
    const t = String(m).replace(/^Meshy:\s*/i, '').replace(/ChatGPT|Meshy|OpenAI|bgeraser/gi, 'the service');
    if (/captured|views ready|progress|%|generating|texture|remesh/i.test(m)) $('sd_' + cur).textContent = t.slice(0, 120); };
  pick = async (_t, urls) => urls[0] || null;   // no questions in the demo
  let appFile = null, desFile = null, saved = null, failedAt = -1;
  window.__demoSet = (a, d) => { appFile = a; desFile = d; $('dAppN').textContent = a.name; $('dDesN').textContent = d.name; };
  $('dApp').onclick = async () => { const f = await pickFile('.pdf,.docx,.doc,image/*'); if (f) { appFile = f; $('dAppN').textContent = f.name; } };
  let viewFiles = [];
  $('dDes').onclick = async () => {
    const fs = await new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.multiple = true; i.onchange = () => res([...i.files]); i.click(); });
    if (!fs.length) return;
    if (fs.length === 1) { desFile = fs[0]; viewFiles = []; $('dDesN').textContent = fs[0].name + ' (basic design)'; }
    else { viewFiles = fs.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).slice(0, 7); desFile = viewFiles[0]; $('dDesN').textContent = viewFiles.length + ' view pictures' + (viewFiles.length < 7 ? ' (7 are needed)' : ''); }
  };
  const RUN = {
    read: async () => { kept = [appFile]; files0 = []; people = []; sigUrl = null;
      await readWithGpt();
      if (!people.length) { Readers.reset(); const blocks = await Readers.readFile(appFile, window.log).catch(() => []);
        people = Parse.parse(blocks).map(a => ({ ...a, sig: (a.sigs || []).find(id => Readers.SIGS[id]) || null })); render0(); }
      if (!people.length) throw new Error('no applicants found'); return `${people.length} applicant(s): ` + names().join(', '); },
    sig: async () => { await makeSig(); if (!sigUrl) throw new Error('no signature sheet'); $('dShow').innerHTML = `<img class="big" src="${sigUrl}" style="max-height:140px">`; return 'done'; },
    model: async () => {
      if (viewFiles.length > 1) { const u = []; for (const f of viewFiles) u.push(await fileUrl(f)); setViews(u); if (V.length < 7) throw new Error('7 view pictures are needed'); return 'views given'; }
      designPic = { name: desFile.name, type: desFile.type || 'image/png', b64: Imaging.b64(await fileUrl(desFile)) };
      $('mMode').value = 'new'; $('mTex').checked = true; await $('mGo').onclick();
      if (V.length < 7) throw new Error('the 3D model or the views did not come'); return '3D model ready'; },
    views: async () => { $('dShow').innerHTML = '<div class="dgrid">' + V.map(v => `<img src="${v.orig}">`).join('') + '</div>'; return '7 views'; },
    enh: async () => { await enhance(false); $('dShow').innerHTML = '<div class="dgrid">' + V.map(v => `<img src="${v.enh || v.orig}">`).join('') + '</div>'; return V.every(v => v.enh) ? 'all 7 finished' : 'some views kept as they were'; },
    sheets: async () => { if (!$('descTxt').value.trim()) await writeDesc(); saved = true; return 'ready to save (sheets + disclosure form)'; },
  };
  async function go(from) {
    $('dGo').disabled = true; $('dAgain').hidden = true; $('dSave').hidden = true; failedAt = -1;
    for (let i = from; i < STAGES.length; i++) {
      const [k, title] = STAGES[i]; cur = k; st(k, 'run', ''); HOST.cover(title + '…|Step ' + (i + 1) + ' of ' + STAGES.length + '. Please wait; this can take a few minutes.');
      try { st(k, 'ok', await RUN[k]()); }
      catch (e) { st(k, 'bad', 'Could not finish this step (' + String(e.message).replace(/ChatGPT|Meshy|OpenAI/gi, 'service') + ').'); failedAt = i; $('dAgain').hidden = false; break; }
    }
    cur = ''; $('dGo').disabled = false; HOST.cover(failedAt < 0 ? 'Done|The representation sheets are ready. Click "Save representation sheets".' : 'Stopped|A step could not finish. Click "Try this step again".');
    if (failedAt < 0) $('dSave').hidden = false;
  }
  $('dGo').onclick = () => {
    if (!appFile || !desFile || !$('dArt').value.trim()) return alertBox('Please choose the applicant file, the design picture and type the article name.');
    $('article').value = $('dArt').value.trim(); $('dProg').hidden = false;
    STAGES.forEach(([k]) => st(k, '', '')); $('dShow').innerHTML = ''; go(0);
  };
  $('dAgain').onclick = () => go(failedAt);
  $('dSave').onclick = () => $('make2').onclick();
  function alertBox(t) { $('dAppN').textContent = $('dAppN').textContent || ''; const d = $('sd_read'); $('dProg').hidden = true; window.log(t); const n = document.createElement('div'); n.className = 'bad'; n.textContent = t; $('dGo').after(n); setTimeout(() => n.remove(), 5000); }
})();

// sign out of all websites and clear what the app saved
(function () { const b = document.getElementById('clearAll'); if (!b) return;
  b.onclick = async () => { if (!confirm('Sign out of ChatGPT, Meshy and bgeraser and delete all saved logins, cache and settings on this computer?')) return;
    try { await HOST.clearData(); } catch (e) { } try { localStorage.clear(); sessionStorage.clear(); } catch (e) { }
    alert('Done. You are signed out and all saved data was cleared. The app will restart its screen now.'); location.reload(); }; })();

(async function () { const k = document.getElementById('keepLogins'); if (!k || !HOST.keepGet) return;
  const st = await HOST.keepGet(); k.checked = !!st.keep; k.onchange = async () => { await HOST.keepSet(k.checked); log(k.checked ? 'Logins will be kept on this computer.' : 'Every start will now be a clean, signed-out start.'); };
  if (st.wipe === 'wiped') log('Clean start: everything saved by an older run was wiped. Log in to ChatGPT and Meshy once.'); })();

// Meshy in the user's own Chrome (alternative to the built-in page)
(function () { const b = document.getElementById('mChrome'); if (!b) return; if (!HOST.chromeOpen) { document.getElementById('chromeRow').style.display = 'none'; return; }
  const info = document.getElementById('mChromeInfo'); let on = false, timer = 0;
  const show = st => { on = !!st.on; b.textContent = on ? 'Chrome mode is ON (click to switch off)' : 'Use my Chrome for Meshy'; b.style.borderColor = on ? '#18794e' : ''; b.style.color = on ? '#18794e' : '';
    info.textContent = on ? (st.tab ? 'Chrome is connected and the Meshy page is open there. Keep that Chrome window open and visible, then press Get views from Meshy.' : 'Chrome is open. Log in to Meshy there (tick the verify box yourself) and open the Meshy workspace.') : 'If Meshy\'s "verifying" check keeps looping on the right, use your own Chrome instead.'; };
  const poll = async () => { try { show(await HOST.chromeStatus()); } catch (e) { } };
  b.onclick = async () => {
    if (on) { await HOST.chromeOff(); clearInterval(timer); show({ on: false }); log('Chrome mode is off. The built-in Meshy page is used again.'); return; }
    log('Starting your Chrome…'); const r = await HOST.chromeOpen(); if (!r.ok) { log(r.error); return; }
    log('Chrome opened with Meshy. Log in there and tick the "verify" box yourself if it asks. Keep that Chrome window open and visible. Then press Get views from Meshy here.');
    HOST.site(''); poll(); clearInterval(timer); timer = setInterval(poll, 4000); };
})();

// ================= contact + class (Step 0) and Form-1 (Step 3) =================
const CK = ['cEmail', 'cMob', 'cClass', 'cSub', 'fAtype', 'fPtype'];
try { const c = JSON.parse(localStorage.getItem('form1c') || '{}'); CK.forEach(k => { if (c[k] != null && $(k)) $(k).value = c[k]; }); } catch (e) { }
const saveC = () => { try { const c = {}; CK.forEach(k => c[k] = $(k).value); localStorage.setItem('form1c', JSON.stringify(c)); } catch (e) { } };
CK.forEach(k => $(k).addEventListener('change', saveC));
const contact = () => ({ email: $('cEmail').value.trim(), phone: $('cMob').value.replace(/\D/g, '').slice(-10) });
// the applicant file often has an email / phone: use the first one found if the boxes are empty
function prefillContact() { const f = people.find(a => a.email) , g = people.find(a => a.phone); if (f && !$('cEmail').value) $('cEmail').value = f.email; if (g && !$('cMob').value) $('cMob').value = String(g.phone).replace(/\D/g, '').slice(-10); saveC(); }
const addrOf = a => { const base = (a.parts || []).map(x => String(x || '').trim()).filter(Boolean), have = base.join(' ').toLowerCase(); const ex = [a.district, a.state].map(x => String(x || '').trim()).filter(x => x && !have.includes(x.toLowerCase())); return [...base, ...ex, a.pin && !have.includes(a.pin) ? 'PIN ' + a.pin : ''].filter(Boolean).join(', '); };
const form1Data = () => {
  const c = contact(), art = ($('article0').value || $('article').value).trim(), sub = ($('cClass').value || '') + '-' + $('cSub').value.replace(/\D/g, '').padStart(2, '0');
  const bad = [];
  if (!art) bad.push('article name (Step 0)'); if (!people.length) bad.push('applicants (Step 0)');
  if (!/^\S+@\S+\.\S+$/.test(c.email)) bad.push('a valid email'); if (!/^\d{10}$/.test(c.phone)) bad.push('a 10-digit mobile number');
  if (!$('cClass').value || !/\d/.test($('cSub').value)) bad.push('class and subclass');
  people.forEach((a, i) => { if (!(a.parts || []).length) bad.push('address of applicant ' + (i + 1)); if (!a.state) bad.push('state of applicant ' + (i + 1)); });
  const applicants = people.map(a => ({ name: noInner(a.name), address: addrOf(a), state: a.state, pin: a.pin || '', country: 'India', nationality: 'India', type: $('fPtype').value }));
  const f = applicants[0];
  return { bad, data: { subclass: sub, applicationType: $('fAtype').value, applicantType: $('fPtype').value, article: art, applicants, addressForService: f ? `${f.name}, ${f.address}` : '', email: c.email, mobile: c.phone } };
};
function showForm() {
  const { bad, data } = form1Data();
  $('fSum').innerHTML = `<div><b>Article:</b> ${esc(data.article || '—')} &nbsp; <b>Class:</b> ${esc(data.subclass.length > 3 ? data.subclass : '—')}</div><div><b>Email:</b> ${esc(data.email || '—')} &nbsp; <b>Mobile:</b> ${esc(data.mobile || '—')}</div>` +
    data.applicants.map((a, i) => `<div>${i + 1}. ${esc(a.name)} — <span class="${a.address ? '' : 'bad'}">${esc(a.address || 'address missing')}</span></div>`).join('') +
    (bad.length ? `<div class="bad" style="margin-top:6px">Still needed: ${bad.join('; ')}.</div>` : '<div class="okc" style="margin-top:6px">Everything needed is there.</div>');
}
const UP = { f1: '', rep: '', dis: '' };
for (const [k, b, n, t] of [['f1', 'upF1', 'upF1n', 'Signed Form-1 PDF'], ['rep', 'upRep', 'upRepn', 'Representation sheet PDF'], ['dis', 'upDis', 'upDisn', 'Design Disclosure PDF']])
  $(b).onclick = async () => { const p = await HOST.pickPdf(t); if (p) { UP[k] = p; $(n).textContent = p.split(/[\\/]/).pop(); } };
$('upGo').onclick = async () => {
  if (!UP.f1 && !UP.rep && !UP.dis) return log('Choose at least one PDF to upload.');
  web('ipindia'); $('upGo').disabled = true; $('upGo').textContent = 'Uploading…';
  const r = await HOST.form1Upload({ form1: UP.f1, rep: UP.rep, disc: UP.dis });
  $('upGo').disabled = false; $('upGo').textContent = 'Upload to IP India (drafted Form-1)';
  log(r.ok ? 'Uploaded: ' + (r.done.join(', ') || 'nothing') + '. Portal list: ' + String(r.list).slice(0, 300) : 'Upload not finished: ' + r.error);
};
if (!HOST.form1Run) { $('tabF').style.display = 'none'; $('webIp').style.display = 'none'; }
$('fGoBack').onclick = () => document.querySelector('header .tab[data-p=p0]').click();
$('fOpen').onclick = () => web('ipindia');
$('fGo').onclick = async () => {
  const { bad, data } = form1Data(); showForm(); saveC();
  if (bad.length) return log('Form-1 needs: ' + bad.join('; ') + '.');
  if (data.applicationType === 'Convention') log('Note: priority details for Convention applications must be added by you after filling.');
  web('ipindia'); $('fGo').disabled = true; $('fGo').textContent = 'Filling…';
  const r = await HOST.form1Run(data);
  $('fGo').disabled = false; $('fGo').textContent = 'Fill Form-1 on IP India';
  log(r.ok ? 'Done. Check the form, tick the Declaration and click Save.' : 'Form-1 not finished: ' + r.error);
};
document.querySelector('[data-p=pF]').addEventListener('click', showForm);

// ---- Chrome extension panel (web version) ----
(function () {
  const b = document.getElementById('extBtn'); if (!b) return;
  if (HOST.isExt && !HOST.extCheck) { b.style.display = 'none'; return; }   // inside the extension itself
  b.onclick = async () => {
    $('extBox').style.display = 'flex'; $('extState').textContent = 'Checking…'; $('extHow').hidden = false;
    let ok = false; try { ok = HOST.extCheck ? await HOST.extCheck() : false; } catch (e) { }
    $('extState').innerHTML = ok ? '<b style="color:#0a7a2f">Connected.</b> The ChatGPT and Meshy buttons work through your extension.' : '<b style="color:#c4320a">Not installed (or not reloaded yet).</b> Install it once with the steps below.';
    $('extHow').hidden = ok;
  };
  $('extX').onclick = () => { $('extBox').style.display = 'none'; };
})();
