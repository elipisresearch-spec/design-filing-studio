// Turns messy applicant details (Word tables, PDFs, WhatsApp screenshots after OCR, pasted text)
// into records: name, designation, department, address parts, district, state, pin, gender, signature.
// Works in the browser (window.Parse) and in Node (module.exports).
(function (root) {
  const STATES = [
    ['Andaman and Nicobar Islands', 'andaman', 'andaman & nicobar'], ['Andhra Pradesh', 'ap', 'andhra'], ['Arunachal Pradesh', 'arunachal'],
    ['Assam'], ['Bihar'], ['Chandigarh'], ['Chhattisgarh', 'chattisgarh', 'cg'], ['Dadra and Nagar Haveli and Daman and Diu', 'daman', 'dadra'],
    ['Delhi', 'new delhi', 'nct of delhi'], ['Goa'], ['Gujarat'], ['Haryana'], ['Himachal Pradesh', 'hp', 'himachal'],
    ['Jammu and Kashmir', 'j&k', 'jammu & kashmir', 'jammu', 'kashmir'], ['Jharkhand'], ['Karnataka'], ['Kerala'], ['Ladakh'], ['Lakshadweep'],
    ['Madhya Pradesh', 'mp', 'm.p.', 'madhyapradesh'], ['Maharashtra'], ['Manipur'], ['Meghalaya'], ['Mizoram'], ['Nagaland'],
    ['Odisha', 'orissa'], ['Puducherry', 'pondicherry'], ['Punjab'], ['Rajasthan'], ['Sikkim'], ['Tamil Nadu', 'tamilnadu', 'tn'],
    ['Telangana'], ['Tripura'], ['Uttar Pradesh', 'up', 'u.p.', 'uttarpradesh'], ['Uttarakhand', 'uttaranchal'], ['West Bengal', 'wb'],
  ];
  const lc = s => String(s || '').toLowerCase();
  // countries outside India (name, other spellings): an applicant living abroad has no Indian state or PIN
  const COUNTRIES = [['United States', 'usa', 'u.s.a.', 'u.s.a', 'us', 'u.s.', 'united states of america', 'america'], ['United Kingdom', 'uk', 'u.k.', 'great britain', 'england', 'scotland', 'wales'], ['United Arab Emirates', 'uae', 'u.a.e.'],
    ['Canada'], ['Australia'], ['New Zealand'], ['Singapore'], ['Malaysia'], ['Indonesia'], ['Thailand'], ['Vietnam'], ['Philippines'], ['China'], ['Hong Kong'], ['Japan'], ['South Korea', 'korea', 'republic of korea'], ['Taiwan'],
    ['Nepal'], ['Bangladesh'], ['Sri Lanka'], ['Pakistan'], ['Afghanistan'], ['Bhutan'], ['Maldives'], ['Myanmar'], ['Iran'], ['Iraq'], ['Israel'], ['Turkey', 'turkiye'], ['Saudi Arabia', 'ksa'], ['Qatar'], ['Kuwait'], ['Oman'], ['Bahrain'], ['Jordan'], ['Lebanon'], ['Egypt'],
    ['Germany'], ['France'], ['Italy'], ['Spain'], ['Portugal'], ['Netherlands', 'holland'], ['Belgium'], ['Switzerland'], ['Austria'], ['Sweden'], ['Norway'], ['Denmark'], ['Finland'], ['Ireland'], ['Poland'], ['Czech Republic', 'czechia'], ['Hungary'], ['Romania'], ['Greece'], ['Russia', 'russian federation'], ['Ukraine'],
    ['South Africa'], ['Nigeria'], ['Kenya'], ['Ghana'], ['Ethiopia'], ['Tanzania'], ['Uganda'], ['Zimbabwe'], ['Mauritius'], ['Brazil'], ['Argentina'], ['Mexico'], ['Chile'], ['Colombia'], ['Peru']];
  const countryKey = x => lc(x).replace(/[^a-z]+/g, ' ').trim();
  function findCountry(text) {
    const k = countryKey(text); if (!k) return '';
    if (k === 'india' || k === 'bharat' || k === 'indian') return 'India';
    for (const [c, ...alts] of COUNTRIES) for (const n of [c, ...alts]) if (countryKey(n) === k) return c;
    return '';
  }
  const SHORT = { 'Uttar Pradesh': 'U\.?\s?P', 'Madhya Pradesh': 'M\.?\s?P', 'Andhra Pradesh': 'A\.?\s?P', 'Himachal Pradesh': 'H\.?\s?P', 'Tamil Nadu': 'T\.?\s?N', 'West Bengal': 'W\.?\s?B', 'Chhattisgarh': 'C\.?\s?G', 'Jammu and Kashmir': 'J\s?&\s?K' };
  function findState(text) {
    const a = ' ' + lc(text).replace(/[^a-z&]+/g, ' ') + ' ';
    let best = '', pos = -1, len = 0;
    for (const [st, ...alts] of STATES) for (const n0 of [lc(st), ...alts]) {
      const n = n0.replace(/[^a-z&]+/g, ' ').trim();
      if (n.length <= 3) continue;
      const i = a.lastIndexOf(' ' + n + ' ');
      if (i < 0) continue;
      if (i > pos || (i === pos && n.length > len)) { pos = i; best = st; len = n.length; }
    }
    // short forms (UP, MP) only at the very end of an address, so "AP Vandur" (at-post) is not Andhra Pradesh
    if (!best) for (const seg of String(text).split(/\s*[,\n]\s*/)) for (const st in SHORT) if (new RegExp('^' + SHORT[st] + '\\.?$').test(seg.trim())) return st;   // ", U.P," as its own part
    if (!best) for (const st in SHORT) if (new RegExp('(^|[^A-Za-z])' + SHORT[st] + '\\.?\\s*(?:[-–,]?\\s*\\d{3}\\s?\\d{3})?\\s*\\.?\\s*$').test(String(text).trim())) return st;
    return best;
  }
  const stateNames = (st) => { const r = STATES.find(s => s[0] === st); return r ? [lc(r[0]), ...r.slice(1).filter(n => n.length > 3)] : []; };

  // ---------- tidy words ----------
  const SMALL = new Set(['of', 'and', 'the', 'for', 'in', 'at', 'on', 'to', 'by', 'with', 'de', 'cum', 'from']);
  const KEEP = new Set(['AIML', 'CSE', 'ECE', 'EEE', 'IT', 'AI', 'ML', 'IIT', 'NIT', 'IIIT', 'IIM', 'AIIMS', 'PGIMER', 'LNIPE', 'NERC', 'UPSIDC', 'MIDC', 'GIDC',
    'RIICO', 'HOD', 'SRM', 'VIT', 'KIIT', 'LPU', 'MNNIT', 'BHU', 'AMU', 'JNU', 'DU', 'IISC', 'ISRO', 'DRDO', 'CSIR', 'ICAR', 'ICMR', 'NIPER', 'IGNOU', 'GT', 'G.T.', 'A.B.', 'MG', 'NH', 'SH', 'PO', 'P.O.', 'II', 'III', 'IV', 'VI', 'VII', 'VIII', 'IX', 'XI', 'XII']);
  function titleWord(w, first) {
    if (!/\p{L}/u.test(w)) return w;
    if (/^[A-Z]{2,6}\([A-Z]{2,6}\)[.,]?$/.test(w)) return w;
    const bare = w.replace(/[^A-Za-z.]/g, '');
    if (KEEP.has(bare.toUpperCase()) && bare.length <= 6) return w.toUpperCase();
    if (w === w.toUpperCase() && (bare.length <= 4 || (bare.length <= 7 && /^\(/.test(w))) && bare.length > 1 && !/^(AND|OF|THE|FOR|NEAR|ROAD|PARK|EAST|WEST)$/.test(bare)) return w;   // acronyms such as NERC, B-10
    const low = w.toLowerCase();
    if (!first && SMALL.has(low)) return low;
    return low.replace(/(^|[-(/'’.])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  }
  function tidyCase(s) {
    s = String(s).trim();
    const letters = s.replace(/[^A-Za-z]/g, '');
    const upper = letters && letters === letters.toUpperCase() && letters.length > 6;
    return s.split(/(\s+)/).map((w, i) => {
      if (/^\s+$/.test(w)) return w;
      if (!upper && /[A-Z]/.test(w.slice(1)) && /[a-z]/.test(w)) return w;     // keep mixed case as typed (MediCaps, McGill)
      if (!upper && /^[A-Z][a-z]/.test(w) && !SMALL.has(w.toLowerCase())) return w;
      return titleWord(w, i === 0);
    }).join('');
  }
  function tidyAddress(s) {
    return tidyCase(String(s)
      .replace(/\b(h\.?\s*no\.?|house\s*no\.?|house\s+number)\s*[-:]?\s*/gi, 'House No. ')
      .replace(/\b(st\.?\s*no\.?|street\s*no\.?|gali\s*no\.?)\s*[-:]?\s*/gi, 'Street No. ')
      .replace(/\bplot\s*no?s?\.?\s*[-:]?\s*/gi, m => /nos/i.test(m) ? 'Plot Nos. ' : 'Plot No. ')
      .replace(/\bsec(?:tor)?\.?\s*[-:]?\s*(\d)/gi, 'Sector $1')
      .replace(/\bdept\.?\s+(of\b)?/gi, 'Department $1').replace(/\buniv\.?\s/gi, 'University ')
      .replace(/\bp\.?\s*o\.?\s+(?=[A-Za-z])/g, 'P.O. ')
      .replace(/^(?:a\s*\/\s*p|a\.?p\.?|at\s*(?:&|and)?\s*post)\b\s*[-:.]?\s*/i, 'A/P ')
      .replace(/\s+(?:tal|taluka|tq)\.?\s+(?=[A-Za-z])/gi, ', Tal. ').replace(/^(?:tal|taluka|tq)\.?\s+/i, 'Tal. ')
      .replace(/\s+(?:dist|distt|district)\.?\s+(?=[A-Za-z])/gi, ', Dist. ').replace(/^(?:dist|distt)\.?\s+/i, 'Dist. ')
      .replace(/\s*,\s*/g, ', ').replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')')
      .replace(/\s*-\s*(?=\d{3}\s?\d{3}\b)/g, ' ').trim())
      .replace(/\bNo\.\s*(\d)/g, 'No. $1').replace(/\b(No\.\s*[\dA-Z][\w/-]*)\s+(?=[A-Za-z])/g, '$1, ');
  }
  const cleanName = s => {
    s = String(s).replace(/^[\s\-–:.,]+|[\s\-–:.,]+$/g, '').replace(/\s+/g, ' ').replace(/^(Dr|Prof)\.?(?=[A-Z])/, '$1. ').replace(/^(Dr|Prof)\. ([A-Z])(?=[A-Z][a-z])/, '$1. $2. ');
    s = s.replace(/^(dr|prof|mr|mrs|ms|miss|er|shri|smt|km|kumari)\.?\s+(?=[A-Za-z])/i, (m, t) => ({ miss: 'Miss ', dr: 'Dr. ', prof: 'Prof. ', mr: 'Mr. ', mrs: 'Mrs. ', ms: 'Ms. ', er: 'Er. ', shri: 'Shri ', smt: 'Smt. ', km: 'Km. ', kumari: 'Kumari ' }[t.toLowerCase()]));
    s = s.replace(/^Prof\.\s*Dr\.?\s*/i, 'Prof. (Dr.) ').replace(/\b([A-Z])\.?\s(?=[A-Z][a-z])/g, '$1. ');
    return tidyCase(s);
  };

  // ---------- line labels ----------
  const L = [
    ['marker', /^\s*(?:(?:author|applicant|inventor)'?s?\s+)?(?:position|possion|postion|posision|sr\.?\s*no|s\.?\s*no|applicant|author|inventor)\s*(?:no\.?)?\s*[-:#]?\s*\d+\s*(st|nd|rd|th)?\s*[:.\-–]*\s*(?:\S{1,3}\s*)?$/i],
    ['marker', /^\s*\d+\s*(st|nd|rd|th)?\s*(applicant|author|inventor)s?\s*[:.\-–]*\s*$/i],
    ['marker', /^\s*\(?\d{1,2}\s*[.)]?\s*$/],
    ['name', /^\s*(?:\d+\s*[.)]?\s*|[A-Z]\.\s+)?(?:applicant'?s?|author'?s?|inventor'?s?|co-?inventor|student'?s?|full|first|your)?\s*name\s*(?:of\s+(?:the\s+)?(?:applicant|inventor|author))?\s*(?:[O0-9]{1,3})?\s*(?:[:\-–=]+\s*|\s+(?=(?:dr|prof|mr|mrs|ms)\.?\s?[A-Z]|[A-Z][a-z]+\s+[A-Z]))/i],
    ['name', /^\s*(?:applicant'?s?\s+|author'?s?\s+|inventor'?s?\s+)?name\s*[:\-–=]*\s*$/i],
    ['desig', /^\s*(?:designation|post|position held|current position|present position|role|rank|job title)\s*(?:[:\-–=]+\s*|\s+(?=[A-Z]))/i],
    ['dept', /^\s*(?:department|dept\.?|discipline|branch)\s*(?:name)?\s*(?:[:\-–=]+\s*|\s+(?!of\b)(?=[A-Z]))/i],
    ['inst', /^\s*(?:college\s*\/\s*(?:university|institute)|institute\s*\/\s*(?:university|college)|\w{3,12}\s*\/\s*college|university\s*\/\s*\w{3,10}|university|college|institute|institution|organi[sz]ation|affiliation|employer|company|name of (?:the )?(?:institute|institution|college|university|organi[sz]ation))\s*(?:name)?\s*(?:[:\-–=]+\s*|\s+name\s+)/i],
    ['addr', /^\s*(?:(?:permanent|present|residential|official|office|postal|communication|correspondence|complete|full)\s+)?address(?:\s+(?:of|for)\s+[\w /]+?)?\s*(?:\(.*?\))?\s*[:\-–=]+\s*/i],
    ['addr', /^\s*address\s*$/i],
    ['email', /^\s*e-?\s?mail(?:\s*id)?\s*[:\-–=]*\s*/i],
    ['phone', /^\s*(?:mobile|mob\.?|phone|ph\.?|contact|cell|whatsapp|tel\.?)(?:\s*(?:no\.?|number))?\s*[:\-–=]*\s*/i],
    ['pin', /^\s*(?:pin\s*code|pincode|pin|postal code|zip(?:\s*code)?)\s*(?:no\.?)?\s*[:\-–=]*\s*(?=\d)/i],
    ['district', /^\s*(?:district|dist\.?|distt\.?)\s*[:\-–=]*\s*/i],
    ['state', /^\s*state\s*[:\-–=]+\s*/i],
    ['city', /^\s*(?:city|town|village|tehsil|taluka)\s*[:\-–=]+\s*/i],
    ['gender', /^\s*(?:gender|sex)\s*[:\-–=]*\s*/i],
    ['nation', /^\s*(?:nationality|country)\s*[:\-–=]+\s*/i],
    ['sig', /^\s*signature\b.*$/i],
    ['skip', /^\s*(?:uid|registration|reg\.?|roll|enrol+ment|employee|emp\.?|aadhaa?r|pan|orcid|id)\s*(?:\/\s*\w+\s*)?(?:no\.?|number|id)?\s*[:\-–=]+/i],
    ['qual', /^\s*(?:qualification|degree|education)\s*[:\-–=]+\s*/i],
  ];
  const NOISE = [/for\s?w\w{0,3}\s?d?ed/i, /^\s*(?:position|possion|postion)\b(?!\s*(?:no\.?)?\s*[-:#]?\s*\d)/i, /^\s*\d*\.?\s*title\s*:/i, /^\s*id\s*[>:]?\s*$/i, /message was deleted/i, /^\s*(so|no|ww|wv)\s*[:.=]*\s*$/i, /^\s*~/, /forwarded/i, /^\s*new indian patent\s*$/i, /^\s*(details of|invention disclosure|title\s*:|internal inventor|external inventor|all fields)/i, /mandatory/i];
  const DESIG = /\b(professor|prof\.|lecturer|scholar|student|head\b|hod\b|dean|director|engineer|scientist|fellow|assistant|associate|principal|faculty|teacher|researcher|research scholar|registrar|doctor|consultant|surgeon|resident|intern|officer|manager|coordinator|chairperson|vice[- ]chancellor|chancellor|pg\b|ug\b|b\.?\s?tech|m\.?\s?tech|phd|ph\.d)\b/i;
  const QUAL = /^\s*(?:mds|bds|mbbs|md|ms|m\.?\s?d\.?s|b\.?\s?d\.?s|ph\.?\s?d|m\.?\s?phil|m\.?\s?sc|b\.?\s?sc|m\.?\s?tech|b\.?\s?tech|m\.?\s?e|b\.?\s?e|mba|bba|m\.?\s?pharm|b\.?\s?pharm|pharm\.?\s?d|m\.?\s?a|b\.?\s?a|m\.?\s?com|b\.?\s?com|llm|llb|net|set|gate|frcs|mrcs|dnb|mch|dm)\b[\s,.(]/i;
  const INST = /\b(university|college|institute|institution|school|academy|hospital|centre|center|vidyalaya|vidyapeeth|vishwavidyalaya|mahavidyalaya|polytechnic|laboratory|labs?\b|ltd|limited|pvt|corporation|foundation|trust|sanstha|campus|iit|nit|iiit|aiims)\b/i;
  const GEN = s => { const m = lc(s).match(/\b(male|female|m|f|other|others|transgender)\b/); return m ? ({ male: 'M', m: 'M', female: 'F', f: 'F' }[m[1]] || 'O') : ''; };
  const NOTNAME = /\b(department|dept|school|faculty|centre|center|division|laboratory|lab|section|unit|e-?mail|phone|mobile|list|contributors?|application|patent|design|invention|title|method|system|device|apparatus|machine|spoon|dt|district|details?|form|sheet|annexure|grant|applicants?|authors?|inventors?)\b/i;
  const stripMarks = s => String(s).replace(/(?<=[a-z.])\s*[\d,*†‡#]+\s*$/i, '').trim();
  const looksName = s => { s = stripMarks(s.trim()); if (NOTNAME.test(s)) return false; const w = s.replace(/^(dr|prof|mr|mrs|ms|miss|er|shri|smt)\.?\s*/i, '').split(/\s+/); return w.length >= 1 && w.length <= 6 && !/\d|@|,/.test(s) && /^[\p{L}.' -]+$/u.test(s) && !DESIG.test(s) && !INST.test(s) && (!findState(s) || /^(dr|prof|mr|mrs|ms|miss|er|shri|smt)\b\.?\s/i.test(s)); };

  function cleanLine(t) {
    return String(t).replace(/\u00a0/g, ' ').replace(/\s*\b\d{1,2}[:.]\d{2}\s*(?:am|pm)\b\s*$/i, '').replace(/[|]+\s*$/, '').replace(/[,;]+\s*$/, '').replace(/\s*\b\d{3,4}\s*(?:am|pm)\s*$/i, '').replace(/\s+/g, ' ').trim();
  }
  const junk = t => { if (!t) return true; const letters = (t.match(/\p{L}/gu) || []).length; if (letters < 2 && !/\d{6}/.test(t)) return true; if (NOISE.some(r => r.test(t))) return true;
    return letters / t.replace(/\s/g, '').length < 0.45 && !/\d{3}\s?\d{3}/.test(t); };

  // blocks: [{type:'text', text}, {type:'image', id}] in reading order
  function parse(blocks) {
    const recs = []; let cur = null, pending = null, last = null;
    const start = () => { cur = { name: '', desig: [], dept: [], inst: [], addr: [], pin: '', district: '', state: '', city: '', gender: '', country: '', email: '', phone: '', sig: null, sigs: [], extra: [] }; recs.push(cur); pending = null; return cur; };
    const put = (field, val) => {
      val = cleanLine(val).replace(/^[\s:\-–=]+/, '').trim();
      last = null;
      if (!val) { pending = field; return; }
      if (!cur || (field === 'name' && cur.name)) start();
      else if (field === 'name' && !cur.name && !cur.sigs.length) { cur.addr = []; cur.inst = []; cur.desig = []; cur.dept = []; }
      switch (field) {
        case 'name': {   // "Dr Diwakar, Associate Professor" or trailing (Designation)
          val = stripMarks(val);
          const m = val.match(/^([^,(]+?)\s*[,(]\s*(.+?)\)?$/);
          if (m && looksName(m[1]) && DESIG.test(m[2])) { cur.name = cleanName(m[1]); cur.desig.push(m[2]); } else cur.name = cleanName(val);
          pending = null; break; }
        case 'desig': cur.desig.push(val); pending = 'desig'; last = { arr: cur.desig }; break;
        case 'dept': {   // "School of CSE, Bennett University, Greater Noida" → department + address
          const bits = val.split(/\s*,\s*/); const k = bits.findIndex((b, i) => i > 0 && INST.test(b));
          if (k > 0) { cur.dept.push(bits.slice(0, k).join(', ')); cur.addr.push(bits.slice(k).join(', ')); last = { arr: cur.addr }; }
          else { cur.dept.push(val); last = { arr: cur.dept }; }
          pending = 'dept'; break; }
        case 'inst': cur.inst.push(val); pending = 'addr'; last = { arr: cur.inst }; break;
        case 'addr': cur.addr.push(val); pending = 'addr'; last = { arr: cur.addr }; break;
        case 'pin': { const p = val.replace(/\s/g, '').match(/\d{6}/); if (p) cur.pin = p[0]; pending = null; break; }
        case 'district': cur.district = tidyCase(val.replace(/^(district|dist\.?|distt\.?)\s*/i, '')); pending = null; break;
        case 'state': cur.state = findState(val) || tidyCase(val); pending = null; break;
        case 'city': cur.city = tidyCase(val); pending = null; break;
        case 'gender': cur.gender = GEN(val); pending = null; break;
        case 'email': cur.email = val.replace(/\s+/g, ''); pending = null; break;
        case 'phone': cur.phone = val; pending = null; break;
        default: pending = null;
      }
    };
    for (const b of blocks) {
      if (b.type === 'image') { if (!cur) start(); cur.sigs.push(b.id); continue; }
      if (b.type === 'break') { if (cur && cur.name) { cur = null; pending = null; } continue; }   // new table / new page section
      const lines = String(b.text).split(/\n/).map(cleanLine).map(x => x.replace(/^(\s*(?:\d{1,2}\s*[.)]\s*)?)(prof|dr|mr|mrs|ms)\.?\s*\((?:dr|prof)\.?\)\s*/i, (m, a, t) => a + t[0].toUpperCase() + t.slice(1).toLowerCase() + '. ')).flatMap(x => {
        let m = x.match(/^\s*((?:author|applicant|inventor|co-?inventor)\s*[-#]?\s*\d{1,2})\s*:?\s*(?=[A-Za-z])(.+)$/i); if (m) return [m[1], m[2]];
        m = x.match(/^(.*?[\p{L}.])\s+([\w.+-]+@[\w.-]+\.\w+)\s*$/u); if (m && looksName(m[1])) return [m[1], m[2]];
        return [x]; });
      for (let t of lines) {
        if (/^\s*\(?\d{1,2}\s*[.)]?\s*$/.test(t)) { if (cur && cur.name) cur = null; pending = 'name?'; last = null; continue; }   // "1" alone: next person
        if (junk(t)) continue;
        if (last && /^(?:[a-z]|(?:and|of|&|at|in|for)\b)/.test(t) && !/@/.test(t)) { last.arr[last.arr.length - 1] += ' ' + t; continue; }
        let hit = null;
        for (const [f, re] of L) { const m = t.match(re); if (m) { hit = [f, t.slice(m[0].length)]; break; } }
        if (hit) {
          const [f, v] = hit;
          if (f === 'marker') { if (cur && cur.name) cur = null; pending = 'name?'; last = null; continue; }
          if (f === 'sig') { pending = null; last = null; continue; }
          if (f === 'nation') { const c = findCountry(v.replace(/[.,;]+$/, '')); if (cur && c && c !== 'India') cur.country = c; pending = null; continue; }
          if (f === 'skip' || f === 'qual') { pending = null; continue; }
          if (f === 'email' && !v) { pending = 'email'; continue; }
          put(f, v); continue;
        }
        // no label
        if (/^\s*(?:author|applicant|inventor|co-?inventor)\s*[-#]?\s*\d{1,2}\s*:?\s*$/i.test(t)) { cur = null; pending = 'name?'; continue; }
        // "Dr. A B (Professor), Institute, City, State, PIN"  or  "1. Dr. A B (Dept of X, Institute"
        { const m = t.match(/^\s*(?:\d{1,2}\s*[.)]\s*)?([^,(:]{3,60}?)\s*\((.*)$/);
          if (m && looksName(m[1]) && (/^(dr|prof|mr|mrs|ms|miss|shri|smt)\b/i.test(m[1].trim()) || m[1].trim().split(/\s+/).length >= 2)) {
            const inner = m[2].split(')')[0], rest = (m[2].includes(')') ? m[2].slice(m[2].indexOf(')') + 1) : '').replace(/^[\s,]+/, '');
            cur = null; put('name', m[1]);
            if (m[2].includes(')') && (DESIG.test(inner) || !INST.test(inner))) { if (inner) cur.desig.push(inner); } else if (inner) { cur.addr.push(inner); last = { arr: cur.addr }; }
            if (rest) { cur.addr.push(rest); last = { arr: cur.addr }; }
            pending = 'addr'; continue; } }
        { const m = t.match(/^\s*\d{1,2}\s*[.)]\s+(.+)$/); if (m && looksName(m[1])) { if (cur && cur.name) cur = null; put('name', m[1]); continue; } }
        if (cur && cur.name && (cur.addr.length || cur.inst.length || cur.dept.length || cur.desig.length || /^(dr|prof|mr|mrs|ms|miss|shri|smt)\b\.?\s?\S/i.test(t)) && looksName(t) &&
            (/^(dr|prof|mr|mrs|ms|miss|shri|smt|km|kumari)\b\.?\s?/i.test(t) || (/^([A-Z][a-z]+\.?\s+){1,4}[A-Z][a-z]+\s*[\d,*]*$/.test(t.trim()) && !/[,:]/.test(t)))) { cur = null; put('name', t); continue; }
        if (/@/.test(t) && !/\s\w+\s\w+\s/.test(t)) { if (cur) cur.email = cur.email || t.replace(/\s/g, ''); continue; }
        if (/^\+?[\d\s()-]{10,16}$/.test(t)) { if (cur) cur.phone = cur.phone || t; continue; }
        if (/^\s*(male|female|other|m|f)\s*$/i.test(t)) { if (cur) cur.gender = GEN(t); continue; }
        if (pending === 'email' || pending === 'phone') pending = null;
        if (pending === 'name' || pending === 'name?' || !cur || (!cur.name && looksName(t))) {
          if (looksName(t) || pending === 'name') { put('name', t); continue; }
        }
        if (!cur) start();
        // "MDS Prosthodontics. Assistant professor in the Department of … at Dasmesh Institute …"
        if (DESIG.test(t) && !cur.addr.length && !cur.inst.length && (/\b(in|at)\s+the\b|\bat\s+[A-Z]/.test(t) || QUAL.test(t + ' '))) {
          let d = t.replace(/^.*?\b(?=(?:(?:assistant|associate|asst\.?|assoc\.?|senior|junior)\s+)?(?:professor|lecturer|scholar|student|head|dean|director|principal|scientist|engineer|resident|consultant|research))/i, '');
          d = d.replace(/\s+in\s+the\s+/i, ', ').replace(/\s+at\s+/i, ', ').replace(/\.\s*$/, '');
          if (d && d !== t || DESIG.test(d)) { cur.desig.push(d); pending = 'desig'; last = { arr: cur.desig }; continue; }
        }
        if (QUAL.test(t + ' ') && !INST.test(t)) continue;                                          // MDS Oral and Maxillofacial surgery
        if (/^\(.*\)$/.test(t) || (/^\(/.test(t) && DESIG.test(t))) { cur.desig.push(t.replace(/^\(|\)$/g, '')); pending = 'paren'; last = null; continue; }
        if (pending === 'paren' && !/\)$/.test(cur.desig[cur.desig.length - 1] || ')')) { cur.desig[cur.desig.length - 1] += ' ' + t.replace(/\)$/, ''); continue; }
        if (/^\s*(pin\s*code|pin)\b/i.test(t) || /^\s*\d{3}\s?\d{3}\s*$/.test(t)) { cur.pin = t.replace(/\D/g, '').slice(0, 6); continue; }
        if (pending === 'desig' && DESIG.test(t) && !cur.addr.length) { cur.desig.push(t); last = { arr: cur.desig }; continue; }
        if (pending === 'dept' && !INST.test(t)) { cur.dept.push(t); continue; }
        // "Assistant Professor of Chemistry, PG & Research Department of …": designation first, the rest goes on
        if (!cur.addr.length && !cur.inst.length && /,/.test(t)) { const ps = t.split(/,\s*/); if (DESIG.test(ps[0]) && !INST.test(ps[0]) && ps[0].split(/\s+/).length <= 7) { cur.desig.push(ps[0].trim()); t = ps.slice(1).join(', ').replace(/^[,\s]+|[,\s]+$/g, ''); pending = 'desig'; if (!t) continue; } }
        if (!cur.addr.length && !cur.inst.length && DESIG.test(t) && !INST.test(t) && t.split(/\s+/).length <= 8) { cur.desig.push(t); pending = 'desig'; continue; }
        if (/^department\b/i.test(t) && !INST.test(t.replace(/^department/i, ''))) { cur.dept.push(t); continue; }
        // a lone town line after the address (e.g. "Mumbai") — keep as city
        if (cur.addr.length && !/,/.test(t) && t.split(/\s+/).length <= 3 && !/\d/.test(t) && !INST.test(t)) { const st = findState(t); if (st && lc(t).replace(/[^a-z& ]/g, '').trim() === lc(st)) cur.state = st; else cur.city = cur.city || tidyCase(t); continue; }
        cur.addr.push(t); pending = 'addr'; last = { arr: cur.addr };
      }
    }
    const key = n => lc(n).replace(/\b(dr|prof|mr|mrs|ms)\b\.?/g, '').replace(/[^a-z]/g, '');
    const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
      for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
    const same = (x, y) => { const a = key(x), b = key(y); return a === b || (a.length > 8 && b.length > 8 && lev(a, b) <= Math.max(1, Math.round(Math.min(a.length, b.length) / 8))); };
    const out = [];
    for (const r of recs.filter(r => r.name)) {
      const o = out.find(x => same(x.name, r.name));
      if (!o) { out.push(r); continue; }
      for (const k of Object.keys(r)) { if (Array.isArray(r[k])) { if (!o[k].length) o[k] = r[k]; else if (k === 'sigs') o.sigs.push(...r.sigs); } else if (!o[k]) o[k] = r[k]; }
    }
    return out.map(finish);
  }

  // split into address parts, pull out pin/state/district, tidy
  function finish(r) {
    let text = [...r.inst, ...r.addr].join(', ').replace(/(?<!\b(?:No|Dr|St|Rd|Opp|Nr|Ph|Govt|Pvt|Ltd|Co|Mr|Mrs|Ms|Prof|Smt|Tal|Dist|Distt|Sr|Jr|Bldg|Apt|Ave|Vill|Po|[A-Z]))\.\s+(?=[A-Z][a-z])/g, ', ');
    const desig = r.desig.join(', ');
    // a designation written inside the address line ("Assistant Professor LNIPE, …")
    const dm = text.match(/^((?:(?:assistant|associate|asst\.?|assoc\.?)\s+)?(?:professor|lecturer|scholar|student|head|dean|director|principal|scientist|engineer)(?:\s+and\s+head)?)\s+(?=[A-Z])/i);
    if (dm && !desig) { r.desig.push(dm[1]); text = text.slice(dm[0].length); }
    // a country written as the last part of the address ("…, Austin, Texas, USA")
    const cparts = text.split(/\s*[,;\n]\s*/).map(x => x.trim()).filter(Boolean);
    for (let i = cparts.length - 1; i >= 0 && i >= cparts.length - 2; i--) { const c = findCountry(cparts[i].replace(/\d+/g, '')); if (c) { if (c !== 'India' && !r.country) r.country = c; if (c === 'India' || c === r.country) { cparts.splice(i, 1); text = cparts.join(', '); } break; } }
    const abroad = !!r.country && r.country !== 'India';
    const pins = (text.replace(/(\d{3})\s(\d{3})\b/g, '$1$2').match(/\b[1-9]\d{5}\b/g) || []);
    if (!r.pin && pins.length) r.pin = pins[pins.length - 1];
    text = text.replace(/(\d{3})\s(\d{3})\b/g, '$1$2').replace(/\b[1-9]\d{5}\b/g, ' ').replace(/\bpin\s*(code)?\s*[:\-–]*/gi, ' ');
    const st = abroad ? r.state : (r.state || findState(text + ', ' + (r.city || '')) || stateFromPin(r.pin));
    if (st) r.state = st;
    let parts = text.split(/\s*[,;\n]\s*|\s+-\s+/).map(s => s.trim()).filter(Boolean);
    // drop state / country words; they are added once at the end
    parts = parts.map(p => { let q = p; for (const n of stateNames(r.state)) q = q.replace(new RegExp('(^|[^a-z])' + n.replace(/[.&]/g, '\\$&') + '(?=[^a-z]|$)', 'i'), '$1 ');
      if (SHORT[r.state]) q = q.replace(new RegExp('(^|[^A-Za-z])' + SHORT[r.state] + '\\.?(?=[^A-Za-z]|$)'), '$1 ');
      return q.replace(/\bindia\b\.?/i, ' ').replace(/^[\s.\-–:]+|[\s.\-–:]+$/g, '').trim(); }).filter(Boolean);
    // keep "Faridkot, Punjab" inside the designation bracket as written
    parts = parts.map(p => p.replace(/^(district|dist\.?|distt\.?)\s+/i, ''));
    parts = parts.map(tidyAddress).flatMap(p => p.split(/\s*,\s*/)).map(p => p.replace(/[.\s]+$/, '')).filter(Boolean);
    // remove repeats ("Patna, Patna")
    parts = parts.filter((p, i) => parts.findIndex(q => lc(q) === lc(p)) === i);
    if (r.city && findState(r.city) && lc(r.city).replace(/[^a-z ]/g, '').trim() === lc(findState(r.city))) r.city = '';
    if (r.city && !parts.some(p => lc(p).includes(lc(r.city)))) parts.push(r.city);
    return {
      name: r.name, gender: r.gender, email: r.email, phone: r.phone, sigs: r.sigs,
      desig: [...r.desig.map(d => tidyAddress(/^\(/.test(d) ? d.replace(/^\(|\)$/g, '') : d).replace(/\s+(?:in\s+the|at)\s+(?=[A-Z])/g, ', ').replace(/\bHead of,?\s+(?=Department)/i, 'Head, ').replace(/\bHead of$/i, 'Head').replace(/[.\s]+$/, '')), ...r.dept.map(d => { d = tidyAddress(d).replace(/[.\s]+$/, ''); return /^department|^school|^centre|^faculty/i.test(d) ? d : 'Department of ' + d; })].join(', '),
      parts, pin: r.pin, state: r.state, district: r.district, country: r.country || '',
    };
  }

  // ---------- final lines ----------
  const lev2 = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
  const near = (x, y) => { const a = lc(x).replace(/[^a-z0-9]/g, ''), b = lc(y).replace(/[^a-z0-9]/g, ''); return a === b || (a.length >= 6 && b.length >= 6 && Math.abs(a.length - b.length) <= 2 && lev2(a, b) <= 2); };
  function withDistrict(a, kind) {
    let parts = a.parts.filter((p, i, arr) => !arr.some((q, j) => j > i && near(p, q)));   // OCR repeats ("Greater Nosda, Greater Noida"): keep the later one
    const d = a.district;
    if (d) parts = parts.map(p => near(p, d) ? d : p);   // "Greater Nosda" (OCR) → "Greater Noida"
    if (d) {
      // "Gurunanak Pura East Jalandhar" → "Gurunanak Pura East, Jalandhar"
      parts = parts.flatMap(p => { const m = p.match(new RegExp('^(.+?\\s)(' + d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')$', 'i')); return m && !/,/.test(m[1]) && m[1].trim().split(/\s+/).length >= 2 ? [m[1].trim(), d] : [p]; });
      const i = parts.findIndex(p => lc(p) === lc(d));
      if (kind === 'utility') { if (i >= 0) parts[i] = 'District ' + d; else parts.push('District ' + d); }
      else if (i < 0 && !parts.some(p => new RegExp('(^|[^a-z])' + d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z]|$)', 'i').test(p))) parts.push(d);
    }
    return parts;
  }
  const foreign = a => !!a.country && lc(a.country) !== 'india';
  function line(a, kind) {
    const parts = withDistrict(a, kind);
    const tail = foreign(a) ? [[a.state, a.pin].filter(Boolean).join(' '), a.country].filter(Boolean).join(', ') : [a.state, a.pin].filter(Boolean).join(' – ');
    const addr = [...parts, tail].filter(Boolean).join(', ').replace(/\s+,/g, ',');
    return `${a.name}${a.desig ? ` (${a.desig})` : ''}${addr ? ', ' + addr : ''}.`.replace(/\.\.$/, '.');
  }
  // for the filing apps: "Name (address with district and state – pin) (M)"
  function filingLine(a, kind) {
    const addr = [...(a.desig ? [a.desig] : []), ...withDistrict(a, kind), foreign(a) ? [[a.state, a.pin].filter(Boolean).join(' '), a.country].filter(Boolean).join(', ') : [a.state, a.pin].filter(Boolean).join(' – ')].filter(Boolean).join(', ');
    return `${a.name} (${addr})` + (a.gender ? ` (${a.gender})` : '');
  }
  function missing(a, kind) {
    const m = [];
    if (!a.parts.length) m.push('address');
    if (!foreign(a)) { if (!a.pin) m.push('pin'); if (!a.state) m.push('state'); if (kind === 'utility' && !a.district) m.push('district'); }
    return m;
  }
  // state from the pin code (first digits), no internet needed
  function stateFromPin(pin) {
    pin = String(pin || ''); if (!/^[1-9]\d{5}$/.test(pin)) return '';
    const p3 = +pin.slice(0, 3), p2 = +pin.slice(0, 2);
    const t3 = { 160: 'Chandigarh', 194: 'Ladakh', 403: 'Goa', 605: 'Puducherry', 737: 'Sikkim', 744: 'Andaman and Nicobar Islands', 682: 'Kerala' };
    if (t3[p3]) return t3[p3];
    if ((p3 >= 246 && p3 <= 249) || p3 === 262 || p3 === 263) return 'Uttarakhand';
    if (p3 >= 814 && p3 <= 835) return 'Jharkhand';
    if (p3 >= 790 && p3 <= 792) return 'Arunachal Pradesh'; if (p3 >= 793 && p3 <= 794) return 'Meghalaya'; if (p3 === 795) return 'Manipur';
    if (p3 === 796) return 'Mizoram'; if (p3 >= 797 && p3 <= 798) return 'Nagaland'; if (p3 === 799) return 'Tripura';
    const t2 = { 11: 'Delhi', 12: 'Haryana', 13: 'Haryana', 14: 'Punjab', 15: 'Punjab', 16: 'Punjab', 17: 'Himachal Pradesh', 18: 'Jammu and Kashmir', 19: 'Jammu and Kashmir',
      30: 'Rajasthan', 31: 'Rajasthan', 32: 'Rajasthan', 33: 'Rajasthan', 34: 'Rajasthan', 36: 'Gujarat', 37: 'Gujarat', 38: 'Gujarat', 39: 'Gujarat',
      40: 'Maharashtra', 41: 'Maharashtra', 42: 'Maharashtra', 43: 'Maharashtra', 44: 'Maharashtra', 45: 'Madhya Pradesh', 46: 'Madhya Pradesh', 47: 'Madhya Pradesh', 48: 'Madhya Pradesh', 49: 'Chhattisgarh',
      50: 'Telangana', 51: 'Andhra Pradesh', 52: 'Andhra Pradesh', 53: 'Andhra Pradesh', 56: 'Karnataka', 57: 'Karnataka', 58: 'Karnataka', 59: 'Karnataka',
      60: 'Tamil Nadu', 61: 'Tamil Nadu', 62: 'Tamil Nadu', 63: 'Tamil Nadu', 64: 'Tamil Nadu', 67: 'Kerala', 68: 'Kerala', 69: 'Kerala',
      70: 'West Bengal', 71: 'West Bengal', 72: 'West Bengal', 73: 'West Bengal', 74: 'West Bengal', 75: 'Odisha', 76: 'Odisha', 77: 'Odisha', 78: 'Assam',
      80: 'Bihar', 81: 'Bihar', 82: 'Bihar', 83: 'Bihar', 84: 'Bihar', 85: 'Bihar' };
    if (p2 >= 20 && p2 <= 28) return 'Uttar Pradesh';
    return t2[p2] || '';
  }
  const api = { findCountry, COUNTRIES, stateFromPin, parse, line, filingLine, missing, findState, tidyCase, tidyAddress, cleanName, STATES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Parse = api;
})(typeof window !== 'undefined' ? window : this);
