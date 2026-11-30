const Joi = require('joi');
const { newPassword } = require('./credential-fields');
const { emailKey } = require('../../helpers/admin-email.helper');

const email = Joi.string().trim().max(254).required().custom((value, helpers) => {
  const canonical = emailKey(value);
  return canonical || helpers.error('string.email');
}).messages({ 'string.empty': 'Vui lòng nhập email!', 'string.email': 'Email không đúng định dạng!' });
const registerSchema = Joi.object({
  fullName: Joi.string().trim().min(5).max(50).required().messages({
    'string.empty': 'Vui lòng nhập họ tên!',
    'string.min': 'Họ tên phải có ít nhất 5 ký tự!',
    'string.max': 'Họ tên không được vượt quá 50 ký tự!'
  }),
  email,
  password: newPassword.required().messages({
    'string.empty': 'Vui lòng nhập mật khẩu!',
    'string.min': 'Mật khẩu phải chứa ít nhất 8 ký tự!',
    'string.max': 'Mật khẩu không được vượt quá 72 byte!',
    'string.pattern.base': 'Mật khẩu phải có chữ hoa, chữ thường, chữ số và ký tự đặc biệt!'
  })
}).required().unknown(false);
const loginSchema = Joi.object({
  email,
  // New-password policy must not prevent comparing existing legacy credentials.
  password: Joi.string().min(1).max(256).required(),
  rememberPassword: Joi.boolean()
}).required().unknown(false);
function validate(schema) {
  return (req, res, next) => {
    const { error, value } = schema.validate(req.body);
    if (error) return res.json({ code: 'error', message: error.details[0].message });
    req.body = value;
    return next();
  };
}
module.exports.registerPost = validate(registerSchema);
module.exports.loginPost = validate(loginSchema);
module.exports.registerSchema = registerSchema;
