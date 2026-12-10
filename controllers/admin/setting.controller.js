const SettingWebsiteInfo = require("../../models/setting-website-info.model")
const Role = require("../../models/role.model");
const AccountAdmin = require("../../models/account-admin.model");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const Joi = require("joi");
const { isCategoryId: isId } = require("../../helpers/category.helper");
const { loginEmail, newPassword } = require("../../validates/admin/credential-fields");
const { parseImageChanges, applyImageChange } = require("../../helpers/image-change.helper");
const { discardNewFormImages, writeWithFormImages } = require("../../middlewares/admin/image-upload.middleware");
const Card = require('../../models/card.model');
const { lockRole, lockAccount } = require('../../helpers/admin-write-lock.helper');
const { emailKey, emailMatch, lockEmail } = require('../../helpers/admin-email.helper');
const { paginate } = require('../../helpers/admin-pagination.helper');

const permissionConfig = require("../../config/permission");
const hasPermission = permissionConfig.hasPermission;
const permissionKeys = permissionConfig.permissionList.map(item => item.value);
const isManager = permissions => hasPermission(permissions, "role-edit") && hasPermission(permissions, "account-admin-edit");
const canDelegate = (actor, values) => values.every(value => hasPermission(actor, value)) &&
  permissionConfig.effectivePermissions(values).every(value => hasPermission(actor, value));
const canManageRole = (actor, values = []) => canDelegate(actor, values) && (!isManager(values) || isManager(actor));
const roleRef = id => new RegExp("^" + id + "$", "i");
const literal = value => new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
const textQuery = (value, max = 100) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const currentCardStatuses = ['issuing', 'active', 'locked'];
const cardFields = 'cardId status ownerId issuedAt activatedAt isCurrent';
const cardState = cards => cards.find(card => currentCardStatuses.includes(card.status)) || cards[0] || null;
const reject = (res, message) => res.json({ code: "error", message });

async function actorAtWrite(req, session) {
  // Requests authenticated by middleware have a Role. Lock both current
  // documents so a simultaneous revoke cannot authorize a stale mutation.
  if (!isId(req.account.role)) return req.permissions || [];
  const actor = await lockAccount(String(req.account.id), session);
  if (!actor || actor.deleted || actor.status !== 'active' || !isId(actor.role)) return [];
  if ((actor.sessionVersion ?? 0) !== (req.account.sessionVersion ?? 0) || actor.email !== req.account.email) return [];
  const context = require('../../helpers/admin-token.helper').context(req);
  if (context?.decoded.exp !== undefined && context.decoded.exp * 1000 <= Date.now()) return [];
  if (context && (actor.cardRequired || context.decoded.cardId !== undefined)) {
    const bound = await Card.findOneAndUpdate({ cardId: context.decoded.cardId, ownerId: String(actor._id),
      cardType: 'staff', status: 'active', isCurrent: true }, { $inc: { __v: 1 } }, { session, new: true });
    if (!bound) return [];
  }
  const role = await lockRole(actor.role, session);
  if (!role || role.deleted) return [];
  return permissionConfig.effectivePermissions(role.permissions).filter(value => hasPermission(req.permissions, value));
}

async function transaction(work) {
  const session = await mongoose.startSession();
  try { return await session.withTransaction(() => work(session)); }
  finally { await session.endSession(); }
}

async function canRemoveManagers(session, affected) {
  const roles = await Role.find({ deleted: false }).select("permissions").session(session).lean();
  const managerRoles = roles.filter(role => isManager(role.permissions)).map(role => roleRef(String(role._id)));
  const filter = { role: { $in: managerRoles }, status: "active", deleted: false };
  const rows = await AccountAdmin.find(filter).select("_id email password").session(session).lean();
  const managers = rows.filter(account => !loginEmail.required().validate(account.email).error &&
    /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(account.password || ""));
  if (!managers.some(row => !affected.has(String(row._id)))) return false;
  // Losing two different accounts concurrently must contend on the same manager set.
  await AccountAdmin.updateMany({ ...filter, _id: { $in: managers.map(row => row._id) } }, { $inc: { __v: 1 } }, { session });
  return true;
}

const { safeWebsiteUrl } = require('../../helpers/website-url.helper');
const socialUrl = Joi.string().trim().max(2048).allow('').custom((value, helpers) =>
  !value || safeWebsiteUrl(value) ? value : helpers.error('any.invalid'));
