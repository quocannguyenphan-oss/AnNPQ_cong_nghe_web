const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const { HttpError, fail, detail } = require('./utils/http');
const Permission = require('./models/Permission');
const Role = require('./models/Role');
const User = require('./models/User');

function createApp() {
  const app = express();
  const origins = (process.env.CORS_ORIGINS ?? 'http://127.0.0.1:5500,http://localhost:5500')
    .split(',').map(value => value.trim()).filter(Boolean);
  app.disable('x-powered-by');
  app.use(cors({ origin: origins, methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'], exposedHeaders: ['Location'] }));
  app.use('/api/v1', express.json());
  app.use('/api/v1', require('./routes/auth'));
  app.use('/api/v1/users', require('./routes/users'));
  app.use('/api/v1/roles', require('./routes/roles'));
  app.use('/api/v1/permissions', require('./routes/permissions'));
  app.use(express.static(path.join(__dirname, '../frontend')));
  app.use(() => fail(404, 'ENDPOINT_NOT_FOUND', 'Endpoint không tồn tại.'));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    let result = error;
    if (error.type === 'entity.parse.failed') {
      result = new HttpError(400, 'MALFORMED_JSON', 'JSON sai cú pháp.');
    } else if (error.type === 'entity.too.large') {
      result = new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Nội dung yêu cầu quá lớn.');
    } else if (error.code === 11000 && error.keyPattern?.email) {
      result = new HttpError(409, 'EMAIL_ALREADY_EXISTS', 'Email đã tồn tại.');
    } else if (error.code === 11000 && error.keyPattern?.code) {
      result = new HttpError(409, 'ROLE_CODE_EXISTS', 'Mã vai trò đã tồn tại.');
    } else if (error.name === 'ValidationError') {
      result = new HttpError(400, 'VALIDATION_ERROR', 'Dữ liệu đầu vào không hợp lệ.',
        Object.values(error.errors).map(issue => detail(issue.path, 'INVALID_VALUE', issue.message)));
    } else if (!(error instanceof HttpError)) {
      console.error(error);
      result = new HttpError(500, 'INTERNAL_ERROR', 'Máy chủ gặp lỗi.');
    }
    const { code, message, details } = result;
    res.status(result.status).json({ error: { code, message, ...(details ? { details } : {}) } });
  });
  return app;
}
async function main() {
  if (!process.env.MONGODB_URI || !process.env.JWT_SECRET) throw new Error('Set MONGODB_URI and JWT_SECRET before starting.');
  const ttl = Number(process.env.ACCESS_TOKEN_TTL || 3600);
  if (!Number.isSafeInteger(ttl) || ttl < 1) throw new Error('ACCESS_TOKEN_TTL must be a positive integer.');
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  await Promise.all([Permission.init(), Role.init(), User.init()]);
  const port = Number(process.env.PORT || 3001);
  createApp().listen(port, () => console.log('RBAC running at http://localhost:' + port));
}
if (require.main === module) {
  main().catch(async error => {
    console.error(error.message);
    await mongoose.disconnect();
    process.exitCode = 1;
  });
}
module.exports = { createApp };
