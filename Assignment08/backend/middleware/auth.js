const jwt = require('jsonwebtoken');
const User = require('../models/User');
require('../models/Role');
const { fail, id } = require('../utils/http');

async function authenticate(req, res, next) {
  const header = req.get('Authorization');
  if (!header) fail(401, 'UNAUTHENTICATED', 'Bạn cần đăng nhập.');
  const token = /^Bearer\s+(\S+)$/i.exec(header)?.[1];
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch (error) {
    if (error.name === 'TokenExpiredError') fail(401, 'TOKEN_EXPIRED', 'Phiên đăng nhập đã hết hạn.');
    fail(401, 'INVALID_TOKEN', 'Token không hợp lệ.');
  }
  await refreshPrincipal(req, payload?.sub);
  next();
}
async function refreshPrincipal(req, subject) {
  const user = id(subject) && await User.findOne({ _id: subject, status: 'active' }).populate('roles');
  if (!user) fail(401, 'INVALID_TOKEN', 'Token không hợp lệ.');
  req.user = user;
  req.permissions = new Set(user.roles.flatMap(role => role.permissions));
}
function checkPermission(req, permission) {
  if (!req.permissions.has(permission)) fail(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này.');
}
const requirePermission = permission => (req, res, next) => {
  checkPermission(req, permission);
  req.requiredPermission = permission;
  next();
};
module.exports = { authenticate, requirePermission, refreshPrincipal, checkPermission };
