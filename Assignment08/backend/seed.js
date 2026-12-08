const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const Permission = require('./models/Permission');
const Role = require('./models/Role');
const User = require('./models/User');

const catalog = {
  'users:read': 'Xem danh sách và chi tiết người dùng',
  'users:create': 'Tạo người dùng',
  'users:update': 'Sửa thông tin, khóa và mở khóa người dùng',
  'users:delete': 'Xóa người dùng',
  'roles:read': 'Xem vai trò và quyền của vai trò',
  'roles:create': 'Tạo vai trò',
  'roles:update': 'Sửa vai trò và thay bộ quyền',
  'roles:delete': 'Xóa vai trò',
  'roles:assign': 'Gán và gỡ vai trò',
  'permissions:read': 'Xem danh mục quyền',
};
const read = ['users:read', 'roles:read', 'permissions:read'];
const roles = [
  ['super-admin', 'Quản trị viên tối cao', Object.keys(catalog)],
  ['user-manager', 'Quản lý người dùng', [...read, 'users:create', 'users:update', 'roles:assign']],
  ['auditor', 'Kiểm toán viên', read],
  ['member', 'Thành viên', []],
  ['tro-giang', 'Trợ giảng', ['users:read']],
];
const accounts = [
  ['admin', 'Nguyễn Minh An', ['super-admin']],
  ['manager', 'Trần Thanh Bình', ['user-manager']],
  ['auditor', 'Lê Thu Chi', ['auditor']],
  ['member', 'Phạm Hoàng Duy', ['member']],
  ['assistant', 'Nguyễn Mai Giang', ['member', 'tro-giang']],
  ['nguyen.member2', 'Nguyễn Thảo Hà', ['member']],
];

async function seed(uri, password) {
  if (!uri || !password) throw new Error('Set MONGODB_URI and SEED_PASSWORD before seeding.');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  try {
    await Promise.all([Permission.init(), Role.init(), User.init()]);
    for (const [code, description] of Object.entries(catalog)) {
      const [resource, action] = code.split(':');
      await Permission.updateOne({ code }, { $set: { resource, action, description } }, { upsert: true });
    }
    const roleIds = new Map();
    for (const [code, name, permissions] of roles) {
      const role = await Role.findOneAndUpdate({ code }, { $setOnInsert: {
        name, permissions, isSystem: code !== 'tro-giang',
      } }, { upsert: true, returnDocument: 'after' });
      roleIds.set(code, role._id);
    }
    const passwordHash = await bcrypt.hash(password, 10);
    for (const [handle, fullName, codes] of accounts) {
      const email = handle + '@example.test';
      await User.updateOne({ email }, { $setOnInsert: {
        fullName, passwordHash, status: 'active', roles: codes.map(code => roleIds.get(code)),
      } }, { upsert: true });
    }
  } finally {
    await mongoose.disconnect();
  }
}
if (require.main === module) {
  (async () => {
    try {
      await seed(process.env.MONGODB_URI, process.env.SEED_PASSWORD);
      console.log('Demo data seeded.');
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  })();
}
module.exports = { seed };
