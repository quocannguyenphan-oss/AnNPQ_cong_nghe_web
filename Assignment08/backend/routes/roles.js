const router = require('express').Router();
const Role = require('../models/Role');
const User = require('../models/User');
const Permission = require('../models/Permission');
const { authenticate, requirePermission: permit } = require('../middleware/auth');
const { fail, detail, invalid, escapeRegex, list, roleSummary, body, paging, pageOf } = require('../utils/http');
const { write, grantable, load, permissionCodes } = require('../utils/rbac');

const target = req => load(Role, req.params.roleId);
const usedBy = role => ({ roles: role._id, status: { $ne: 'deleted' } });
const systemProtected = () => fail(409, 'SYSTEM_ROLE_PROTECTED', 'Vai trò hệ thống được bảo vệ.');
const permissionFields = '-_id code resource action description';
async function roleView(role) {
  return {
    ...roleSummary(role), description: role.description, isSystem: role.isSystem,
    permissions: role.permissions, userCount: await User.countDocuments(usedBy(role)),
    createdAt: role.createdAt, updatedAt: role.updatedAt,
  };
}
function roleValues(input, creating) {
  const result = {};
  const errors = [];
  if (creating) {
    if (typeof input.code === 'string' && /^[a-z][a-z0-9-]{2,49}$/.test(input.code.trim())) result.code = input.code.trim();
    else errors.push(detail('code', 'INVALID_VALUE', 'Mã cần 3–50 ký tự, bắt đầu bằng chữ thường.'));
  }
  if (creating || Object.hasOwn(input, 'name')) {
    const name = typeof input.name === 'string' && input.name.trim();
    if (name && name.length >= 2 && name.length <= 100) result.name = name;
    else errors.push(detail('name', 'INVALID_VALUE', 'Tên cần 2–100 ký tự.'));
  }
  if (Object.hasOwn(input, 'description')) {
    if (input.description === null || typeof input.description === 'string') result.description = input.description?.trim() || null;
    else errors.push(detail('description', 'INVALID_VALUE', 'Mô tả cần là chuỗi.'));
  }
  if (errors.length) invalid(errors);
  return result;
}
router.use(authenticate);
router.get('/', permit('roles:read'), async (req, res) => {
  const options = paging(req.query, ['name', 'code', 'createdAt'], 'name');
  const search = { $regex: escapeRegex(options.q), $options: 'i' };
  const filter = options.q ? { $or: [{ code: search }, { name: search }] } : {};
  res.json(await pageOf(Role, filter, options, roleView));
});
router.post('/', permit('roles:create'), write(async (req, res) => {
  const input = body(req.body, ['code', 'name', 'description', 'permissions']);
  const values = roleValues(input, true);
  const permissions = await permissionCodes(input.permissions === undefined ? [] : input.permissions);
  grantable(req, permissions);
  const role = await Role.create({ ...values, permissions });
  res.location('/api/v1/roles/' + role.id).status(201).json(await roleView(role));
}));
router.get('/:roleId', permit('roles:read'), async (req, res) => res.json(await roleView(await target(req))));
router.patch('/:roleId', permit('roles:update'), write(async (req, res) => {
  const role = await target(req);
  role.set(roleValues(body(req.body, ['name', 'description']), false));
  await role.save();
  res.json(await roleView(role));
}));
router.delete('/:roleId', permit('roles:delete'), write(async (req, res) => {
  const role = await target(req);
  if (role.isSystem) systemProtected();
  if (await User.exists(usedBy(role))) fail(409, 'ROLE_IN_USE', 'Vai trò đang được sử dụng.');
  await role.deleteOne();
  res.status(204).end();
}));
router.get('/:roleId/permissions', permit('roles:read'), async (req, res) => {
  const role = await target(req);
  res.json(list(await Permission.find({ code: { $in: role.permissions } }).select(permissionFields).sort({ resource: 1, code: 1 }).lean()));
});
router.put('/:roleId/permissions', permit('roles:update'), write(async (req, res) => {
  const role = await target(req);
  if (role.isSystem) systemProtected();
  const permissions = await permissionCodes(body(req.body, ['permissions']).permissions);
  const previous = new Set(role.permissions);
  const changes = [...permissions.filter(code => !previous.has(code)), ...role.permissions.filter(code => !permissions.includes(code))];
  grantable(req, changes);
  role.permissions = permissions;
  await role.save();
  res.json(await roleView(role));
}));
module.exports = router;
