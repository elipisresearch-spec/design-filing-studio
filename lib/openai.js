// OpenAI image edits (ChatGPT's image model): send pictures + an instruction, get one picture back.
// Plain https + multipart so it works on the Windows 7 engine too.
const https = require('https');

function request(method, path, key, body, headers, timeoutMs) {
  return new Promise((resolve, reject) => {
    const req = https.request({ method, host: 'api.openai.com', path, headers: { Authorization: 'Bearer ' + key, ...headers }, timeout: timeoutMs || 300000 }, res => {
      const chunks = []; res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const txt = Buffer.concat(chunks).toString('utf8');
        let j = null; try { j = JSON.parse(txt); } catch (e) { }
        if (res.statusCode >= 200 && res.statusCode < 300) return resolve(j);
        const msg = (j && j.error && j.error.message) || ('HTTP ' + res.statusCode);
        const code = (j && j.error && (j.error.code || j.error.type)) || res.statusCode;
        reject(Object.assign(new Error(explain(res.statusCode, code, msg)), { status: res.statusCode, code }));
      });
    });
    req.on('timeout', () => req.destroy(new Error('No answer from OpenAI after 5 minutes. Please try again.')));
    req.on('error', e => reject(new Error(/ENOTFOUND|EAI_AGAIN/.test(e.code || '') ? 'No internet connection to OpenAI.' : e.message)));
    if (body) req.write(body);
    req.end();
  });
}
// plain words for the usual problems
function explain(status, code, msg) {
  if (status === 401) return 'The OpenAI key is not right (or was deleted). Check it in Settings.';
  if (code === 'insufficient_quota' || /quota|billing|credit/i.test(msg)) return 'Your OpenAI account has no credit left. Add credit at platform.openai.com → Billing.';
  if (status === 429) return 'OpenAI is busy or the limit per minute was reached. Wait a minute and try again.';
  if (code === 'moderation_blocked' || /safety|moderation|policy/i.test(msg)) return 'OpenAI refused this picture for its safety rules. ' + msg;
  if (/organization.*verif/i.test(msg)) return 'OpenAI asks you to verify your organisation before using this image model: platform.openai.com → Settings → Organization → Verify. ' + msg;
  return msg;
}

async function testKey(key) {
  const j = await request('GET', '/v1/models', key, null, {}, 20000);
  const ids = (j && j.data || []).map(m => m.id);
  return { ok: true, imageModels: ids.filter(i => /image/i.test(i)) };
}

// images: [{ name, buffer (png) }]
async function editImages({ key, model, prompt, images, size, quality }) {
  const B = '----studio' + Date.now().toString(16);
  const parts = [];
  const field = (n, v) => parts.push(Buffer.from(`--${B}\r\nContent-Disposition: form-data; name="${n}"\r\n\r\n${v}\r\n`));
  if (model) field('model', model);
  field('prompt', prompt);
  if (size) field('size', size);
  field('quality', quality || 'high');
  field('output_format', 'png');
  field('n', '1');
  images.forEach((im, i) => {
    parts.push(Buffer.from(`--${B}\r\nContent-Disposition: form-data; name="image[]"; filename="${(im.name || 'image' + (i + 1)).replace(/[^\w.-]+/g, '_')}.png"\r\nContent-Type: image/png\r\n\r\n`));
    parts.push(im.buffer); parts.push(Buffer.from('\r\n'));
  });
  parts.push(Buffer.from(`--${B}--\r\n`));
  const body = Buffer.concat(parts);
  const j = await request('POST', '/v1/images/edits', key, body, { 'Content-Type': 'multipart/form-data; boundary=' + B, 'Content-Length': body.length });
  const b64 = j && j.data && j.data[0] && j.data[0].b64_json;
  if (!b64) throw new Error('OpenAI did not send a picture back.');
  return b64;
}
module.exports = { testKey, editImages };
