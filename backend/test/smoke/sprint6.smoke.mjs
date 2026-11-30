// Sprint 5+6 smoke test against a RUNNING API and a migrated + seeded database.
// Creates its own users/requests (unique emails), so it is safe to re-run.
//   ADMIN_PASSWORD=... BASE_URL=http://localhost:3000/api node test/smoke/sprint6.smoke.mjs
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:3000/api';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@fixflow.local';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_PASSWORD) { console.error('Set ADMIN_PASSWORD (and optionally BASE_URL, ADMIN_EMAIL).'); process.exit(2); }
let passed = 0, failed = 0;
const fails = [];
function check(name, cond, extra = '') {
  if (cond) passed++; else { failed++; fails.push(name + (extra ? ' -> ' + extra : '')); }
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '  ' + extra));
}
async function call(method, path, token, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null; try { json = await res.json(); } catch {}
  return { status: res.status, body: json, data: json?.data, meta: json?.meta };
}
const login = async (email, password) => (await call('POST', '/auth/login', null, { email, password })).data.accessToken;

const stamp = Date.now();
const admin = await login(ADMIN_EMAIL, ADMIN_PASSWORD);

const mk = async (role, name) => {
  const email = `${role}.${name}.${stamp}@t.com`;
  const r = await call('POST', '/users', admin, { fullName: `${name} ${role}`, email, password: 'Passw0rd!x', role });
  if (r.status !== 201) console.log('create user failed', r.status, JSON.stringify(r.body));
  return { email, id: r.data?.id, token: await login(email, 'Passw0rd!x'), name: `${name} ${role}` };
};
const sup = await mk('supervisor', 'Sara');
const t1 = await mk('technician', 'Omar');
const t2 = await mk('technician', 'Nour');

const cEmail = `cust.${stamp}@t.com`;
const reg = await call('POST', '/auth/register', null, { fullName: 'Carl Customer', email: cEmail, password: 'Passw0rd!x' });
check('customer registers', reg.status === 201, JSON.stringify(reg.body));
const cust = await login(cEmail, 'Passw0rd!x');
const types = (await call('GET', '/service-types', cust)).data;
const serviceTypeId = types[0].id;

async function newRequest(title) {
  const r = await call('POST', '/service-requests', cust, {
    serviceTypeId, title, description: 'desc long enough', address: '1 Nile St', contactPhone: '01000000000',
  });
  return r.data;
}
const review = (id) => call('PATCH', `/service-requests/${id}/review`, sup.token, { priority: 'high' });
const assign = (id, tech, extra = {}) => call('POST', `/service-requests/${id}/assign`, sup.token, { technicianId: tech.id, ...extra });

// ---------- main flow ----------
const r1 = await newRequest('Leaking pipe');
await review(r1.id);
const a1 = await assign(r1.id, t1, { scheduledAt: '2030-01-01T10:00:00.000Z' });
check('assign works (WorkOrder registered)', a1.status === 201 || a1.status === 200, JSON.stringify(a1.body));
const woId = a1.data?.workOrder?.id;
check('assign returns work order id', !!woId);

const my1 = await call('GET', '/work-orders/my', t1.token);
check('S6-1 tech1 sees own job', my1.status === 200 && my1.data.length === 1, JSON.stringify(my1.body)?.slice(0, 300));
check('S6-1 card has code/type/address/status/schedule', my1.data[0]?.serviceRequest?.code && my1.data[0].serviceRequest.serviceType?.name && my1.data[0].serviceRequest.address && my1.data[0].serviceRequest.status === 'assigned' && my1.data[0].scheduledAt, JSON.stringify(my1.data[0]));
check('S6-1 pagination meta', my1.meta?.total === 1 && my1.meta?.page === 1 && my1.meta?.totalPages === 1, JSON.stringify(my1.meta));
const my2 = await call('GET', '/work-orders/my', t2.token);
check('S6-1 tech2 sees no jobs of tech1', my2.status === 200 && my2.data.length === 0);
check('S6-1 customer forbidden', (await call('GET', '/work-orders/my', cust)).status === 403);
check('S6-1 supervisor forbidden on /my', (await call('GET', '/work-orders/my', sup.token)).status === 403);
check('S6-1 no token = 401', (await call('GET', '/work-orders/my', null)).status === 401);
check('S6-1 status filter hit', (await call('GET', '/work-orders/my?status=assigned', t1.token)).data.length === 1);
check('S6-1 status filter miss', (await call('GET', '/work-orders/my?status=in_progress', t1.token)).data.length === 0);
check('S6-1 bad status = 400', (await call('GET', '/work-orders/my?status=nope', t1.token)).status === 400);
check('S6-1 limit>50 = 400', (await call('GET', '/work-orders/my?limit=51', t1.token)).status === 400);