const websiteFields = Joi.object({
  websiteName: Joi.string().trim().max(150).allow(''),
  email: Joi.string().trim().email({ tlds: { allow: false } }).max(254).allow(''),
  phone: Joi.string().trim().max(30).allow(''),
  address: Joi.string().trim().max(300).allow(''),
  facebookUrl: socialUrl,
  youtubeUrl: socialUrl,
  zaloUrl: socialUrl,
  tiktokUrl: socialUrl,
  instagramUrl: socialUrl,
  bankAccountName: Joi.string().trim().max(150).allow(''),
  bankAccountNumber: Joi.string().trim().max(50).allow(''),
  bankName: Joi.string().trim().max(150).allow(''),
  imageChanges: Joi.string().max(16000),
  logo: Joi.valid('', 'null', null).strip(),
  favicon: Joi.valid('', 'null', null).strip(),
  bankQr: Joi.valid('', 'null', null).strip()
}).unknown(false);

module.exports.list = async (req, res) => {
  res.render("admin/pages/setting-list", {
    pageTitle: "Cài đặt chung"
  })
}

module.exports.websiteInfo = async (req, res) => {
  const settingWebsiteInfo = await SettingWebsiteInfo.findOne({}) || {};

  res.render("admin/pages/setting-website-info", {
    pageTitle: "Thông tin website",
    settingWebsiteInfo: settingWebsiteInfo
  })
}

module.exports.websiteInfoPatch = async (req, res) => {
  const rejectImage = async (status, message) => {
    await discardNewFormImages(req);
    return res.status(status).json({ code: 'error', message });
  };
  const { value, error } = websiteFields.validate(req.body || {});
  if (error) return rejectImage(200, "Thông tin website không hợp lệ.");
  const settingWebsiteInfo = await writeWithFormImages(req, () => SettingWebsiteInfo.findOne({}));
  const { imageChanges, ...update } = value;
  const changes = parseImageChanges(imageChanges, ['logo', 'favicon', 'bankQr']);
  if (!changes) return rejectImage(400, 'Yêu cầu cập nhật ảnh không hợp lệ.');
  const filter = { _id: settingWebsiteInfo?.id };
  const conflict = () => rejectImage(409, 'Ảnh đã thay đổi. Vui lòng tải lại trang.');
  for (const name of ['logo', 'favicon', 'bankQr']) {
    if (!applyImageChange({ name, changes, file: req.files?.[name]?.[0], current: settingWebsiteInfo, filter, update })) {
      return conflict();
    }
  }
  if(settingWebsiteInfo) {
    const result = await writeWithFormImages(req, () => SettingWebsiteInfo.updateOne(filter, { $set: update }));
    if (!result.matchedCount) return conflict();
  } else {
    const newRecord = new SettingWebsiteInfo(update);
    await writeWithFormImages(req, () => newRecord.save());
  }

  req.flash("success", "Cập nhật thành công!")

  res.json({
    code: "success"
  })
}

