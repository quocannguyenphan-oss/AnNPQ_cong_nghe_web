const { useState, useEffect, useRef, useCallback } = React;
const API_BASE = /^https?:$/.test(location.protocol) && location.port === '3001'
  ? '/api/v1' : 'http://localhost:3001/api/v1';
const TOKEN_KEY = 'rbac.accessToken';
const api = axios.create({ baseURL: API_BASE, timeout: 10000 });
const can = (me, permission) => me.permissions.includes(permission);
const canGrant = (me, role) => role.permissions.every(permission => can(me, permission));
const endpoint = (resource, item) => '/' + resource + '/' + item.id;
const own = (me, user) => me.id === user.id;
const emailPattern = /^\S+@\S+\.\S+$/;
const phonePattern = /^\+[1-9]\d{7,14}$/;
const passwordPattern = /^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
const get = async (path, config) => (await api.get(path, config)).data;

api.interceptors.request.use(config => {
  const token = sessionStorage.getItem(TOKEN_KEY);
  if (token && config.url !== '/auth/tokens') config.headers.Authorization = 'Bearer ' + token;
  return config;
});
api.interceptors.response.use(response => response, async error => {
  if (axios.isCancel(error)) throw error;
  const status = error.response?.status;
  const info = error.response?.data?.error;
  if (status === 401 && error.config?.url !== '/auth/tokens') {
    sessionStorage.removeItem(TOKEN_KEY);
    window.dispatchEvent(new Event('rbac:expired'));
  }
  if (status === 403 && !['/auth/tokens', '/me'].includes(error.config?.url)) {
    window.dispatchEvent(new Event('rbac:permissions'));
  }
  throw Object.assign(new Error(info?.message || 'Không kết nối được máy chủ. Hãy kiểm tra API và kết nối.'), {
    status, code: info?.code, details: info?.details || [],
  });
});

function usePage(path, params, refresh, notify, setPage) {
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const query = JSON.stringify(params);
  useEffect(() => {
    const controller = new AbortController();
    setBusy(true);
    setError('');
    async function fetchPage() {
      try {
        const value = await get(path, { params: JSON.parse(query), signal: controller.signal });
        if (controller.signal.aborted) return;
        const last = Math.max(1, value.meta.totalPages);
        if (value.meta.page > last) setPage(last);
        else setResult(value);
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err.message);
          if (err.status !== 401) notify('error', err.message);
        }
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    fetchPage();
    return () => controller.abort();
  }, [path, query, refresh, notify, setPage]);
  return { result, busy, error };
}

async function allPages(path, config = {}) {
  const first = await get(path, { ...config, params: { limit: 100 } });
  const remaining = Array.from({ length: Math.max(0, first.meta.totalPages - 1) }, (_, i) => i + 2);
  const pages = await Promise.all(remaining.map(page => get(path, { ...config, params: { limit: 100, page } })));
  return first.data.concat(...pages.map(value => value.data));
}

