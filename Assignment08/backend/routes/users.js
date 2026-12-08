const router = require('express').Router();
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Role = require('../models/Role');
const { authenticate, requirePermission: permit } = require('../middleware/auth');
const { fail, detail, invalid, id, same, escapeRegex, list, roleSummary, userView, body, paging, pageOf } = require('../utils/http');
const { write, grantable, selfForbidden, protectLastAdmin, load } = require('../utils/rbac');

const userFields = ['email', 'fullName', 'phone'];
const statusValid = value => ['active', 'locked'].includes(value);
const target = req => load(User, req.params.userId);
function validateUser(input, creating) {
  const result = {};
  const errors = [];
  for (const field of userFields) {
    if (!Object.hasOwn(input, field) && !(creating && field !== 'phone')) continue;
    const raw = input[field];
    const value = typeof raw === 'string' ? raw.trim() : raw;
    if (field === 'phone' && (value === null || value === '')) result.phone = null;
    else if (field === 'phone' && typeof value === 'string' && /^\+[1-9]\d{7,14}$/.test(value)) result.phone = value;
    else if (field === 'email' && typeof value === 'string' && /^\S+@\S+\.\S+$/.test(value)) result.email = value.toLowerCase();
    else if (field === 'fullName' && typeof value === 'string' && value.length >= 2 && value.length <= 100) result.fullName = value;
    else errors.push(detail(field, 'INVALID_VALUE', 'Giá trị không hợp lệ.'));
  }
  if (creating && (typeof input.password !== 'string' || !/^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/.test(input.password) || Buffer.byteLength(input.password) > 72)) {
    errors.push(detail('password', 'WEAK_PASSWORD', 'Mật khẩu cần ít nhất 8 ký tự, chữ hoa, số, ký tự đặc biệt và tối đa 72 byte.'));
  }
  if (Object.hasOwn(input, 'status')) {
    if (statusValid(input.status)) result.status = input.status;
    else errors.push(detail('status', 'INVALID_VALUE', 'Trạng thái phải là active hoặc locked.'));
  }
  if (Object.hasOwn(input, 'roleIds') && (!Array.isArray(input.roleIds) || !input.roleIds.every(id))) {
    errors.push(detail('roleIds', 'INVALID_VALUE', 'Cần danh sách ObjectId vai trò.'));
  }
  if (errors.length) invalid(errors);
  return result;
}

router.use(authenticate);
router.get('/', permit('users:read'), async (req, res) => {
  const options = paging(req.query, ['fullName', 'email', 'createdAt', 'lastLoginAt'], '-createdAt', { status: statusValid, roleId: id });
  const filter = { status: options.values.status || { $ne: 'deleted' } };
  if (options.values.roleId) filter.roles = options.values.roleId;
  if (options.q) {
    const search = { $regex: escapeRegex(options.q), $options: 'i' };
    filter.$or = [{ fullName: search }, { email: search }];
  }
  res.json(await pageOf(User, filter, options, userView, 'roles'));
});
router.post('/', permit('users:create'), write(async (req, res) => {
  const input = body(req.body, [...userFields, 'password', 'roleIds']);
  const values = validateUser(input, true);
  if (Object.hasOwn(input, 'roleIds') && !req.permissions.has('roles:assign')) {
    fail(403, 'FORBIDDEN', 'Bạn không có quyền gán vai trò.');
  }
  let roles;
  if (input.roleIds?.length) {
    const ids = [...new Set(input.roleIds.map(value => value.toLowerCase()))];
    roles = await Role.find({ _id: { $in: ids } });
    if (roles.length !== ids.length) fail(400, 'ROLE_NOT_FOUND', 'Có vai trò không tồn tại.');
    grantable(req, roles.flatMap(role => role.permissions));
  } else {
    const member = await Role.findOne({ code: 'member' });
    if (!member) throw new Error('Seed the member role before creating users.');
    roles = [member];
  }
  const user = await User.create({ ...values, passwordHash: await bcrypt.hash(input.password, 10), roles: roles.map(role => role._id) });
  await user.populate('roles');
  res.location('/api/v1/users/' + user.id).status(201).json(userView(user));
}));
router.get('/:userId', permit('users:read'), async (req, res) => res.json(userView(await target(req))));
router.patch('/:userId', permit('users:update'), write(async (req, res) => {
  const user = await target(req);
  const values = validateUser(body(req.body, [...userFields, 'status']), false);
  if (values.status === 'locked') {
    if (same(req.user._id, user._id)) selfForbidden();
    await protectLastAdmin(user);
  }
  user.set(values);
  await user.save();
  res.json(userView(user));
}));
router.delete('/:userId', permit('users:delete'), write(async (req, res) => {
  const user = await target(req);
  if (same(req.user._id, user._id)) selfForbidden();
  await protectLastAdmin(user);
  user.status = 'deleted';
  await user.save();
  res.status(204).end();
}));
router.get('/:userId/roles', permit('users:read'), async (req, res) => {
  res.json(list((await target(req)).roles.map(roleSummary)));
});
router.put('/:userId/roles/:roleId', permit('roles:assign'), write(async (req, res) => {
  const user = await target(req);
  const role = await load(Role, req.params.roleId);
  grantable(req, role.permissions);
  await User.updateOne({ _id: user._id }, { $addToSet: { roles: role._id } });
  res.status(204).end();
}));
router.delete('/:userId/roles/:roleId', permit('roles:assign'), write(async (req, res) => {
  const user = await target(req);
  const role = await load(Role, req.params.roleId);
  if (same(req.user._id, user._id) && user.roles.some(item => same(item._id, role._id))) selfForbidden();
  grantable(req, role.permissions);
  await protectLastAdmin(user, role);
  await User.updateOne({ _id: user._id }, { $pull: { roles: role._id } });
  res.status(204).end();
}));
module.exports = router;