module.exports.accountAdminList = async (req, res) => {
  const filter = { deleted: false };
  const filters = {
    keyword: textQuery(req.query.keyword), status: textQuery(req.query.status),
    role: isId(req.query.role) ? req.query.role.toLowerCase() : '',
    positionCompany: textQuery(req.query.positionCompany, 100), cardState: textQuery(req.query.cardState)
  };
  if (filters.keyword) filter.$or = ['fullName', 'email', 'phone'].map(key => ({ [key]: literal(filters.keyword) }));
  if (['initial', 'active', 'inactive'].includes(filters.status)) filter.status = filters.status;
  if (filters.role) filter.role = roleRef(filters.role);
  if (filters.positionCompany) filter.positionCompany = filters.positionCompany;
  if (['never', 'history', ...currentCardStatuses].includes(filters.cardState)) {
    const cards = await Card.find({ cardType: 'staff' }).select('ownerId status').lean();
    const states = new Map();
    for (const card of cards) {
      const key = String(card.ownerId).toLowerCase();
      const state = states.get(key);
      if (!state || currentCardStatuses.includes(card.status)) states.set(key, card.status);
    }
    const ids = [...states].filter(([, status]) => filters.cardState === 'never' ||
      (filters.cardState === 'history' ? !currentCardStatuses.includes(status) : status === filters.cardState))
      .map(([id]) => id).filter(isId);
    filter._id = filters.cardState === 'never' ? { $nin: ids } : { $in: ids };
  }
  const pagination = paginate(req.query, await AccountAdmin.countDocuments(filter));
  const accountAdminList = await AccountAdmin
    .find(filter).select('-password').sort({ createdAt: "desc", _id: "desc" }).skip(pagination.skip).limit(pagination.limit);
  const [roleList, positions, cards] = await Promise.all([
    Role.find({ deleted: false }).select('name permissions').lean(),
    AccountAdmin.distinct('positionCompany', { deleted: false }),
    Card.find({ cardType: 'staff', ownerId: { $in: accountAdminList.map(item => roleRef(item.id)) } }).select(cardFields).sort({ createdAt: -1, _id: -1 }).lean()
  ]);
  const roles = new Map(roleList.map(role => [String(role._id), role]));
  for (const item of accountAdminList) {
    const role = roles.get(item.role?.toLowerCase());
    item.roleName = role?.name || 'Chưa có nhóm quyền';
    item.staffCard = cardState(cards.filter(card => card.ownerId.toLowerCase() === item.id));
    item.subjectEditable = canManageRole(req.permissions, role?.permissions);
  }

  res.render("admin/pages/setting-account-admin-list", {
    pageTitle: "Tài khoản quản trị",
    accountAdminList, pagination, filters, roleList: roleList.map(role => ({ ...role, id: String(role._id) })),
    positions: positions.filter(value => typeof value === 'string' && value).sort((a, b) => a.localeCompare(b, 'vi'))
  })
}

module.exports.accountAdminCreate = async (req, res) => {
  const roleList = await Role.find({
    deleted: false
  })

  res.render("admin/pages/setting-account-admin-create", {
    pageTitle: "Tạo tài khoản quản trị",
    roleList: roleList.filter(role => canManageRole(req.permissions, role.permissions))
  })
}

// Chỉ nhận đúng các trường form tài khoản gửi lên (dạng chuỗi).
// cardRequired, deleted, createdBy... do server quản lý, không bao giờ lấy từ body.
const ACCOUNT_FORM_FIELDS = ["fullName", "email", "phone", "role", "positionCompany", "status", "password"];
const accountFormData = (body) => {
  const data = {};
  for (const key of ACCOUNT_FORM_FIELDS) {
    if (body?.[key] === undefined) continue;
    if (typeof body[key] !== "string") return null;
    data[key] = body[key];
  }
  if (isId(data.role)) data.role = data.role.toLowerCase();
  if (data.email !== undefined) {
    data.email = emailKey(data.email);
    if (!data.email) return null;
  }
  if (data.password && newPassword.validate(data.password, { convert: false }).error) return null;
  return data;
}

const validStatus = status => status === undefined || ["initial", "active", "inactive"].includes(status);
const canUseRole = async (id, permissions, session) => {
  if (!isId(id)) return false;
  const row = session ? await lockRole(id, session) : await Role.findOne({ _id: id, deleted: false }).select('permissions').lean();
  return !!row && !row.deleted && canManageRole(permissions, row.permissions);
};

module.exports.accountAdminCreatePost = async (req, res) => {
  const data = accountFormData(req.body);

  if(!data?.email || !data.password || !validStatus(data.status) ||
      !await writeWithFormImages(req, () => canUseRole(data.role, req.permissions || []))) {
    await discardNewFormImages(req);
    res.json({
      code: "error",
      message: "Dữ liệu tài khoản không hợp lệ!"
    })
    return;
  }

  data.createdBy = req.account.id;
  data.updatedBy = req.account.id;
  data.avatar = req.file ? req.file.path : "";

  // Mã hóa mật khẩu với bcrypt
  const salt = await bcrypt.genSalt(10); // Tạo ra chuỗi ngẫu nhiên có 10 ký tự
  data.password = await bcrypt.hash(data.password, salt);

  let message;
  try {
    message = await writeWithFormImages(req, () => transaction(async session => {
      const actor = await actorAtWrite(req, session);
      if (!hasPermission(actor, 'account-admin-create') && isId(req.account.role)) return 'Quyền tạo tài khoản đã thay đổi. Vui lòng tải lại trang.';
      await lockEmail(data.email, session);
      if (await AccountAdmin.exists({ email: emailMatch(data.email) }).session(session)) return 'Email đã tồn tại trong hệ thống!';
      if (!await canUseRole(data.role, actor, session)) return 'Nhóm quyền không hợp lệ hoặc đã bị xóa.';
      await new AccountAdmin(data).save({ session });
    }));
  } catch (error) {
    if (error.code !== 11000) throw error;
    message = 'Email vừa được sử dụng. Vui lòng kiểm tra lại.';
  }
  if (message) { await discardNewFormImages(req); return reject(res, message); }

  req.flash("success", "Tạo tài khoản quản trị thành công!");

  res.json({
    code: "success"
  })
}