function App() {
  const [me, setMe] = useState(null);
  const [tab, setTab] = useState('users');
  const [loading, setLoading] = useState(() => Boolean(sessionStorage.getItem(TOKEN_KEY)));
  const [toast, setToast] = useState(null);
  const timer = useRef();
  const notify = useCallback((type, message) => {
    clearTimeout(timer.current);
    setToast({ type, message });
    timer.current = setTimeout(() => setToast(null), 4000);
  }, []);
  const reloadMe = useCallback(async () => {
    const token = sessionStorage.getItem(TOKEN_KEY);
    const profile = await get('/me');
    if (token && token === sessionStorage.getItem(TOKEN_KEY)) setMe(profile);
    return profile;
  }, []);
  useEffect(() => {
    function expired() {
      setMe(null);
      notify('error', 'Phiên đăng nhập đã hết hạn.');
    }
    async function syncPermissions() {
      try { await reloadMe(); } catch (error) {
        if (error.status !== 401) notify('error', error.message);
      }
    }
    async function restore() {
      try {
        if (sessionStorage.getItem(TOKEN_KEY)) await syncPermissions();
      } finally { setLoading(false); }
    }
    window.addEventListener('rbac:expired', expired);
    window.addEventListener('rbac:permissions', syncPermissions);
    restore();
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener('rbac:expired', expired);
      window.removeEventListener('rbac:permissions', syncPermissions);
    };
  }, [reloadMe, notify]);
  async function login(email, password) {
    const response = await api.post('/auth/tokens', { grantType: 'password', email, password });
    sessionStorage.setItem(TOKEN_KEY, response.data.accessToken);
    try {
      const profile = await reloadMe();
      setTab(can(profile, 'users:read') ? 'users' : can(profile, 'roles:read') ? 'roles' : 'profile');
    } catch (error) {
      sessionStorage.removeItem(TOKEN_KEY);
      throw error;
    }
  }
  function logout() {
    sessionStorage.removeItem(TOKEN_KEY);
    setMe(null);
  }
  const tabs = me ? [
    ['users', 'Người dùng', can(me, 'users:read')],
    ['roles', 'Vai trò', can(me, 'roles:read')],
    ['profile', 'Hồ sơ của tôi', true],
  ].filter(([, , visible]) => visible) : [];
  const current = tabs.some(([id]) => id === tab) ? tab : tabs[0]?.[0];
  return <main className="shell">
    {loading ? <p role="status">Đang tải hồ sơ…</p> : !me ? <Login onLogin={login} /> : <>
      <header className="header">
        <div><h1>Quản lý người dùng và phân quyền</h1>
          <p>{me.fullName} ({me.email}) <Badges values={me.roles.map(role => role.name)} /></p>
        </div>
        <button onClick={logout}>Đăng xuất</button>
      </header>
      <nav className="tabs" aria-label="Các trang quản trị">
        {tabs.map(([id, label]) => <button key={id} onClick={() => setTab(id)} aria-current={current === id ? 'page' : undefined}>{label}</button>)}
      </nav>
      <section className="panel">
        {current === 'users' && <Users me={me} notify={notify} reloadMe={reloadMe} />}
        {current === 'roles' && <Roles me={me} notify={notify} reloadMe={reloadMe} />}
        {current === 'profile' && <Profile me={me} />}
      </section>
    </>}
    {toast && <div className={'toast ' + toast.type} role={toast.type === 'error' ? 'alert' : 'status'}>{toast.message}</div>}
  </main>;
}

function Login({ onLogin }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try { await onLogin(fields.get('email').trim(), fields.get('password')); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <form className="panel login" onSubmit={submit}>
    <h1>Đăng nhập</h1>
    <label>Email<input name="email" type="email" autoComplete="username" required /></label>
    <label>Mật khẩu<input name="password" type="password" autoComplete="current-password" required /></label>
    {error && <p className="error" role="alert">{error}</p>}
    <button className="primary" disabled={busy}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'}</button>
  </form>;
}

function Badges({ values }) {
  return values.length ? values.map(value => <span className="badge" key={value}>{value}</span>) : <span className="muted">—</span>;
}
function Profile({ me }) {
  return <><h2>Hồ sơ của tôi</h2><dl>
    <dt>Họ tên</dt><dd>{me.fullName}</dd>
    <dt>Email</dt><dd>{me.email}</dd>
    <dt>Số điện thoại</dt><dd>{me.phone || '—'}</dd>
    <dt>Vai trò</dt><dd><Badges values={me.roles.map(role => role.name)} /></dd>
    <dt>Quyền hiệu lực</dt><dd><Badges values={me.permissions} /></dd>
  </dl></>;
}
function Search({ value, onChange, label }) {
  return <input aria-label={label} placeholder={label} value={value} onChange={event => onChange(event.target.value)} />;
}
function useSearch(setPage) {
  const [value, setValue] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => {
      const normalized = value.trim();
      const next = normalized.length >= 2 ? normalized : '';
      if (next !== query) { setPage(1); setQuery(next); }
    }, 400);
    return () => clearTimeout(timer);
  }, [value, query, setPage]);
  return { value, onChange: setValue, query };
}
function Pager({ meta, page, limit, setPage, setLimit }) {
  const last = Math.max(1, meta?.totalPages || 0);
  return <div className="pager">
    <div><label>Dòng mỗi trang <select value={limit} onChange={event => { setLimit(+event.target.value); setPage(1); }}>
      {[5, 10, 20].map(size => <option key={size}>{size}</option>)}
    </select></label> · Tổng {meta?.totalItems ?? '—'}</div>
    <div className="actions">
      <button disabled={page <= 1} onClick={() => setPage(page - 1)}>Trước</button>
      <span>Trang {page}/{last}</span>
      <button disabled={page >= last} onClick={() => setPage(page + 1)}>Sau</button>
    </div>
  </div>;
}
function Modal({ title, busy, close, children }) {
  const dialog = useRef();
  useEffect(() => { dialog.current.showModal(); }, []);
  return <dialog ref={dialog} aria-label={title} onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <h2>{title}</h2>{children}
  </dialog>;
}
function FormActions({ busy, close }) {
  return <div className="actions">
    <button className="primary" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
    <button type="button" disabled={busy} onClick={close}>Hủy</button>
  </div>;
}
function Field({ name, label, form, setForm, errors, type = 'text' }) {
  const props = { name, value: form[name], onChange: event => setForm({ ...form, [name]: event.target.value }),
    'aria-invalid': Boolean(errors[name]), 'aria-describedby': errors[name] ? name + '-error' : undefined };
  return <label>{label}{type === 'textarea' ? <textarea {...props} /> : <input type={type} {...props} />}
    {errors[name] && <small id={name + '-error'} className="error">{errors[name]}</small>}
  </label>;
}
function errorFields(error, duplicate) {
  const fields = Object.fromEntries(error.details.filter(detail => detail.field).map(detail => [detail.field, detail.message]));
  if (duplicate && error.code === duplicate[0]) fields[duplicate[1]] = error.message;
  return fields;
}
function changes(values, original) {
  return Object.fromEntries(Object.entries(values).filter(([key, value]) => value !== (original[key] ?? null)));
}
function toggle(values, value) {
  return values.includes(value) ? values.filter(item => item !== value) : [...values, value];
}
function RoleChoices({ roles, me, selected, setSelected, locked = [], busy }) {
  return <fieldset><legend>Vai trò</legend>{roles.map(role => {
    const missing = !canGrant(me, role);
    const self = locked.includes(role.id);
    return <label className="check" key={role.id}>
      <input type="checkbox" checked={selected.includes(role.id)} disabled={busy || missing || self}
        onChange={() => setSelected(toggle(selected, role.id))} />
      <span>{role.name} <small>({role.code}, {role.permissions.length} quyền){missing && ' · Vượt quyền của bạn'}{self && ' · Không thể tự gỡ'}</small></span>
    </label>;
  })}</fieldset>;
}

