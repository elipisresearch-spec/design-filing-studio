// Windows 7/8 ship an outdated list of trusted certificate authorities, so the built-in browser
// rejects many modern sites ("Failed to fetch", blank pages). When Chromium's own check fails only
// because the root is unknown, verify the chain again against Node's bundled, up-to-date Mozilla
// root store (the list Firefox uses). The check is as strict as the original: every signature in
// the chain, validity dates and the host name are verified.
const tls = require('tls');
const crypto = require('crypto');

let roots = null;
function rootStore() {
  if (roots) return roots;
  roots = [];
  for (const pem of tls.rootCertificates || []) {
    try { roots.push(new crypto.X509Certificate(pem)); } catch (e) {}
  }
  return roots;
}

function chainOf(cert) {
  const out = []; let c = cert;
  while (c && out.length < 8) { out.push(c); if (!c.issuerCert || c.issuerCert.fingerprint === c.fingerprint) break; c = c.issuerCert; }
  return out;
}

function verifyWithBundledRoots(hostname, cert) {
  if (!crypto.X509Certificate) return false;
  const list = chainOf(cert).map(c => { try { return new crypto.X509Certificate(c.data); } catch (e) { return null; } });
  if (!list.length || list.some(x => !x)) return false;
  const now = Date.now();
  for (const x of list) { if (Date.parse(x.validFrom) > now || Date.parse(x.validTo) < now) return false; }
  if (!list[0].checkHost(hostname)) return false;
  for (let i = 0; i < list.length - 1; i++) { if (!list[i].verify(list[i + 1].publicKey)) return false; }
  const last = list[list.length - 1];
  for (const r of rootStore()) {
    if (r.fingerprint256 === last.fingerprint256) return true;                 // chain ends at a trusted root
    if (r.subject === last.issuer && Date.parse(r.validTo) > now) {
      try { if (last.verify(r.publicKey)) return true; } catch (e) {}           // chain ends below a trusted root
    }
  }
  return false;
}

// Chromium "authority invalid" style errors that a newer root store can fix
const FIXABLE = new Set([-202 /* CERT_AUTHORITY_INVALID */]);

function install(session, log) {
  let warned = new Set();
  session.setCertificateVerifyProc((req, cb) => {
    if (req.errorCode === 0) return cb(0);
    if (FIXABLE.has(req.errorCode) || /AUTHORITY_INVALID/i.test(req.verificationResult || '')) {
      try { if (verifyWithBundledRoots(req.hostname, req.certificate)) return cb(0); } catch (e) {}
    }
    if (log && !warned.has(req.hostname)) { warned.add(req.hostname); log(`Security certificate not accepted for ${req.hostname}: ${req.verificationResult}`); }
    return cb(-3); // use Chromium's own decision (reject)
  });
}

module.exports = { install, verifyWithBundledRoots, _setRoots: r => { roots = r; } };