module.exports.accountAdminEdit = async (req, res) => {
  try {
    const roleList = await Role.find({
      deleted: false
    })
  
    const id = req.params.id;
    const accountAdminDetail = await AccountAdmin.findOne({
      _id: id,
      deleted: false
    })
  
    if(!accountAdminDetail) {
      res.redirect(`/${pathAdmin}/setting/account-admin/list`);
      return;
    }
  
    const currentRole = roleList.find(role => role.id === accountAdminDetail.role?.toLowerCase());
    const subjectEditable = canManageRole(req.permissions, currentRole?.permissions);
    const isOwnAccount = String(req.account.id) === accountAdminDetail.id;
    res.render("admin/pages/setting-account-admin-edit", {
      pageTitle: "Chỉnh sửa tài khoản quản trị",
      roleList: roleList.filter(role => role === currentRole || canManageRole(req.permissions, role.permissions)),
      accountAdminDetail, subjectEditable, isOwnAccount
    })
  } catch (error) {
    res.redirect(`/${pathAdmin}/setting/account-admin/list`);
  }
}

module.exports.accountAdminEditPatch = async (req, res) => {
  const id = req.params.id;
  const data = accountFormData(req.body);
  if (!isId(id) || !data || !validStatus(data.status)) {
    await discardNewFormImages(req);
    return reject(res, "Dữ liệu tài khoản không hợp lệ.");
  }
  const images = parseImageChanges(req.body?.imageChanges, ['avatar']);
  if (!images) {
    await discardNewFormImages(req);
    return res.status(400).json({ code: 'error', message: 'Yêu cầu cập nhật ảnh không hợp lệ.' });
  }
  data.updatedBy = req.account.id;
  if (data.password) data.password = await bcrypt.hash(data.password, 10);
  else delete data.password;
  let message;
  try { message = await writeWithFormImages(req, () => transaction(async session => {
    const actor = await actorAtWrite(req, session);
    if (!hasPermission(actor, 'account-admin-edit') && isId(req.account.role)) return 'Quyền sửa tài khoản đã thay đổi. Vui lòng tải lại trang.';
    const target = await lockAccount(id, session);
    if (!target || target.deleted) return "Không tìm thấy tài khoản.";
    const roleChanged = data.role !== undefined && data.role !== target.role?.toLowerCase();
    const statusChanged = data.status !== undefined && data.status !== target.status;
    const emailChanged = data.email !== undefined && data.email !== target.email;
    if (String(target._id) === String(req.account.id) && (roleChanged || statusChanged || emailChanged || data.password)) {
      return "Không được tự đổi nhóm quyền, trạng thái, email đăng nhập hoặc đặt lại mật khẩu tại đây.";
    }
    const before = isId(target.role) ? await Role.findOne({ _id: target.role, deleted: false }).session(session).lean() : null;
    if (!canDelegate(actor, before?.permissions || []) || (isManager(before?.permissions) && !isManager(actor))) {
      return "Nhóm quyền hiện tại của tài khoản vượt phạm vi được quản lý.";
    }
    if ((data.role !== undefined || data.status === 'active') && !await canUseRole(data.role ?? target.role, actor, session)) return "Nhóm quyền không hợp lệ.";
    if (data.email !== undefined || data.status === 'active') {
      const email = emailKey(data.email ?? target.email);
      if (!email) return 'Email đăng nhập không hợp lệ.';
      await lockEmail(email, session);
      if (await AccountAdmin.exists({ _id: { $ne: id }, email: emailMatch(email) }).session(session)) return 'Email đã tồn tại trong hệ thống!';
    }
    if (statusChanged && data.status === "active" &&
        (!isId(data.role ?? target.role) || loginEmail.required().validate(data.email ?? target.email).error ||
          (!data.password && typeof target.password !== "string"))) return "Tài khoản chưa đủ dữ liệu để kích hoạt.";
    const next = roleChanged ? await Role.findById(data.role).session(session).lean() : before;
    if (target.status === "active" && isManager(before?.permissions) &&
        ((statusChanged && data.status !== "active") || !isManager(next?.permissions)) &&
        !await canRemoveManagers(session, new Set([id.toLowerCase()]))) {
      return "Phải giữ ít nhất một quản trị viên có quyền quản lý hệ thống.";
    }
    const filter = { _id: id, deleted: false };
    const update = { ...data };
    if (!applyImageChange({ name: 'avatar', changes: images, file: req.file, current: target, filter, update })) {
      return "Ảnh đã thay đổi hoặc có thao tác xóa và thay cùng lúc. Vui lòng tải lại trang.";
    }
    const change = { $set: update };
    if (roleChanged || statusChanged || data.password || emailChanged) {
      change.$inc = { sessionVersion: 1 };
    }
    const result = await AccountAdmin.updateOne(filter, change, { session });
    if (!result.matchedCount) return "Ảnh hoặc tài khoản đã thay đổi. Vui lòng tải lại trang.";
  })); } catch (error) {
    if (error.code !== 11000) throw error;
    message = 'Email vừa được sử dụng. Vui lòng kiểm tra lại.';
  }
  if (message) {
    await discardNewFormImages(req);
    return reject(res, message);
  }
  req.flash("success", "Cập nhật tài khoản quản trị thành công!");
  return res.json({ code: "success" });
}