function Users({ me, notify, reloadMe }) {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [status, setStatus] = useState('');
  const [roleId, setRoleId] = useState('');
  const [roles, setRoles] = useState([]);
  const [refresh, setRefresh] = useState(0);
  const [modal, setModal] = useState(null);
  const [working, setWorking] = useState(false);
  const search = useSearch(setPage);
  const readRoles = can(me, 'roles:read');
  const assign = readRoles && can(me, 'roles:assign');
  const allowedRoleId = readRoles ? roleId : '';
  const { result, busy, error } = usePage('/users', { page, limit, q: search.query || undefined,
    status: status || undefined, roleId: allowedRoleId || undefined }, refresh, notify, setPage);
  useEffect(() => {
    if (!readRoles) return;
    const controller = new AbortController();
    async function loadRoles() {
      try { setRoles(await allPages('/roles', { signal: controller.signal })); }
      catch (err) { if (!controller.signal.aborted && err.status !== 401) notify('error', err.message); }
    }
    loadRoles();
    return () => controller.abort();
  }, [readRoles, notify, refresh]);
  const update = () => setRefresh(value => value + 1);
  async function runUserAction(user, remove) {
    if (remove && !confirm('Xóa người dùng ' + user.fullName + '?')) return;
    setWorking(true);
    try {
      if (remove) await api.delete(endpoint('users', user));
      else await api.patch(endpoint('users', user), { status: user.status === 'active' ? 'locked' : 'active' });
      notify('success', remove ? 'Đã xóa người dùng.' : 'Đã cập nhật trạng thái.');
      update();
    } catch (err) {
      if (err.status !== 401) notify('error', err.message);
      if (err.status === 404) update();
    } finally { setWorking(false); }
  }
  const rows = result?.data || [];
  const mayEdit = can(me, 'users:update');
  const mayDelete = can(me, 'users:delete');
  return <><h2>Người dùng</h2>
    <div className="toolbar">
      <Search {...search} label="Tìm theo họ tên hoặc email" />
      <select aria-label="Trạng thái" value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}>
        <option value="">Mọi trạng thái</option><option value="active">Hoạt động</option><option value="locked">Đã khóa</option>
      </select>
      {readRoles && <select aria-label="Lọc theo vai trò" value={allowedRoleId} onChange={event => { setRoleId(event.target.value); setPage(1); }}>
        <option value="">Mọi vai trò</option>{roles.map(role => <option value={role.id} key={role.id}>{role.name}</option>)}
      </select>}
      {can(me, 'users:create') && <button className="primary" onClick={() => setModal({ type: 'user' })}>+ Thêm người dùng</button>}
    </div>
    {busy ? <p role="status">Đang tải người dùng…</p> : error ? <p className="error">{error}</p> : <div className="scroll"><table>
      <thead><tr><th>STT</th><th>Họ tên</th><th>Email</th><th>Vai trò</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
      <tbody>{!rows.length && <tr><td colSpan="6">Không có dữ liệu</td></tr>}
        {rows.map((user, index) => <tr key={user.id}>
          <td>{(result.meta.page - 1) * limit + index + 1}</td><td>{user.fullName}{own(me, user) && ' (bạn)'}</td>
          <td>{user.email}</td><td><Badges values={user.roles.map(role => role.name)} /></td>
          <td><span className={'badge ' + user.status}>{user.status === 'locked' ? 'Đã khóa' : 'Hoạt động'}</span></td>
          <td><div className="actions">
            {mayEdit && <button onClick={() => setModal({ type: 'user', user })}>Sửa</button>}
            {assign && <button onClick={() => setModal({ type: 'assign', user })}>Vai trò</button>}
            {mayEdit && <button disabled={own(me, user) || working} onClick={() => runUserAction(user, false)}>{user.status === 'locked' ? 'Mở khóa' : 'Khóa'}</button>}
            {mayDelete && <button className="danger" disabled={own(me, user) || working} onClick={() => runUserAction(user, true)}>Xóa</button>}
            {!mayEdit && !mayDelete && !assign && '—'}
          </div></td>
        </tr>)}
      </tbody></table></div>}
    <Pager meta={result?.meta} {...{ page, limit, setPage, setLimit }} />
    {modal?.type === 'user' && <UserEditor user={modal.user} roles={roles} me={me} canAssign={assign} notify={notify}
      close={() => setModal(null)} saved={async () => {
        setModal(null); update();
        if (modal.user && own(me, modal.user)) await reloadMe();
      }} missing={() => { setModal(null); update(); }} />}
    {modal?.type === 'assign' && <Assignment user={modal.user} roles={roles} me={me} notify={notify}
      close={() => setModal(null)} saved={async () => {
        setModal(null); update();
        if (own(me, modal.user)) await reloadMe();
      }} />}
  </>;
}

