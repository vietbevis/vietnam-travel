const router = require('express').Router();
router.get('/vnpay/ipn',require('../../controllers/client/payment.controller').vnpIpn);
module.exports = router;