module.exports.roleList = async (req, res) => {
  const filter = { deleted: false };
  const filters = { keyword: textQuery(req.query.keyword) };
  if (filters.keyword) filter.$or = ['name', 'description'].map(key => ({ [key]: literal(filters.keyword) }));
  const pagination = paginate(req.query, await Role.countDocuments(filter));
  const roleList = await Role.find(filter).sort({ _id: 1 }).skip(pagination.skip).limit(pagination.limit);
  const members = await AccountAdmin.aggregate([
    { $match: { deleted: false, role: { $in: roleList.map(role => roleRef(role.id)) } } },
    { $group: { _id: { $toLower: '$role' }, count: { $sum: 1 } } }
  ]);
  const counts = new Map(members.map(row => [row._id, row.count]));
  for (const role of roleList) { role.memberCount = counts.get(role.id) || 0; role.subjectEditable = canManageRole(req.permissions, role.permissions); }

  res.render("admin/pages/setting-role-list", {
    pageTitle: "Nhóm quyền",
    roleList, pagination, filters
  })
}

module.exports.roleCreate = async (req, res) => {
  res.render("admin/pages/setting-role-create", {
    pageTitle: "Tạo nhóm quyền",
    permissionList: permissionConfig.permissionList,
    grantable: permissionConfig.effectivePermissions(req.permissions)
  })
}

const roleFields = Joi.object({
  name: Joi.string().trim().min(1).max(100).required(),
  description: Joi.string().trim().max(500).allow(''),
  permissions: Joi.array().items(Joi.string().valid(...permissionKeys)).unique().max(permissionKeys.length).required()
}).required().unknown(false);

module.exports.roleCreatePost = async (req, res) => {
  const { value, error } = roleFields.validate(req.body);
  if (error || !canDelegate(req.permissions, value.permissions) ||
      (isManager(value.permissions) && !isManager(req.permissions))) return reject(res, "Nhóm quyền không hợp lệ.");
  const message = await transaction(async session => {
    const actor = await actorAtWrite(req, session);
    if ((isId(req.account.role) && !hasPermission(actor, 'role-create')) || !canManageRole(actor, value.permissions)) return 'Quyền tạo nhóm quyền đã thay đổi. Vui lòng tải lại trang.';
    await new Role({ ...value, createdBy: req.account.id, updatedBy: req.account.id }).save({ session });
  });
  if (message) return reject(res, message);

  req.flash("success", "Tạo nhóm quyền thành công!");

  res.json({
    code: "success"
  })
}

