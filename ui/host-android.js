// Android: the same window.host as on Windows, given by the app through window.Android (answers come back via window.__cb).
(function () {
  if (!window.Android || window.host) return;
  let n = 0; const waiting = {};
  window.__cb = (id, val) => { const f = waiting[id]; delete waiting[id]; if (f) f(val); };
  const call = (fn, ...args) => new Promise(res => { const id = 'c' + (++n); waiting[id] = res; Android[fn](id, ...args); });
  const J = t => { try { return JSON.parse(t); } catch (e) { return null; } };
  const ls = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { } } };
  const bytes = b64 => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
  const pngSize = u => ({ width: (u[16] << 24 | u[17] << 16 | u[18] << 8 | u[19]) >>> 0, height: (u[20] << 24 | u[21] << 16 | u[22] << 8 | u[23]) >>> 0 });
  async function zipSave(folder, files) {
    const z = new JSZip(); files.forEach(f => z.file(f.name, f.b64, { base64: true }));
    return call('save', folder.replace(/[\\/:*?"<>|]+/g, ' ').trim() + '.zip', await z.generateAsync({ type: 'base64' }));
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
    cfgGet: async () => { const k = ls.get('okey') || ''; return { hasKey: !!k, keyEnd: k.slice(-4), model: ls.get('omodel') || 'gpt-image-2', quality: ls.get('oquality') || 'high' }; },
    cfgSet: async v => { if (v.key != null) ls.set('okey', v.key || null); if (v.model) ls.set('omodel', v.model); if (v.quality) ls.set('oquality', v.quality); return true; },
    aiTest: async () => { try { const j = await api('GET', '/v1/models'); return { ok: true, imageModels: (j.data || []).map(m => m.id).filter(i => /image/.test(i)) }; } catch (e) { return { ok: false, error: e.message }; } },
    aiEdit: async o => {
      const f = new FormData(); f.append('model', ls.get('omodel') || 'gpt-image-2'); f.append('prompt', o.prompt); if (o.size) f.append('size', o.size);
      f.append('quality', ls.get('oquality') || 'high'); f.append('output_format', 'png'); f.append('n', '1');
      o.images.forEach((b, i) => f.append('image[]', new Blob([bytes(b)], { type: 'image/png' }), 'image' + (i + 1) + '.png'));
      try { const j = await api('POST', '/v1/images/edits', f); return { ok: true, b64: j.data[0].b64_json }; } catch (e) { return { ok: false, error: e.message }; }
    },
    openLink: async u => { Android.openLink(u); return true; },
    site: async name => { Android.site(name || ''); return true; },
    siteUrl: async (name, u) => { Android.siteUrl(name, u); return true; },
    gptRun: async o => J(await call('gptRun', JSON.stringify(o))) || { ok: false, error: 'No answer from ChatGPT.' },
    meshyStart: async j => J(await call('meshyStart', JSON.stringify(j))) || { ok: false, error: 'Meshy page not ready.' },
    meshyStatus: async () => J(await call('meshyStatus')),
    meshyView: async i => { const v = await call('meshyView', String(i)); return v || null; },
    fetchJSON: async u => J(await call('json', u)),
    googleText: q => call('google', q),
    save: (name, b64) => call('save', name, b64),
    saveFolder: (folder, files) => zipSave(folder, files),
    clearData: async () => { Android.clearData(); return true; },
    stop: async () => { Android.stop(); return true; },
    copy: async t => { Android.copy(String(t)); return true; },
    sheets: async o => {
      const views = o.views.map(b => { const u = bytes(b); return { buffer: u, ...pngSize(u) }; });
      const sig = o.sig ? (() => { const u = bytes(o.sig); return { buffer: u, ...pngSize(u) }; })() : null;
      const files = [];
      if (o.plain !== false) files.push({ name: "Representative sheet.docx", b64: await Sheet.buildSheet({ article: o.article, applicants: o.applicants, views }) });
      if (sig && o.withSig !== false) files.push({ name: "Representative sheet (with signatures).docx", b64: await Sheet.buildSheet({ article: o.article, applicants: o.applicants, views, sigImage: sig }) });
      const where = await zipSave('Design - ' + o.article, files.concat(o.extra || []));
      return { dir: where ? where + ' (ZIP: open it to get the Word files)' : '' };
    },
  };
})();
