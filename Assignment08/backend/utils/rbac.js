const Permission = require('../models/Permission');
const Role = require('../models/Role');
const User = require('../models/User');
const { fail, detail, invalid, id, same } = require('./http');
const { refreshPrincipal, checkPermission } = require('../middleware/auth');

// The demo runs one API process. Serialize RBAC writes that check shared invariants.
let pending = Promise.resolve();
function write(handler) {
  return async (req, res) => {
    const previous = pending;
    let release;
    pending = new Promise(resolve => { release = resolve; });
    await previous;
    try {
      await refreshPrincipal(req, req.user.id);
      checkPermission(req, req.requiredPermission);
      await handler(req, res);
    } finally {
      release();
    }
  };
}

function grantable(req, permissions) {
  if (permissions.some(code => !req.permissions.has(code))) {
    fail(403, 'PRIVILEGE_ESCALATION', 'Bạn không thể cấp hoặc gỡ quyền vượt quá quyền của mình.');
  }
}
function selfForbidden() {
  fail(403, 'SELF_ACTION_FORBIDDEN', 'Không thể tự khóa, xóa hoặc gỡ vai trò của chính mình.');
}
async function protectLastAdmin(user, removedRole) {
  if (user.status !== 'active') return;
  const admin = user.roles.find(role => role.code === 'super-admin');
  if (!admin || (removedRole && !same(admin._id, removedRole._id))) return;
  const other = await User.exists({ _id: { $ne: user._id }, status: 'active', roles: admin._id });
  if (!other) fail(409, 'LAST_SUPER_ADMIN', 'Cần giữ ít nhất một quản trị viên tối cao đang hoạt động.');
}
async function load(model, value) {
  const isUser = model === User;
  const key = isUser ? 'USER' : 'ROLE';
  let row;
  if (id(value)) {
    row = isUser
      ? await User.findOne({ _id: value, status: { $ne: 'deleted' } }).populate('roles')
      : await Role.findById(value);
  }
  if (!row) fail(404, key + '_NOT_FOUND', isUser ? 'Không tìm thấy người dùng.' : 'Không tìm thấy vai trò.');
  return row;
}
async function permissionCodes(value) {
  if (!Array.isArray(value) || value.some(code => typeof code !== 'string')) {
    invalid([detail('permissions', 'INVALID_VALUE', 'Cần một danh sách mã quyền.')]);
  }
  const codes = [...new Set(value)];
  const found = await Permission.distinct('code', { code: { $in: codes } });
  const missing = codes.filter(code => !found.includes(code));
  if (missing.length) {
    fail(400, 'PERMISSION_NOT_FOUND', 'Danh sách chứa quyền không tồn tại.',
      missing.map(code => detail('permissions', 'NOT_FOUND', 'Quyền không tồn tại: ' + code)));
  }
  return codes.sort();
}
module.exports = { write, grantable, selfForbidden, protectLastAdmin, load, permissionCodes };