function UserEditor({ user, roles, me, canAssign, notify, close, saved, missing }) {
  const [form, setForm] = useState({ email: user?.email || '', fullName: user?.fullName || '', phone: user?.phone || '', password: '' });
  const [selected, setSelected] = useState([]);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const values = { email: form.email.trim().toLowerCase(), fullName: form.fullName.trim(), phone: form.phone.trim() || null };
    const password = form.password.trim();
    const issues = {};
    if (!emailPattern.test(values.email)) issues.email = 'Email không đúng định dạng.';
    if (values.fullName.length < 2 || values.fullName.length > 100) issues.fullName = 'Họ tên cần 2–100 ký tự.';
    if (values.phone && !phonePattern.test(values.phone)) issues.phone = 'Dùng định dạng E.164, ví dụ +84912345678.';
    if (!user && (!passwordPattern.test(password) || new TextEncoder().encode(password).length > 72)) {
      issues.password = 'Cần ít nhất 8 ký tự, chữ hoa, số, ký tự đặc biệt và tối đa 72 byte.';
    }
    setErrors(issues);
    if (Object.keys(issues).length) return;
    setBusy(true);
    try {
      if (user) {
        const patch = changes(values, user);
        if (Object.keys(patch).length) await api.patch(endpoint('users', user), patch);
      } else await api.post('/users', { ...values, password, ...(canAssign && selected.length ? { roleIds: selected } : {}) });
      notify('success', user ? 'Đã cập nhật người dùng.' : 'Đã tạo người dùng.');
      await saved();
    } catch (error) {
      const fields = errorFields(error, ['EMAIL_ALREADY_EXISTS', 'email']);
      setErrors(fields);
      if (!Object.keys(fields).length && error.status !== 401) notify('error', error.message);
      if (error.status === 404) missing();
    } finally { setBusy(false); }
  }
  const props = { form, setForm, errors };
  return <Modal title={user ? 'Sửa người dùng' : 'Thêm người dùng'} {...{ busy, close }}>
    <form onSubmit={submit} noValidate>
      <Field {...props} name="email" label="Email *" type="email" />
      <Field {...props} name="fullName" label="Họ tên *" />
      <Field {...props} name="phone" label="Số điện thoại" type="tel" />
      {!user && <Field {...props} name="password" label="Mật khẩu *" type="password" />}
      {!user && canAssign && <RoleChoices {...{ roles, me, selected, setSelected, busy }} />}
      {errors.roleIds && <p className="error">{errors.roleIds}</p>}
      <FormActions {...{ busy, close }} />
    </form>
  </Modal>;
}

