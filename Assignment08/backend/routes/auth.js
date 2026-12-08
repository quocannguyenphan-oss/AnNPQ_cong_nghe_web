const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { authenticate } = require('../middleware/auth');
const { fail, detail, invalid, userView } = require('../utils/http');

router.post('/auth/tokens', async (req, res) => {
  const { grantType, email, password } = req.body || {};
  const errors = [];
  if (grantType !== 'password') errors.push(detail('grantType', 'UNSUPPORTED', 'grantType phải là password.'));
  if (typeof email !== 'string' || !email.trim()) errors.push(detail('email', 'REQUIRED', 'Nhập email.'));
  if (typeof password !== 'string' || !password) errors.push(detail('password', 'REQUIRED', 'Nhập mật khẩu.'));
  if (errors.length) invalid(errors);
  const user = await User.findOne({ email: email.trim().toLowerCase(), status: { $ne: 'deleted' } }).select('+passwordHash');
  if (!user || !await bcrypt.compare(password, user.passwordHash)) {
    fail(401, 'INVALID_CREDENTIALS', 'Email hoặc mật khẩu không đúng.');
  }
  if (user.status === 'locked') fail(403, 'ACCOUNT_LOCKED', 'Tài khoản đã bị khóa.');
  const expiresIn = Number(process.env.ACCESS_TOKEN_TTL || 3600);
  await User.updateOne({ _id: user._id, status: 'active' }, { $set: { lastLoginAt: new Date() } });
  const accessToken = jwt.sign({ sub: String(user._id) }, process.env.JWT_SECRET, { expiresIn, algorithm: 'HS256' });
  res.set('Cache-Control', 'no-store').json({ tokenType: 'Bearer', accessToken, expiresIn });
});
router.get('/me', authenticate, (req, res) => {
  res.set('Cache-Control', 'no-store').json({ ...userView(req.user), permissions: [...req.permissions].sort() });
});
module.exports = router;
