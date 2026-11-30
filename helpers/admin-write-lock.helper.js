const Role = require('../models/role.model');
const Account = require('../models/account-admin.model');
const { isCategoryId } = require('./category.helper');

// The actual referenced document is the serialization point. Both competing
// transactions must write it before checking membership/card state.
async function lock(Model, id, session) {
  if (!session?.inTransaction()) throw new Error('Admin document locks require a transaction session.');
  if (!isCategoryId(id)) return null;
  return Model.findOneAndUpdate({ _id: id }, { $inc: { __v: 1 } }, { session, new: true });
}
module.exports.lockRole = (id, session) => lock(Role, id, session);
module.exports.lockAccount = (id, session) => lock(Account, id, session);