module.exports.roleEdit = async (req, res) => {
  try {
    const id = req.params.id;

    const roleDetail = await Role.findOne({
      _id: id,
      deleted: false
    })

    if(roleDetail) {
      const isOwnRole = roleDetail.id === req.account.role?.toLowerCase();
      res.render("admin/pages/setting-role-edit", {
        pageTitle: "Chỉnh sửa nhóm quyền",
        permissionList: permissionConfig.permissionList,
        roleDetail,
        grantable: permissionConfig.effectivePermissions(req.permissions),
        editable: canManageRole(req.permissions, roleDetail.permissions),
        isOwnRole
      })
    } else {
      res.redirect(`/${pathAdmin}/setting/role/list`);
    }
  } catch (error) {
    res.redirect(`/${pathAdmin}/setting/role/list`);
  }
}

module.exports.roleEditPatch = async (req, res) => {
  const id = req.params.id?.toLowerCase();
  const actor = req.permissions || [];
  const { value, error } = roleFields.validate(req.body);
  if (!isId(id) || error || !canDelegate(actor, value.permissions) ||
      (isManager(value.permissions) && !isManager(actor))) return reject(res, "Nhóm quyền không hợp lệ.");
  const message = await transaction(async session => {
    const actor = await actorAtWrite(req, session);
    if (!hasPermission(actor, 'role-edit') && isId(req.account.role)) return 'Quyền sửa nhóm quyền đã thay đổi. Vui lòng tải lại trang.';
    if (!canManageRole(actor, value.permissions)) return 'Nhóm quyền vượt phạm vi được quản lý.';
    const current = await lockRole(id, session);
    if (!current || current.deleted || !canDelegate(actor, current.permissions) ||
        (isManager(current.permissions) && !isManager(actor))) return "Không thể sửa nhóm quyền này.";
    const changed = value.permissions.length !== current.permissions.length ||
      value.permissions.some(permission => !current.permissions.includes(permission));
    if (changed && id === req.account.role?.toLowerCase()) return "Không được tự đổi quyền của mình.";
    if (changed && isManager(current.permissions) && !isManager(value.permissions)) {
      const members = await AccountAdmin.find({ role: roleRef(id), status: "active", deleted: false }).select("_id").session(session).lean();
      if (members.length && !await canRemoveManagers(session, new Set(members.map(member => String(member._id))))) {
        return "Phải giữ ít nhất một quản trị viên có quyền quản lý hệ thống.";
      }
    }
    await Role.updateOne({ _id: id, deleted: false }, { $set: { ...value, updatedBy: req.account.id } }, { session });
    if (changed) await AccountAdmin.updateMany({ role: roleRef(id), deleted: false }, { $inc: { sessionVersion: 1 } }, { session });
  });
  if (message) return reject(res, message);
  req.flash("success", "Cập nhật nhóm quyền thành công!");
  return res.json({ code: "success" });
}

module.exports.accountAdminStatusPatch = async (req, res) => {
  const status = req.body?.status ?? req.params.status;
  if (typeof status !== 'string' || !['active', 'inactive', 'initial'].includes(status)) {
    return reject(res, 'Trạng thái tài khoản không hợp lệ.');
  }
  // Reuse the complete edit guard, including self, manager-set and Role locks.
  // Keep the authenticated request identity: admin-token context is keyed by
  // the original request in a WeakMap, including its bound card and expiry.
  const previousBody = req.body;
  req.body = { status };
  try { return await module.exports.accountAdminEditPatch(req, res); }
  finally { req.body = previousBody; }
};

