// Browser (HTML version): the same window.host as on Windows, given by the app through window.Android (answers come back via window.__cb).
(function () {
  if (window.Android || window.host || window.process) return;   // plain browser only
  const NOAUTO = 'To use ChatGPT here, install the Chrome extension (click “Chrome extension” at the top right). Or use your OpenAI key (Settings → “Use my OpenAI key”), or open ChatGPT in a new tab and paste the pictures and answer back.';
  const dl = (name, b64) => { const a = document.createElement('a'); a.href = 'data:application/octet-stream;base64,' + b64; a.download = name; document.body.appendChild(a); a.click(); a.remove(); return name; };
  const J = t => { try { return JSON.parse(t); } catch (e) { return null; } };
  const ls = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { } } };
  const bytes = b64 => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
  const pngSize = u => ({ width: (u[16] << 24 | u[17] << 16 | u[18] << 8 | u[19]) >>> 0, height: (u[20] << 24 | u[21] << 16 | u[22] << 8 | u[23]) >>> 0 });
  async function zipSave(folder, files) {
    const z = new JSZip(); files.forEach(f => z.file(f.name, f.b64, { base64: true }));
    return dl(folder.replace(/[\\/:*?"<>|]+/g, ' ').trim() + '.zip', await z.generateAsync({ type: 'base64' }));
  }
  // OpenAI API straight from the app page
  async function api(method, path, body) {
    const key = ls.get('okey'); if (!key) throw new Error('Add your OpenAI key in Settings first.');
    let r; try { r = await fetch('https://api.openai.com' + path, { method, headers: { Authorization: 'Bearer ' + key }, body }); } catch (e) { throw new Error('No internet connection to OpenAI.'); }
    const j = await r.json().catch(() => null);
    if (r.ok) return j;
    const msg = (j && j.error && j.error.message) || 'HTTP ' + r.status;
    if (r.status === 401) throw new Error('The OpenAI key is not right (or was deleted). Check it in Settings.');
    if (/quota|billing|credit/i.test(msg)) throw new Error('Your OpenAI account has no credit left. Add credit at platform.openai.com → Billing.');
    if (r.status === 429) throw new Error('OpenAI is busy or the limit per minute was reached. Wait a minute and try again.');
    throw new Error(msg);
  }
  window.host = {
    isWeb: true,
    cfgGet: async () => { const k = ls.get('okey') || ''; return { hasKey: !!k, keyEnd: k.slice(-4), model: ls.get('omodel') || 'gpt-image-2', quality: ls.get('oquality') || 'high' }; },
    cfgSet: async v => { if (v.key != null) ls.set('okey', v.key || null); if (v.model) ls.set('omodel', v.model); if (v.quality) ls.set('oquality', v.quality); return true; },
    aiTest: async () => { try { const j = await api('GET', '/v1/models'); return { ok: true, imageModels: (j.data || []).map(m => m.id).filter(i => /image/.test(i)) }; } catch (e) { return { ok: false, error: e.message }; } },
    aiEdit: async o => {
      const f = new FormData(); f.append('model', ls.get('omodel') || 'gpt-image-2'); f.append('prompt', o.prompt); if (o.size) f.append('size', o.size);
      f.append('quality', ls.get('oquality') || 'high'); f.append('output_format', 'png'); f.append('n', '1');
      o.images.forEach((b, i) => f.append('image[]', new Blob([bytes(b)], { type: 'image/png' }), 'image' + (i + 1) + '.png'));
      try { const j = await api('POST', '/v1/images/edits', f); return { ok: true, b64: j.data[0].b64_json }; } catch (e) { return { ok: false, error: e.message }; }
    },
    openLink: async u => { window.open(u, '_blank', 'noopener'); return true; },
    site: async () => true,
    siteUrl: async (name, u) => { window.open(u, '_blank', 'noopener'); return true; },
    gptRun: async () => ({ ok: false, error: NOAUTO }),
    meshyStart: async () => ({ ok: false, error: 'Meshy cannot be driven from the browser version. Use “I have the view pictures”.' }),
    meshyStatus: async () => null,
    meshyView: async () => null,
    fetchJSON: async u => { try { return await (await fetch(u)).json(); } catch (e) { return null; } },
    googleText: async () => '',
    save: async (name, b64) => dl(name, b64),
    saveFolder: (folder, files) => zipSave(folder, files),
    clearData: async () => { try { localStorage.clear(); } catch (e) { } return true; },
    stop: async () => true,
    copy: async t => { try { await navigator.clipboard.writeText(String(t)); } catch (e) { } return true; },
    sheets: async o => {
      const views = o.views.map(b => { const u = bytes(b); return { buffer: u, ...pngSize(u) }; });
      const sig = o.sig ? (() => { const u = bytes(o.sig); return { buffer: u, ...pngSize(u) }; })() : null;
      const files = [];
      if (o.plain !== false) files.push({ name: "Representative sheet.docx", b64: await Sheet.buildSheet({ article: o.article, applicants: o.applicants, views }) });
      if (sig && o.withSig !== false) files.push({ name: "Representative sheet (with signatures).docx", b64: await Sheet.buildSheet({ article: o.article, applicants: o.applicants, views, sigImage: sig }) });
      const where = await zipSave('Design - ' + o.article, files.concat(o.extra || []));
      return { dir: where ? where + ' (downloaded as a ZIP)' : '' };
    },
  };

  // ---- Chrome extension bridge: when the "Design Filing Studio" extension is installed, ChatGPT and Meshy work through it.
  // The bridge frame is only created when one of those buttons is first used (so nothing extra loads in the Wix editor).
  const EXT_ID = 'jmllkdeefjmfnminjiffcbpdjnnemhak';
  (function () {
    if (location.protocol === 'chrome-extension:') return;
    const wait = {}; let n = 0, fr = null, ready = null;
    window.addEventListener('message', e => { const d = e.data; if (!d || d.studioBridge !== 2 || !wait[d.id]) return; wait[d.id](d); delete wait[d.id]; });
    const raw = (fn, args, ms) => new Promise((res, rej) => { const id = ++n; wait[id] = d => d.ok ? res(d.v) : rej(new Error(d.v)); fr.contentWindow.postMessage({ studioBridge: 1, id, fn, args }, '*'); if (ms) setTimeout(() => { if (wait[id]) { delete wait[id]; rej(new Error('no answer')); } }, ms); });
    const connect = () => ready || (ready = new Promise(res => {
      fr = document.createElement('iframe'); fr.style.cssText = 'display:none;width:0;height:0;border:0'; fr.src = 'chrome-extension://' + EXT_ID + '/ui/bridge.html';
      fr.onload = async () => { for (let i = 0; i < 4; i++) { try { await raw('ping', [], 700); return res(true); } catch (e) { } } res(false); };
      setTimeout(() => res(false), 6000); document.body.appendChild(fr);
    }));
    window.host.extCheck = async () => connect();
    const via = (fn, fallback) => async (...a) => (await connect()) ? raw(fn, a) : fallback();
    const none = () => ({ ok: false, error: NOAUTO });
    Object.assign(window.host, {
      gptRun: via('gptRun', none), gptLatest: via('gptLatest', () => ({ ok: false })),
      meshyStart: via('meshyStart', () => ({ ok: false, error: 'Install the Design Filing Studio Chrome extension to use Meshy here, or use “I have the view pictures”.' })),
      meshyStatus: async () => ready && await ready ? raw('meshyStatus', []).catch(() => null) : null,
      meshyView: async i => ready && await ready ? raw('meshyView', [i]).catch(() => null) : null,
      stop: async () => ready && await ready ? raw('stop', []).catch(() => true) : true,
      focusSite: via('focusSite', () => true), siteUrl: via('siteUrl', () => true),
      site: async name => { if (name && name !== 'welcome' && await connect()) { try { await raw('focusSite', [name], 15000); } catch (e) { } } return true; },
    });
  })();
})();