function Assignment({ user, roles, me, notify, close, saved }) {
  const initial = user.roles.map(role => role.id);
  const [selected, setSelected] = useState(initial);
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const adds = selected.filter(id => !initial.includes(id));
    const removes = initial.filter(id => !selected.includes(id));
    const operations = [
      ...adds.map(id => ({ id, action: 'gán', send: api.put.bind(api) })),
      ...removes.map(id => ({ id, action: 'gỡ', send: api.delete.bind(api) })),
    ];
    if (!operations.length) return close();
    setBusy(true);
    try {
      const results = await Promise.allSettled(operations.map(op => op.send(endpoint('users', user) + '/roles/' + op.id)));
      const failed = results.flatMap((result, index) => {
        if (result.status !== 'rejected' || result.reason.status === 401) return [];
        const { id, action } = operations[index];
        return ['Không thể ' + action + ' ' + (roles.find(role => role.id === id)?.name || id) + '. ' + result.reason.message];
      });
      if (failed.length) notify('error', failed.join(' '));
      else if (results.every(result => result.status === 'fulfilled')) notify('success', 'Đã cập nhật vai trò.');
      await saved();
    } catch (error) {
      if (error.status !== 401) notify('error', error.message);
    } finally { setBusy(false); }
  }
  return <Modal title={'Vai trò của ' + user.fullName} {...{ busy, close }}>
    <form onSubmit={submit}>
      <RoleChoices {...{ roles, me, selected, setSelected, busy }} locked={own(me, user) ? initial : []} />
      <FormActions {...{ busy, close }} />
    </form>
  </Modal>;
}

function Roles({ me, notify, reloadMe }) {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [refresh, setRefresh] = useState(0);
  const [catalog, setCatalog] = useState([]);
  const [modal, setModal] = useState(null);
  const [working, setWorking] = useState(false);
  const search = useSearch(setPage);
  const readPermissions = can(me, 'permissions:read');
  const { result, busy, error } = usePage('/roles', { page, limit, q: search.query || undefined }, refresh, notify, setPage);
  useEffect(() => {
    if (!readPermissions) return;
    const controller = new AbortController();
    async function loadCatalog() {
      try { setCatalog((await get('/permissions', { signal: controller.signal })).data); }
      catch (err) { if (!controller.signal.aborted && err.status !== 401) notify('error', err.message); }
    }
    loadCatalog();
    return () => controller.abort();
  }, [readPermissions, notify]);
  const reload = () => setRefresh(value => value + 1);
  async function remove(role) {
    if (!confirm('Xóa vai trò ' + role.name + '?')) return;
    setWorking(true);
    try {
      await api.delete(endpoint('roles', role));
      notify('success', 'Đã xóa vai trò.');
      reload();
    } catch (err) {
      if (err.status !== 401) notify('error', err.message);
      if (err.status === 404) reload();
    } finally { setWorking(false); }
  }
  const rows = result?.data || [];
  return <><h2>Vai trò</h2><div className="toolbar">
    <Search {...search} label="Tìm theo tên hoặc mã vai trò" />
    {can(me, 'roles:create') && <button className="primary" onClick={() => setModal({})}>+ Thêm vai trò</button>}
  </div>
  {busy ? <p role="status">Đang tải vai trò…</p> : error ? <p className="error">{error}</p> : <div className="scroll"><table>
    <thead><tr><th>Mã</th><th>Tên</th><th>Quyền</th><th>Người dùng</th><th>Loại</th><th>Thao tác</th></tr></thead>
    <tbody>{!rows.length && <tr><td colSpan="6">Không có dữ liệu</td></tr>}
      {rows.map(role => <tr key={role.id}><td>{role.code}</td><td>{role.name}{role.description && <><br /><small>{role.description}</small></>}</td>
        <td><Badges values={role.permissions} /></td><td>{role.userCount}</td>
        <td><span className={'badge ' + (role.isSystem ? 'system' : '')}>{role.isSystem ? 'Hệ thống' : 'Tùy chỉnh'}</span></td>
        <td><div className="actions">
          {can(me, 'roles:update') && <button onClick={() => setModal({ role })}>Sửa</button>}
          {can(me, 'roles:delete') && !role.isSystem && <button className="danger" disabled={working} onClick={() => remove(role)}>Xóa</button>}
        </div></td></tr>)}
    </tbody></table></div>}
  <Pager meta={result?.meta} {...{ page, limit, setPage, setLimit }} />
  {modal && <RoleEditor role={modal.role} catalog={readPermissions ? catalog : []} me={me} notify={notify}
    close={() => setModal(null)} saved={async close => {
      reload();
      if (close) setModal(null);
      await reloadMe();
    }} />}
  </>;
}

