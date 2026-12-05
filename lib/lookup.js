// Fills gaps: pincode from a Google search, then district and state from India Post (free).
// io = { fetchJSON(url), googleText(query) } is given by the app (Electron or Android).
(function (root) {
  const P = (typeof module !== 'undefined' && module.exports) ? require('./parse') : root.Parse;
  const lc = s => String(s || '').toLowerCase();
  const squash = s => lc(s).replace(/[^a-z]/g, '');
  const cache = {};

  async function postOffice(io, pin) {
    if (cache['p' + pin]) return cache['p' + pin];
    try {
      const j = await io.fetchJSON('https://api.postalpincode.in/pincode/' + pin);
      const po = j && j[0] && j[0].Status === 'Success' && j[0].PostOffice;
      const r = po && po.length ? { district: po[0].District, state: po[0].State, names: po.map(p => p.Name), block: po[0].Block } : null;
      cache['p' + pin] = r; return r;
    } catch (e) { return null; }
  }
  async function byPlace(io, place) {     // town name → pincodes (fallback when Google gives nothing)
    try { const j = await io.fetchJSON('https://api.postalpincode.in/postoffice/' + encodeURIComponent(place));
      const po = j && j[0] && j[0].Status === 'Success' && j[0].PostOffice; return po || []; } catch (e) { return []; }
  }
  const STATE_FIX = { 'Delhi': 'Delhi', 'Andaman & Nicobar Islands': 'Andaman and Nicobar Islands', 'Jammu & Kashmir': 'Jammu and Kashmir', 'Dadra & Nagar Haveli': 'Dadra and Nagar Haveli and Daman and Diu', 'Daman & Diu': 'Dadra and Nagar Haveli and Daman and Diu', 'Pondicherry': 'Puducherry', 'Chattisgarh': 'Chhattisgarh' };
  const fixState = s => P.findState(STATE_FIX[s] || s) || s;
  const titled = s => P.tidyCase(lc(s));

  // the most useful words to search with: the institution, then the town
  function queryFor(a) {
    const inst = a.parts.find(p => /universit|college|institute|hospital|school|centre|center|academy|sanstha|ltd|limited/i.test(p)) || a.parts[0] || '';
    const town = a.parts.slice().reverse().find(p => p !== inst && !/\d/.test(p) && p.split(/\s+/).length <= 3) || '';
    return [inst, town !== inst ? town : '', a.state].filter(Boolean).join(' ');
  }
  // reads a Google results page: "Address: …, Indore, Madhya Pradesh 453331"
  function readGoogle(text, a) {
    const t = String(text || '');
    const addrLine = (t.match(/(?:^|\n)\s*Address\s*:\s*([^\n]{8,200})/) || [])[1] || '';
    const counts = {};
    const scan = (addrLine ? addrLine + '\n' : '') + t.slice(0, 6000);
    for (const m of scan.replace(/(\d{3})\s(\d{3})\b/g, '$1$2').matchAll(/\b([1-9]\d{5})\b/g)) counts[m[1]] = (counts[m[1]] || 0) + 1;
    const addrPin = (addrLine.replace(/(\d{3})\s(\d{3})\b/g, '$1$2').match(/\b[1-9]\d{5}\b/) || [])[0];
    if (addrPin) counts[addrPin] = (counts[addrPin] || 0) + 10;
    const pins = Object.keys(counts).sort((x, y) => counts[y] - counts[x]);
    return { addrLine, pins };
  }

  // returns { a (updated), notes[] }
  async function fill(io, a0, kind, log) {
    const a = JSON.parse(JSON.stringify(a0)); const notes = [];
    let po = null;
    if (a.pin) po = await postOffice(io, a.pin);
    if (a.pin && !po) notes.push('pin ' + a.pin + ' not found at India Post');
    const short = a.parts.length <= 2 || !a.pin;
    if (!po || (short && a.parts.length <= 2)) {
      const q = queryFor(a);
      if (q) {
        log && log('  Google: ' + q);
        const text = await io.googleText(q + ' address pin code');
        const g = readGoogle(text, a);
        for (const pin of g.pins.slice(0, 4)) {
          if (a.pin && pin !== a.pin && po) break;
          const cand = await postOffice(io, pin);
          if (!cand) continue;
          const st = fixState(cand.state);
          if (a.state && st !== a.state) continue;                 // must agree with what the applicant wrote
          const towns = a.parts.map(squash);
          const agrees = !a.parts.length || towns.some(t => t && (t.includes(squash(cand.district)) || cand.names.some(n => t.includes(squash(n))))) || g.addrLine;
          if (!agrees && !a.state) continue;
          if (!po) { po = cand; a.pin = pin; notes.push('pin ' + pin + ' from Google'); }
          break;
        }
        // very short address ("Medicaps University Indore"): add the street part Google shows
        if (g.addrLine && a.parts.length <= 2) {
          const have = a.parts.map(squash).join('|');
          const extra = g.addrLine.replace(/(\d{3})\s(\d{3})\b/g, '$1$2').split(/\s*,\s*/).map(s => s.replace(/\b[1-9]\d{5}\b/g, '').replace(/\bindia\b/i, '').trim())
            .filter(s => s && !P.findState(s) && !have.includes(squash(s)) && squash(s).length > 1);
          if (extra.length && extra.length <= 6) {
            // keep the institution first, then Google's street parts, then the town written by the applicant
            const inst = a.parts.filter(p => /universit|college|institute|hospital|school|centre|center|academy|sanstha/i.test(p));
            const rest = a.parts.filter(p => !inst.includes(p));
            const towns = rest.filter(p => extra.some(e => squash(e) === squash(p)));
            a.parts = [...inst.map(p => p.replace(/\s+(?:\w+)$/, m => extra.some(e => squash(e) === squash(m)) ? '' : m)), ...extra.map(s => P.tidyAddress(s)), ...rest.filter(p => !towns.includes(p))];
            notes.push('street address from Google');
          }
        }
      }
      if (!po) {    // last try: the town written in the address
        for (const p of a.parts.slice().reverse()) {
          if (/\d/.test(p) || p.split(/\s+/).length > 3) continue;
          const offices = await byPlace(io, p);
          const pick = offices.find(o => !a.state || fixState(o.State) === a.state) ;
          if (pick && offices.filter(o => o.Pincode === pick.Pincode).length) { a.pin = pick.Pincode; po = await postOffice(io, a.pin); notes.push('pin ' + a.pin + ' from India Post town search, please check'); break; }
        }
      }
    }
    if (po) {
      const st = fixState(po.state);
      if (a.state && st !== a.state) notes.push(`state written as ${a.state}, India Post says ${st}`);
      a.state = st;
      const dist = titled(po.district);
      if (!a.district || squash(a.district) !== squash(dist)) {
        if (a.district && !a.parts.some(p => squash(p) === squash(a.district))) a.parts.push(a.district);   // keep the town they wrote ("Greater Noida")
        a.district = dist;
      }
      // spell towns the India Post way ("Sriganganagar" → "Sri Ganganagar")
      a.parts = a.parts.map(p => squash(p) === squash(dist) ? dist : p);
    }
    // drop a broken pin fragment left in the text ("Chennai 40")
    a.parts = a.parts.map(p => { const m = p.match(/^([A-Za-z][A-Za-z .]*?)\s+(\d{2,5})$/); return m && !/\bno\.?$|sector|phase|block/i.test(m[1]) && a.pin && a.pin.startsWith(m[2]) ? m[1] : p; }).filter((p, i, arr) => p && arr.findIndex(q => lc(q) === lc(p)) === i);
    return { a, notes };
  }
  const api = { fill, postOffice, readGoogle, queryFor };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Lookup = api;
})(typeof window !== 'undefined' ? window : this);