module.exports.accountAdminDelete = async (req, res) => {
  const id = req.params.id?.toLowerCase();
  if (!isId(id)) return reject(res, 'Tài khoản không hợp lệ.');
  if (id === String(req.account.id).toLowerCase()) return reject(res, 'Không được tự xóa tài khoản đang đăng nhập.');
  const message = await transaction(async session => {
    const actor = await actorAtWrite(req, session);
    if (!hasPermission(actor, 'account-admin-delete') && isId(req.account.role)) return 'Quyền xóa tài khoản đã thay đổi. Vui lòng tải lại trang.';
    const target = await lockAccount(id, session);
    if (!target || target.deleted) return 'Không tìm thấy tài khoản.';
    const role = isId(target.role) ? await Role.findOne({ _id: target.role, deleted: false }).session(session).lean() : null;
    if (!canManageRole(actor, role?.permissions)) return 'Nhóm quyền của tài khoản vượt phạm vi được quản lý.';
    if (await Card.exists({ cardType: 'staff', ownerId: roleRef(id), status: { $in: currentCardStatuses } }).session(session)) {
      return 'Tài khoản có thẻ nhân viên đang phát hành hoặc còn hiệu lực. Hãy kết thúc phát hành hoặc thu hồi thẻ tại mục quản lý thẻ trước khi xóa.';
    }
    if (target.status === 'active' && isManager(role?.permissions) && !await canRemoveManagers(session, new Set([id]))) {
      return 'Phải giữ ít nhất một quản trị viên có quyền quản lý hệ thống.';
    }
    await AccountAdmin.updateOne({ _id: id, deleted: false }, {
      $set: { deleted: true, deletedBy: req.account.id, deletedAt: new Date(), updatedBy: req.account.id },
      $inc: { sessionVersion: 1 }
    }, { session });
  });
  if (message) return reject(res, message);
  req.flash('success', 'Xóa tài khoản quản trị thành công!');
  return res.json({ code: 'success' });
};

module.exports.roleDelete = async (req, res) => {
  const id = req.params.id?.toLowerCase();
  if (!isId(id)) return reject(res, 'Nhóm quyền không hợp lệ.');
  if (id === req.account.role?.toLowerCase()) return reject(res, 'Không được xóa nhóm quyền của tài khoản đang đăng nhập.');
  const message = await transaction(async session => {
    const actor = await actorAtWrite(req, session);
    if (!hasPermission(actor, 'role-delete') && isId(req.account.role)) return 'Quyền xóa nhóm quyền đã thay đổi. Vui lòng tải lại trang.';
    const role = await lockRole(id, session);
    if (!role || role.deleted) return 'Không tìm thấy nhóm quyền.';
    if (!canManageRole(actor, role.permissions)) return 'Nhóm quyền vượt phạm vi được quản lý.';
    if (await AccountAdmin.exists({ role: roleRef(id), deleted: false }).session(session)) {
      return 'Nhóm quyền đang có nhân viên sử dụng. Hãy chuyển nhân viên sang nhóm quyền khác trước khi xóa.';
    }
    await Role.updateOne({ _id: id, deleted: false }, {
      $set: { deleted: true, deletedBy: req.account.id, deletedAt: new Date(), updatedBy: req.account.id }
    }, { session });
  });
  if (message) return reject(res, message);
  req.flash('success', 'Xóa nhóm quyền thành công!');
  return res.json({ code: 'success' });
};

// Trash is a separate read capability. Restore never accepts state/password/role
// from the submitted body and must authorize every selected document first.
module.exports.accountAdminTrash = async (req, res) => {
  const filter = { deleted: true };
  const filters = { keyword: textQuery(req.query.keyword) };
  if (filters.keyword) filter.$or = ['fullName', 'email', 'phone'].map(key => ({ [key]: literal(filters.keyword) }));
  const pagination = paginate(req.query, await AccountAdmin.countDocuments(filter));
  const accountAdminList = await AccountAdmin.find(filter).select('-password').sort({ deletedAt: -1, _id: -1 }).skip(pagination.skip).limit(pagination.limit);
  // Deleted Role permissions still define the target's delegation boundary.
  const roles = await Role.find({ _id: { $in: accountAdminList.map(row => row.role).filter(isId) } }).select('name permissions').lean();
  const byId = new Map(roles.map(role => [String(role._id), role]));
  for (const item of accountAdminList) {
    const role = byId.get(item.role?.toLowerCase());
    item.roleName = role?.name || 'Chưa có nhóm quyền';
    item.subjectEditable = item.id !== String(req.account.id).toLowerCase() && canManageRole(req.permissions, role?.permissions);
  }
  return res.render('admin/pages/setting-account-admin-trash', { pageTitle: 'Thùng rác tài khoản quản trị', accountAdminList, filters, pagination });
};

module.exports.roleTrash = async (req, res) => {
  const filter = { deleted: true };
  const filters = { keyword: textQuery(req.query.keyword) };
  if (filters.keyword) filter.$or = ['name', 'description'].map(key => ({ [key]: literal(filters.keyword) }));
  const pagination = paginate(req.query, await Role.countDocuments(filter));
  const roleList = await Role.find(filter).sort({ deletedAt: -1, _id: -1 }).skip(pagination.skip).limit(pagination.limit);
  for (const item of roleList) item.subjectEditable = item.id !== req.account.role?.toLowerCase() && canManageRole(req.permissions, item.permissions);
  return res.render('admin/pages/setting-role-trash', { pageTitle: 'Thùng rác nhóm quyền', roleList, filters, pagination });
};

