class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    Object.assign(this, { status, code, details });
  }
}
const fail = (...args) => { throw new HttpError(...args); };
const detail = (field, issue, message) => ({ field, issue, message });
const invalid = details => fail(400, 'VALIDATION_ERROR', 'Dữ liệu đầu vào không hợp lệ.', details);
const id = value => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
const same = (a, b) => String(a) === String(b);
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const list = data => ({ data, meta: { totalItems: data.length } });
const roleSummary = role => ({ id: String(role._id), code: role.code, name: role.name });
const userView = user => ({
  id: String(user._id), email: user.email, fullName: user.fullName, phone: user.phone ?? null,
  status: user.status, roles: user.roles.map(roleSummary), lastLoginAt: user.lastLoginAt ?? null,
  createdAt: user.createdAt, updatedAt: user.updatedAt,
});
function body(input, allowed) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    invalid([detail('body', 'INVALID_VALUE', 'Cần một đối tượng JSON.')]);
  }
  const unknown = Object.keys(input).filter(key => !allowed.includes(key));
  if (unknown.length) invalid(unknown.map(key => detail(key, 'FIELD_NOT_ALLOWED', 'Trường này không được phép.')));
  return input;
}
function paging(query, fields, fallback, filters = {}) {
  const errors = [];
  const read = (key, fallbackValue, valid) => {
    const value = query[key];
    if (value === undefined) return fallbackValue;
    if (typeof value === 'string' && valid(value)) return value;
    errors.push(detail(key, 'INVALID_VALUE', 'Tham số không hợp lệ.'));
    return fallbackValue;
  };
  const integer = (value, max) => /^\d+$/.test(value) && Number.isSafeInteger(+value) && +value >= 1 && +value <= max;
  const page = +read('page', 1, value => integer(value, Math.floor(Number.MAX_SAFE_INTEGER / 100)));
  const limit = +read('limit', 10, value => integer(value, 100));
  const sort = read('sort', fallback, value => fields.includes(value.replace(/^-/, '')));
  const q = read('q', '', value => value.trim().length >= 2).trim();
  const values = Object.fromEntries(Object.entries(filters).map(([key, validate]) => [key, read(key, undefined, validate)]));
  if (errors.length) fail(400, 'INVALID_QUERY_PARAMETER', 'Tham số truy vấn không hợp lệ.', errors);
  return { page, limit, q, values, skip: (page - 1) * limit, sort: { [sort.replace(/^-/, '')]: sort.startsWith('-') ? -1 : 1, _id: 1 } };
}
async function pageOf(model, filter, options, view, populate) {
  const { page, limit, skip, sort } = options;
  const records = model.find(filter).sort(sort).skip(skip).limit(limit);
  if (populate) records.populate(populate);
  const [rows, totalItems] = await Promise.all([records.exec(), model.countDocuments(filter).exec()]);
  const data = await Promise.all(rows.map(view));
  return { data, meta: { page, limit, totalItems, totalPages: Math.ceil(totalItems / limit) } };
}
module.exports = { HttpError, fail, detail, invalid, id, same, escapeRegex, list, roleSummary, userView, body, paging, pageOf };