// other technician is locked out
check('S6-2 other tech cannot read job (404)', (await call('GET', `/work-orders/${woId}`, t2.token)).status === 404);
check('S6-2 other tech cannot start (404)', (await call('PATCH', `/work-orders/${woId}/start`, t2.token)).status === 404);
check('S6-2 other tech cannot log (404)', (await call('POST', `/work-orders/${woId}/logs`, t2.token, { note: 'x' })).status === 404);
check('S6-2 other tech cannot submit (404)', (await call('POST', `/work-orders/${woId}/submit-review`, t2.token, { summary: 'x' })).status === 404);
check('S6-2 other tech cannot list logs (404)', (await call('GET', `/work-orders/${woId}/logs`, t2.token)).status === 404);
check('S6-2 supervisor cannot start (403)', (await call('PATCH', `/work-orders/${woId}/start`, sup.token)).status === 403);
check('bad uuid = 400', (await call('GET', '/work-orders/not-a-uuid', t1.token)).status === 400);
check('unknown uuid = 404', (await call('GET', '/work-orders/00000000-0000-4000-8000-000000000000', t1.token)).status === 404);

// rules before start
check('S6-3 log before start = 400', (await call('POST', `/work-orders/${woId}/logs`, t1.token, { note: 'too early' })).status === 400);
check('S6-4 submit before start = 400', (await call('POST', `/work-orders/${woId}/submit-review`, t1.token, { summary: 'too early' })).status === 400);

const st = await call('PATCH', `/work-orders/${woId}/start`, t1.token);
check('S6-2 assigned tech starts', st.status === 200 && st.data?.serviceRequest?.status === 'in_progress' && !!st.data?.workOrder?.startedAt, JSON.stringify(st.body)?.slice(0, 300));
check('S6-2 start twice = 400', (await call('PATCH', `/work-orders/${woId}/start`, t1.token)).status === 400);

const l1 = await call('POST', `/work-orders/${woId}/logs`, t1.token, { note: '  Found corroded joint  ' });
check('S6-3 add log = 201 (trimmed, with author)', l1.status === 201 && l1.data?.note === 'Found corroded joint' && l1.data?.author?.fullName === t1.name, JSON.stringify(l1.body));
await new Promise((r) => setTimeout(r, 30));
const l2 = await call('POST', `/work-orders/${woId}/logs`, t1.token, { note: 'Replaced joint' });
check('S6-3 second log', l2.status === 201);
check('S6-3 empty note = 400', (await call('POST', `/work-orders/${woId}/logs`, t1.token, { note: '   ' })).status === 400);
check('S6-3 missing note = 400', (await call('POST', `/work-orders/${woId}/logs`, t1.token, {})).status === 400);
check('S6-3 too long note = 400', (await call('POST', `/work-orders/${woId}/logs`, t1.token, { note: 'x'.repeat(2001) })).status === 400);
check('S6-3 unknown field rejected', (await call('POST', `/work-orders/${woId}/logs`, t1.token, { note: 'x', authorId: 'y' })).status === 400);

const logs = await call('GET', `/work-orders/${woId}/logs`, t1.token);
check('S6-3 GET logs newest first with author', logs.status === 200 && logs.data.length === 2 && logs.data[0].note === 'Replaced joint' && logs.data[0].author?.fullName === t1.name && !logs.data[0].author?.passwordHash, JSON.stringify(logs.data));
check('S6-3 supervisor can read logs', (await call('GET', `/work-orders/${woId}/logs`, sup.token)).data?.length === 2);
check('S6-3 customer cannot read logs', (await call('GET', `/work-orders/${woId}/logs`, cust)).status === 403);

const det = await call('GET', `/work-orders/${woId}`, sup.token);
check('details (supervisor): request + type + customer + technician + logs', det.status === 200 && det.data.serviceRequest?.code === r1.code && det.data.serviceRequest.serviceType?.name && det.data.serviceRequest.customer?.fullName === 'Carl Customer' && det.data.technician?.fullName === t1.name && det.data.logs?.length === 2 && det.data.startedAt, JSON.stringify(det.body)?.slice(0, 500));
check('details never leak password hash', !JSON.stringify(det.body).includes('passwordHash'));
const detT = await call('GET', `/work-orders/${woId}`, t1.token);
check('details (own technician)', detT.status === 200 && detT.data.logs.length === 2);

