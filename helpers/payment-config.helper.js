const { isIP } = require('node:net');
function origin(name, fallback) {
  const value = process.env[name] || (fallback && process.env[fallback]);
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('Invalid payment origin: ' + name);
  return url.origin;
}
function ip(req) {
  // Không tin x-forwarded-for tự khai; proxy loopback của ngrok không cần thay đổi trust proxy toàn website.
  const value = req.socket?.remoteAddress || req.connection?.remoteAddress || req.ip || '127.0.0.1';
  const normalized = value.replace(/^::ffff:/, '');
  return normalized === '::1' ? '127.0.0.1' : isIP(normalized) ? normalized : '127.0.0.1';
}
module.exports = { origin, ip };
