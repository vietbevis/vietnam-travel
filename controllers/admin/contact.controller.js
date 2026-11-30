const Contact = require('../../models/contact.model');
const { listPage, vietnamDate, escapeRegex, selectedIds, objectId } = require('../../helpers/admin-list.helper');
const transaction = require('../../helpers/mongo-transaction.helper');
module.exports.list = async (req, res) => {
  const page = await listPage(Contact, req.query, {
    where: { deleted: false }, dateField: 'createdAt', sort: { createdAt: -1, _id: -1 },
    search: value => [{ email: new RegExp(escapeRegex(value), 'i') }]
  });
  for (const row of page.rows) row.createdAtFormat = vietnamDate(row.createdAt);
  return res.status(page.listError ? 400 : 200).render('admin/pages/contact-list', {
    ...page, pageTitle: 'Thông tin liên hệ', contactList: page.rows
  });
};
async function remove(req, res, ids) {
  if (!ids) return res.status(400).json({ code: 'error', message: 'Danh sách liên hệ không hợp lệ.' });
  const changed = await transaction(async session => {
    const filter = { _id: { $in: ids }, deleted: false };
    if (await Contact.countDocuments(filter).session(session) !== ids.length) return false;
    const result = await Contact.updateMany(filter, { $set: { deleted: true, deletedBy: req.account.id, deletedAt: new Date() } }, { session });
    if (result.modifiedCount !== ids.length) throw new Error('CONTACT_WRITE_CONFLICT');
    return true;
  });
  if (!changed) return res.status(409).json({ code: 'error', message: 'Một liên hệ đã thay đổi hoặc không tồn tại. Vui lòng tải lại trang.' });
  req.flash('success', 'Xóa liên hệ thành công!');
  return res.json({ code: 'success' });
}
module.exports.deletePatch = (req, res) => remove(req, res, objectId(req.params.id) ? [req.params.id.toLowerCase()] : null);
module.exports.changeMultiPatch = (req, res) => {
  const body = req.body;
  const action = body?.option ?? body?.status;
  return remove(req, res, action === 'delete' && Object.keys(body).every(key => ['status', 'option', 'ids'].includes(key)) ? selectedIds(body.ids) : null);
};
