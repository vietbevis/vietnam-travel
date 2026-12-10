const router = require('express').Router();
const controller = require('../../controllers/client/customer-enrollment.controller');
router.get('/', controller.page);
router.post('/request', controller.request);
router.post('/confirm', controller.confirm);
router.post('/invitation-confirm', controller.invitationConfirm);
module.exports = router;
