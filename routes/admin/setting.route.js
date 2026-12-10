const router = require('express').Router();

const settingController = require("../../controllers/admin/setting.controller");

const { requirePermission } = require('../../middlewares/admin/permission.middleware');
const { asyncRoute, requireObjectId } = require('../../middlewares/http-route.middleware');
const { upload, storeImages } = require('../../middlewares/admin/image-upload.middleware');

router.get('/list', requirePermission(['website-view', 'account-admin-view', 'role-view', 'account-admin-trash', 'role-trash']), asyncRoute(settingController.list))

router.get('/website-info', requirePermission('website-view'), asyncRoute(settingController.websiteInfo))

router.patch(
  '/website-info',
  requirePermission('website-edit'),
  upload.fields(
    [
      { name: 'logo', maxCount: 1 },
      { name: 'favicon', maxCount: 1 },
      { name: 'bankQr', maxCount: 1 }
    ]
  ),
  asyncRoute(storeImages),
  asyncRoute(settingController.websiteInfoPatch)
)

router.get('/account-admin/list', requirePermission('account-admin-view'), asyncRoute(settingController.accountAdminList))
router.get('/account-admin/trash', requirePermission('account-admin-trash'), asyncRoute(settingController.accountAdminTrash));
router.patch('/account-admin/restore/:id', requirePermission('account-admin-trash'), requirePermission('account-admin-restore'), requireObjectId, asyncRoute(settingController.accountAdminRestore));
router.patch('/account-admin/trash/change-multi', requirePermission('account-admin-trash'), requirePermission('account-admin-restore'), asyncRoute(settingController.accountAdminRestoreMulti));

router.get('/account-admin/create', requirePermission('account-admin-create'), asyncRoute(settingController.accountAdminCreate))

router.post(
  '/account-admin/create',
  requirePermission('account-admin-create'),
  upload.single("avatar"), 
  asyncRoute(storeImages),
  asyncRoute(settingController.accountAdminCreatePost)
)

router.get('/account-admin/edit/:id', requirePermission('account-admin-edit'), requireObjectId, asyncRoute(settingController.accountAdminEdit))

router.patch(
  '/account-admin/edit/:id',
  requirePermission('account-admin-edit'),
  requireObjectId,
  upload.single("avatar"), 
  asyncRoute(storeImages),
  asyncRoute(settingController.accountAdminEditPatch)
)

router.patch('/account-admin/status/:id', requirePermission('account-admin-edit'), requireObjectId, asyncRoute(settingController.accountAdminStatusPatch));
router.patch('/account-admin/status/:id/:status', requirePermission('account-admin-edit'), requireObjectId, asyncRoute(settingController.accountAdminStatusPatch));
router.patch('/account-admin/delete/:id', requirePermission('account-admin-delete'), requireObjectId, asyncRoute(settingController.accountAdminDelete));

router.get('/role/list', requirePermission('role-view'), asyncRoute(settingController.roleList))
router.get('/role/trash', requirePermission('role-trash'), asyncRoute(settingController.roleTrash));
router.patch('/role/restore/:id', requirePermission('role-trash'), requirePermission('role-restore'), requireObjectId, asyncRoute(settingController.roleRestore));
router.patch('/role/trash/change-multi', requirePermission('role-trash'), requirePermission('role-restore'), asyncRoute(settingController.roleRestoreMulti));

router.get('/role/create', requirePermission('role-create'), asyncRoute(settingController.roleCreate))

router.post('/role/create', requirePermission('role-create'), asyncRoute(settingController.roleCreatePost))

router.get('/role/edit/:id', requirePermission('role-edit'), requireObjectId, asyncRoute(settingController.roleEdit))

router.patch('/role/edit/:id', requirePermission('role-edit'), requireObjectId, asyncRoute(settingController.roleEditPatch))
router.patch('/role/delete/:id', requirePermission('role-delete'), requireObjectId, asyncRoute(settingController.roleDelete));

module.exports = router;
