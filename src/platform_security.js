const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function persistentSecret(dataDir) {
  const configured = String(process.env.SESSION_SECRET || '').trim();
  if (configured && configured !== 'troque-essa-chave-em-producao') return configured;
  const secretPath = path.join(dataDir, '.session-secret');
  try {
    const existing = fs.readFileSync(secretPath, 'utf8').trim();
    if (existing.length >= 32) return existing;
  } catch (err) {}
  const generated = crypto.randomBytes(48).toString('base64url');
  fs.mkdirSync(dataDir, { recursive:true });
  fs.writeFileSync(secretPath, generated, { encoding:'utf8', mode:0o600 });
  return generated;
}

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "base-uri 'self'",
    "frame-ancestors 'self'",
    "object-src 'none'",
    "form-action 'self'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https://fonts.gstatic.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.tailwindcss.com https://cdn.jsdelivr.net",
    "connect-src 'self'"
  ].join('; '));
  next();
}

function sameOriginWriteGuard(req, res, next) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) return next();
  const fetchSite = String(req.get('sec-fetch-site') || '').toLowerCase();
  if (fetchSite === 'cross-site') return res.status(403).json({ ok:false, error:'Origem da solicitacao nao permitida.' });
  const origin = String(req.get('origin') || '').trim();
  if (!origin) return next();
  try {
    const expected = `${req.protocol}://${req.get('host')}`;
    if (new URL(origin).origin !== new URL(expected).origin) {
      return res.status(403).json({ ok:false, error:'Origem da solicitacao nao permitida.' });
    }
  } catch (err) {
    return res.status(403).json({ ok:false, error:'Origem da solicitacao invalida.' });
  }
  next();
}

function safeUploadPath(root, relativePath) {
  const absoluteRoot = path.resolve(root);
  const absoluteTarget = path.resolve(absoluteRoot, String(relativePath || '').replace(/^[/\\]+/, ''));
  if (absoluteTarget !== absoluteRoot && !absoluteTarget.startsWith(`${absoluteRoot}${path.sep}`)) return null;
  return absoluteTarget;
}

module.exports = { persistentSecret, securityHeaders, sameOriginWriteGuard, safeUploadPath };