function restoreIds(req, bulk) {
  const ids = bulk ? req.body?.ids : [req.params.id];
  if (bulk && (req.body?.option !== 'undo' || Object.keys(req.body).some(key => !['option', 'ids'].includes(key)))) return null;
  if (!Array.isArray(ids) || !ids.length || ids.length > 100 || !ids.every(isId)) return null;
  const values = ids.map(id => id.toLowerCase());
  return new Set(values).size === values.length ? values.sort() : null;
}

async function restoreAdmin(req, res, kind, bulk) {
  const ids = restoreIds(req, bulk);
  if (!ids) return reject(res, 'Danh sách khôi phục không hợp lệ (tối đa 100 mục riêng biệt).');
  const prefix = kind === 'account' ? 'account-admin' : 'role';
  const permitted = actor => hasPermission(actor, `${prefix}-trash`) && hasPermission(actor, `${prefix}-restore`);
  if (!permitted(req.permissions)) return reject(res, 'Cần cả quyền thùng rác và khôi phục.');
  const message = await transaction(async session => {
    const actor = await actorAtWrite(req, session);
    if (!permitted(actor)) return 'Quyền khôi phục đã thay đổi. Vui lòng tải lại trang.';
    const targets = [];
    // Validate the complete batch before changing deletion state. Locks are
    // ordered to serialize against G5 edits, role changes and card issuance.
    for (const id of ids) {
      if (kind === 'account') {
        if (id === String(req.account.id).toLowerCase()) return 'Không được tự khôi phục tài khoản đang đăng nhập.';
        const target = await lockAccount(id, session);
        if (!target || target.deleted !== true) return 'Có tài khoản không còn trong thùng rác. Không mục nào được khôi phục.';
        const role = isId(target.role) ? await lockRole(target.role, session) : null;
        if (!canManageRole(actor, role?.permissions)) return 'Nhóm quyền của tài khoản vượt phạm vi được quản lý. Không mục nào được khôi phục.';
        targets.push(id);
      } else {
        if (id === req.account.role?.toLowerCase()) return 'Không được tự khôi phục nhóm quyền đang sử dụng.';
        const role = await lockRole(id, session);
        if (!role || role.deleted !== true || !canManageRole(actor, role.permissions)) return 'Có nhóm quyền không hợp lệ hoặc vượt phạm vi quản lý. Không mục nào được khôi phục.';
        if (await AccountAdmin.exists({ role: roleRef(id), deleted: false, status: 'active' }).session(session)) {
          return 'Nhóm quyền còn tài khoản hoạt động. Hãy tạm dừng hoặc chuyển nhóm của các tài khoản này trước khi khôi phục.';
        }
        targets.push(id);
      }
    }
    for (const id of targets) {
      const update = { $set: { deleted: false, updatedBy: req.account.id }, $unset: { deletedBy: '', deletedAt: '' } };
      if (kind === 'account') { update.$set.status = 'inactive'; update.$inc = { sessionVersion: 1 }; }
      const result = await (kind === 'account' ? AccountAdmin : Role).updateOne({ _id: id, deleted: true }, update, { session });
      // Throw so a partially applied batch rolls back if an invariant fails.
      if (result.matchedCount !== 1) throw new Error('Trạng thái khôi phục đã thay đổi.');
    }
  });
  if (message) return reject(res, message);
  req.flash('success', kind === 'account' ? 'Đã khôi phục tài khoản ở trạng thái tạm dừng. Kiểm tra nhóm quyền trước khi kích hoạt.' : 'Khôi phục nhóm quyền thành công!');
  return res.json({ code: 'success' });
}
module.exports.accountAdminRestore = (req, res) => restoreAdmin(req, res, 'account', false);
module.exports.accountAdminRestoreMulti = (req, res) => restoreAdmin(req, res, 'account', true);
module.exports.roleRestore = (req, res) => restoreAdmin(req, res, 'role', false);
module.exports.roleRestoreMulti = (req, res) => restoreAdmin(req, res, 'role', true);