// submit rules
check('S6-4 missing summary = 400', (await call('POST', `/work-orders/${woId}/submit-review`, t1.token, {})).status === 400);
check('S6-4 blank summary = 400', (await call('POST', `/work-orders/${woId}/submit-review`, t1.token, { summary: '   ' })).status === 400);
const stillIn = await call('GET', `/service-requests/${r1.id}`, sup.token);
check('S6-4 failed submits left status In Progress', stillIn.data.status === 'in_progress');
const sub = await call('POST', `/work-orders/${woId}/submit-review`, t1.token, { summary: ' Pipe fixed and tested ' });
check('S6-4 submit ok -> pending_review + summary + submittedAt', sub.status === 200 && sub.data?.serviceRequest?.status === 'pending_review' && sub.data?.workOrder?.summary === 'Pipe fixed and tested' && !!sub.data?.workOrder?.submittedAt, JSON.stringify(sub.body)?.slice(0, 400));
check('S6-4 submit twice = 400', (await call('POST', `/work-orders/${woId}/submit-review`, t1.token, { summary: 'again' })).status === 400);
check('S6-3 log after submit = 400', (await call('POST', `/work-orders/${woId}/logs`, t1.token, { note: 'late' })).status === 400);
const hist = await call('GET', `/service-requests/${r1.id}/history`, sup.token);
const steps = [...hist.data].reverse().map((h) => `${h.oldStatus ?? '-'}>${h.newStatus}`);
check('history shows the whole journey with who', JSON.stringify(steps) === JSON.stringify(['-&gt;new'.replace('&gt;', '>'), 'new>reviewed', 'reviewed>assigned', 'assigned>in_progress', 'in_progress>pending_review']) && hist.data[0].changedBy?.fullName === t1.name, JSON.stringify(steps));
const myAfter = await call('GET', '/work-orders/my?status=pending_review', t1.token);
check('job card now pending_review', myAfter.data?.length === 1);

// technician cannot use supervisor transitions
const r2 = await newRequest('Broken socket');
check('tech cannot review (403)', (await call('PATCH', `/service-requests/${r2.id}/review`, t1.token, { priority: 'low' })).status === 403);
check('tech cannot assign (403)', (await call('POST', `/service-requests/${r2.id}/assign`, t1.token, { technicianId: t1.id })).status === 403);

// reassign: old technician locked out, new one can work
await review(r2.id);
const a2 = await assign(r2.id, t1);
const wo2 = a2.data.workOrder.id;
const re = await call('PATCH', `/service-requests/${r2.id}/reassign`, sup.token, { technicianId: t2.id });
check('reassign ok', re.status === 200, JSON.stringify(re.body));
check('reassign: old tech start = 404', (await call('PATCH', `/work-orders/${wo2}/start`, t1.token)).status === 404);
check('reassign: old tech no longer sees job', (await call('GET', '/work-orders/my?status=assigned', t1.token)).data.length === 0);
check('reassign: new tech start ok', (await call('PATCH', `/work-orders/${wo2}/start`, t2.token)).status === 200);
const h2 = await call('GET', `/service-requests/${r2.id}/history`, sup.token);
check('reassign recorded in history', h2.data.some((h) => h.oldStatus === 'assigned' && h.newStatus === 'assigned' && /Reassigned to Nour/.test(h.reason ?? '')), JSON.stringify(h2.data.map((h) => h.reason)));

// pagination across several jobs
for (let i = 0; i < 3; i++) { const r = await newRequest('Job ' + i); await review(r.id); await assign(r.id, t2); }
const p1 = await call('GET', '/work-orders/my?limit=2&page=1', t2.token);
const p2 = await call('GET', '/work-orders/my?limit=2&page=2', t2.token);
const ids = [...p1.data, ...p2.data].map((x) => x.id);
check('pagination: 4 jobs over pages of 2, no duplicates', p1.meta.total === 4 && p1.meta.totalPages === 2 && p1.data.length === 2 && p2.data.length === 2 && new Set(ids).size === 4, JSON.stringify([p1.meta, ids.length]));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) console.log('FAILED:\n' + fails.join('\n'));
process.exit(failed ? 1 : 0);