function RoleEditor({ role, catalog, me, notify, close, saved }) {
  const [form, setForm] = useState({ code: role?.code || '', name: role?.name || '', description: role?.description || '' });
  const [permissions, setPermissions] = useState(role?.permissions || []);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const groups = Object.groupBy ? Object.groupBy(catalog, permission => permission.resource)
    : catalog.reduce((result, permission) => {
      (result[permission.resource] ||= []).push(permission);
      return result;
    }, {});
  async function submit(event) {
    event.preventDefault();
    const code = form.code.trim();
    const values = { name: form.name.trim(), description: form.description.trim() || null };
    const issues = {};
    if (!role && !/^[a-z][a-z0-9-]{2,49}$/.test(code)) issues.code = 'Dùng 3–50 ký tự, bắt đầu bằng chữ thường.';
    if (values.name.length < 2 || values.name.length > 100) issues.name = 'Tên cần 2–100 ký tự.';
    setErrors(issues);
    if (Object.keys(issues).length) return;
    setBusy(true);
    let partiallySaved = false;
    try {
      if (!role) await api.post('/roles', { code, ...values, permissions });
      else {
        const path = endpoint('roles', role);
        const patch = changes(values, role);
        if (Object.keys(patch).length) {
          await api.patch(path, patch);
          partiallySaved = true;
        }
        const changed = permissions.length !== role.permissions.length || permissions.some(code => !role.permissions.includes(code));
        if (!role.isSystem && changed) await api.put(path + '/permissions', { permissions });
      }
      notify('success', role ? 'Đã cập nhật vai trò.' : 'Đã tạo vai trò.');
      await saved(true);
    } catch (err) {
      const fields = errorFields(err, ['ROLE_CODE_EXISTS', 'code']);
      setErrors(fields);
      if (err.status !== 401 && !Object.keys(fields).length) {
        notify('error', partiallySaved ? 'Thông tin vai trò đã lưu. ' + err.message : err.message);
      }
      if (partiallySaved || err.status === 404) await saved(err.status === 404);
    } finally { setBusy(false); }
  }
  const props = { form, setForm, errors };
  return <Modal title={role ? 'Sửa vai trò' : 'Thêm vai trò'} {...{ busy, close }}>
    <form onSubmit={submit} noValidate>
      {!role && <Field {...props} name="code" label="Mã vai trò *" />}
      <Field {...props} name="name" label="Tên vai trò *" />
      <Field {...props} name="description" label="Mô tả" type="textarea" />
      {Object.entries(groups).map(([group, entries]) => <fieldset key={group}><legend>{group}</legend>
        {entries.map(permission => <label className="check" key={permission.code}>
          <input type="checkbox" disabled={busy || role?.isSystem || !can(me, permission.code)}
            checked={permissions.includes(permission.code)} onChange={() => setPermissions(toggle(permissions, permission.code))} />
          <span>{permission.code}<br /><small>{permission.description}</small></span>
        </label>)}
      </fieldset>)}
      {errors.permissions && <p className="error">{errors.permissions}</p>}
      <FormActions {...{ busy, close }} />
    </form>
  </Modal>;
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
