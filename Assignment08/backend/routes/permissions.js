const router = require('express').Router();
const Permission = require('../models/Permission');
const { authenticate, requirePermission } = require('../middleware/auth');
const { fail, detail, list } = require('../utils/http');

router.get('/', authenticate, requirePermission('permissions:read'), async (req, res) => {
  const { resource } = req.query;
  if (resource !== undefined && (typeof resource !== 'string' || !resource.trim())) {
    fail(400, 'INVALID_QUERY_PARAMETER', 'Tham số truy vấn không hợp lệ.', [detail('resource', 'INVALID_VALUE', 'Cần tên nhóm quyền.')]);
  }
  const permissions = await Permission.find(resource ? { resource } : {})
    .select('-_id code resource action description').sort({ resource: 1, code: 1 }).lean();
  res.json(list(permissions));
});
module.exports = router;
