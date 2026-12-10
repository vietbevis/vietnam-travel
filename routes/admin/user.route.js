const router = require('express').Router();

const userController = require("../../controllers/admin/user.controller");
const { customerListPermissions } = require('../../config/permission');
const { requirePermission } = require('../../middlewares/admin/permission.middleware');
const { asyncRoute } = require('../../middlewares/http-route.middleware');

router.get('/list', requirePermission(customerListPermissions, 'Bạn không có quyền sử dụng tính năng này!'), asyncRoute(userController.list));
router.get('/detail/:id', requirePermission('customer-view'), asyncRoute(userController.detail));
router.get('/create', requirePermission('customer-create'), asyncRoute(userController.create));
router.post('/create', requirePermission('customer-create'), asyncRoute(userController.createPost));
router.get('/edit/:id', requirePermission('customer-edit'), asyncRoute(userController.edit));
router.patch('/edit/:id', requirePermission('customer-edit'), asyncRoute(userController.editPatch));
router.patch('/delete/:id', requirePermission('customer-delete'), asyncRoute(userController.deletePatch));
router.get('/trash', requirePermission('customer-trash'), requirePermission('customer-view'), asyncRoute(userController.trash));
router.patch('/trash/change-multi', requirePermission('customer-trash'), requirePermission('customer-restore'), asyncRoute(userController.changeMultiPatch));
router.patch('/restore/:id', requirePermission('customer-restore'), asyncRoute(userController.restorePatch));
router.post('/enroll/:id', requirePermission('customer-enroll'), asyncRoute(userController.enrollPost));
router.post('/enroll-invitation/:id', requirePermission('customer-enroll'), asyncRoute(userController.invitationPost));

module.exports = router;
