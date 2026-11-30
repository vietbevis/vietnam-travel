const notices = require('../../helpers/admin-notification.helper');
module.exports.list = async (req, res) => {
  const data = await notices.list(req.account.id, req.permissions, req.query, res.app.locals.pathAdmin || global.pathAdmin);
  const status = data.code === 'error' ? 400 : 200;
  if (req.accepts(['html', 'json']) === 'json') return res.status(status).json(data);
  return res.status(status).render('admin/pages/notification-list', { ...data, pageTitle: 'Thông báo' });
};
module.exports.count = async (req, res) => res.json({ code: 'success', unread: await notices.count(req.account.id, req.permissions) });
module.exports.read = async (req, res) => {
  if (!await notices.readOne(req.account.id, req.permissions, req.params.id)) return res.status(404).json({ code: 'error', message: 'Không tìm thấy thông báo.' });
  return res.json({ code: 'success' });
};
module.exports.readAll = async (req, res) => {
  if (!req.body || Object.keys(req.body).some(key => key !== 'before') || !await notices.readAll(req.account.id, req.permissions, req.body.before)) return res.status(400).json({ code: 'error', message: 'Mốc đánh dấu đã đọc không hợp lệ.' });
  return res.json({ code: 'success' });
};
