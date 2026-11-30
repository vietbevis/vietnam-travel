const { Server } = require('socket.io');
const parseCookies = require('cookie-parser')();
const token = require('./admin-token.helper');
const notifications = require('./admin-notification.helper');
let io, namespace, interval;
async function current(socket) {
  try {
    const decoded = token.decode(socket.data.credential);
    if (!Number.isFinite(decoded.exp) || decoded.exp * 1000 <= Date.now()) return null;
    const context = await token.resolve(decoded);
    return context && notifications.canReceiveNotifications(context.role.permissions) ? context : null;
  } catch { return null; }
}
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return req.headers['sec-fetch-site'] === 'same-origin';
  try {
    const parsed = new URL(origin);
    return ['http:', 'https:'].includes(parsed.protocol) && parsed.origin === origin && parsed.host.toLowerCase() === req.headers.host?.toLowerCase();
  } catch { return false; }
}
async function changed(accountId) {
  if (!namespace) return;
  await Promise.all([...namespace.sockets.values()].map(async socket => {
    if (accountId && socket.data.accountId !== String(accountId)) return;
    const context = await current(socket);
    if (!context) { socket.emit('notifications:reset'); socket.disconnect(true); return; }
    // A signal conveys no resource, amount or personal information; HTTP rechecks current permissions.
    socket.emit('notifications:changed', { changed: true });
  }));
}
async function attach(server) {
  if (io) throw new Error('Notification socket server already attached.');
  io = new Server(server, { serveClient: true, allowRequest: (req, done) => done(null, sameOrigin(req)), maxHttpBufferSize: 1024 });
  namespace = io.of('/admin-notifications');
  namespace.use(async (socket, next) => {
    parseCookies(socket.request, {}, async () => {
      socket.data.credential = socket.request.cookies?.token;
      const context = await current(socket);
      if (!context) return next(new Error('AUTH_REQUIRED'));
      socket.data.accountId = context.account.id;
      socket.data.expiresAt = context.decoded.exp * 1000;
      next();
    });
  });
  namespace.on('connection', socket => {
    const expire = setTimeout(() => { socket.emit('notifications:reset'); socket.disconnect(true); }, Math.min(2_000_000_000, Math.max(1, socket.data.expiresAt - Date.now())));
    expire.unref(); socket.on('disconnect', () => clearTimeout(expire));
    // Clients have no join/room/actor/permission event handlers or mutation grant here.
  });
  notifications.bus.on('change', changed);
  interval = setInterval(() => {
    if (namespace) for (const socket of namespace.sockets.values()) current(socket).then(context => {
      if (!context) { socket.emit('notifications:reset'); socket.disconnect(true); }
    }).catch(() => socket.disconnect(true));
  }, 5000); interval.unref();
  return io;
}
function disconnectToken(credential) {
  if (!credential || !namespace) return;
  for (const socket of namespace.sockets.values()) if (socket.data.credential === credential) { socket.emit('notifications:reset'); socket.disconnect(true); }
}
async function close() {
  notifications.stop(); notifications.bus.removeListener('change', changed); clearInterval(interval);
  if (io) { const previous = io; io = undefined; namespace = undefined; await new Promise(resolve => previous.close(resolve)); }
}
module.exports = { attach, close, disconnectToken, sameOrigin };
