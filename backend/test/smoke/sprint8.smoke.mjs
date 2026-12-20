// Sprint 8 smoke test against a RUNNING API and a migrated + seeded database:
// GET /reports/summary (statuses, overdue, average time, technician performance, date range,
// permissions, validation). It builds a known set of requests and checks how the numbers CHANGE
// (deltas), so it works on any database and is safe to re-run.
//   ADMIN_PASSWORD=... BASE_URL=http://localhost:3000/api node test/smoke/sprint8.smoke.mjs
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
  return { status: res.status, body: json, data: json?.data };
}
const login = async (email, password) => (await call('POST', '/auth/login', null, { email, password })).data.accessToken;

const STATUSES = ['new', 'reviewed', 'assigned', 'in_progress', 'pending_review', 'completed', 'cancelled'];
const day = (offset) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
const iso = (offset) => new Date(Date.now() + offset * 864e5).toISOString();
const counts = (summary) => Object.fromEntries(summary.byStatus.map((s) => [s.status, s.count]));

const stamp = Date.now();
const admin = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
const mk = async (role, name) => {
  const email = `${role}.${name}.${stamp}@t.com`;
  const r = await call('POST', '/users', admin, { fullName: `${name} ${role}`, email, password: 'Passw0rd!x', role });
  if (r.status !== 201) console.log('create user failed', r.status, JSON.stringify(r.body));
  return { email, id: r.data?.id, token: await login(email, 'Passw0rd!x'), name: `${name} ${role}` };
};
const sup = await mk('supervisor', 'Sara');
const tA = await mk('technician', 'Amal');
const tB = await mk('technician', 'Bassem');
const cEmail = `cust.${stamp}@t.com`;
await call('POST', '/auth/register', null, { fullName: 'Carl Customer', email: cEmail, password: 'Passw0rd!x' });
const cust = await login(cEmail, 'Passw0rd!x');
const serviceTypeId = (await call('GET', '/service-types', cust)).data[0].id;

const summary = async (query = '', token = sup.token) => (await call('GET', `/reports/summary${query}`, token)).data;

// ---------------------------------------------------------------- shape, before any change
const before = await summary();
check('S8-1 summary = 200 with the agreed shape', before && 'byStatus' in before && 'overdue' in before && 'avgCompletionHours' in before && Array.isArray(before.perTechnician) && 'range' in before && 'total' in before);
check('S8-1 byStatus lists all 7 statuses in workflow order', JSON.stringify(before.byStatus.map((s) => s.status)) === JSON.stringify(STATUSES), JSON.stringify(before.byStatus));
check('S8-1 counts are integers and total is their sum', before.byStatus.every((s) => Number.isInteger(s.count) && s.count >= 0) && before.total === before.byStatus.reduce((a, s) => a + s.count, 0));
check('S8-1 no range given = range is null/null', before.range.from === null && before.range.to === null);
check('S8-1 admin can read it too', (await call('GET', '/reports/summary', admin)).status === 200);

// ---------------------------------------------------------------- build a known set of requests
const newRequest = async (title) => (await call('POST', '/service-requests', cust, {
  serviceTypeId, title, description: 'description long enough', address: '1 Nile St', contactPhone: '01000000000',
})).data.id;
const review = (id) => call('PATCH', `/service-requests/${id}/review`, sup.token, { priority: 'medium' });
const assign = async (id, tech, scheduledAt) => (await call('POST', `/service-requests/${id}/assign`, sup.token, { technicianId: tech.id, scheduledAt })).data.workOrder.id;
const start = (wo, tech) => call('PATCH', `/work-orders/${wo}/start`, tech.token);
const submit = (wo, tech) => call('POST', `/work-orders/${wo}/submit-review`, tech.token, { summary: 'Done and tested' });
const approve = (wo) => call('POST', `/work-orders/${wo}/approve`, sup.token);

const yesterday = iso(-1), tomorrow = iso(1);
await newRequest('S8 new');                                              // new
const rReviewed = await newRequest('S8 reviewed'); await review(rReviewed);   // reviewed
const rA1 = await newRequest('S8 assigned late'); await review(rA1); await assign(rA1, tA, yesterday);        // assigned, overdue
const rA2 = await newRequest('S8 assigned on time'); await review(rA2); await assign(rA2, tA, tomorrow);      // assigned, not overdue
const rI = await newRequest('S8 in progress late'); await review(rI); const wI = await assign(rI, tB, yesterday); await start(wI, tB); // in_progress, overdue
const rP = await newRequest('S8 pending review'); await review(rP); const wP = await assign(rP, tA, yesterday); await start(wP, tA); await submit(wP, tA); // pending_review, past appointment but NOT overdue
const rC1 = await newRequest('S8 completed A'); await review(rC1); const wC1 = await assign(rC1, tA, yesterday); await start(wC1, tA); await submit(wC1, tA); await approve(wC1);
const rC2 = await newRequest('S8 completed B'); await review(rC2); const wC2 = await assign(rC2, tB, yesterday); await start(wC2, tB); await submit(wC2, tB); await approve(wC2);
const rX = await newRequest('S8 cancelled');
check('setup: the customer can cancel a new request', (await call('PATCH', `/service-requests/${rX}/cancel`, cust, { reason: 'No longer needed' })).status === 200);

// ---------------------------------------------------------------- the numbers
const after = await summary();
const b0 = counts(before), b1 = counts(after);
const delta = Object.fromEntries(STATUSES.map((s) => [s, b1[s] - b0[s]]));
check('S8-1 byStatus changed exactly as built (1,1,2,1,1,2,1)', JSON.stringify(Object.values(delta)) === JSON.stringify([1, 1, 2, 1, 1, 2, 1]), JSON.stringify(delta));
check('S8-1 total grew by 9', after.total - before.total === 9, `${before.total} -> ${after.total}`);
check('S8-1 overdue grew by exactly 2 (assigned + in progress with a past appointment)', after.overdue - before.overdue === 2, `${before.overdue} -> ${after.overdue}`);
check('S8-1 average completion time is a number >= 0 once something is completed', typeof after.avgCompletionHours === 'number' && after.avgCompletionHours >= 0, String(after.avgCompletionHours));

const row = (s, t) => s.perTechnician.find((p) => p.technicianId === t.id);
check('S8-1 technician A: 1 completed, 3 active (assigned x2 + pending review)', row(after, tA)?.completed === 1 && row(after, tA)?.active === 3, JSON.stringify(row(after, tA)));
check('S8-1 technician B: 1 completed, 1 active (in progress)', row(after, tB)?.completed === 1 && row(after, tB)?.active === 1, JSON.stringify(row(after, tB)));
check('S8-1 performance rows have id, name and whole numbers only', after.perTechnician.every((p) => p.technicianId && p.fullName && Number.isInteger(p.completed) && Number.isInteger(p.active)));
const sorted = after.perTechnician.every((p, i, all) => i === 0 || all[i - 1].completed >= p.completed);
check('S8-1 technicians are ordered by completed jobs (most first)', sorted);
check('S8-1 only technicians are listed', !after.perTechnician.some((p) => [sup.id].includes(p.technicianId)));

// ---------------------------------------------------------------- date range
const today = await summary(`?from=${day(0)}&to=${day(0)}`);
check('S8-1 today..today includes everything just created', counts(today).completed >= 2 && row(today, tA)?.completed === 1 && row(today, tA)?.active === 3 && row(today, tB)?.completed === 1);
check('S8-1 range is echoed back', today.range.from === day(0) && today.range.to === day(0));
const onlyTo = await summary(`?to=${day(0)}`);
check('S8-1 only "to" = today still includes today (whole last day)', row(onlyTo, tA)?.completed === 1);
const onlyFrom = await summary(`?from=${day(0)}`);
check('S8-1 only "from" = today works', row(onlyFrom, tA)?.completed === 1);
const future = await summary(`?from=${day(1)}`);
check('S8-1 a range in the future is empty: zeros, no overdue, average null', future.total === 0 && future.overdue === 0 && future.avgCompletionHours === null && future.byStatus.every((s) => s.count === 0), JSON.stringify(future).slice(0, 200));
check('S8-1 an empty range still lists technicians with zeros', row(future, tA)?.completed === 0 && row(future, tA)?.active === 0 && row(future, tB)?.completed === 0);
const past = await summary(`?to=${day(-1)}`);
check('S8-1 "to" = yesterday leaves out today\'s requests', row(past, tA)?.completed === 0 && row(past, tA)?.active === 0);
const week = await summary(`?from=${day(-7)}&to=${day(0)}`);
check('S8-1 last 7 days includes today\'s requests', row(week, tA)?.completed === 1);

// ---------------------------------------------------------------- permissions
check('S8-1 customer = 403', (await call('GET', '/reports/summary', cust)).status === 403);
check('S8-1 technician = 403', (await call('GET', '/reports/summary', tA.token)).status === 403);
check('S8-1 no token = 401', (await call('GET', '/reports/summary', null)).status === 401);

// ---------------------------------------------------------------- validation
for (const [label, query] of [
  ['not a date', '?from=abc'],
  ['wrong format', '?from=01-12-2026'],
  ['month 13', '?from=2026-13-01'],
  ['31st of February', '?to=2026-02-31'],
  ['from after to', `?from=${day(2)}&to=${day(0)}`],
  ['unknown parameter', '?foo=1'],
]) {
  const r = await call('GET', `/reports/summary${query}`, sup.token);
  check(`S8-1 bad range (${label}) = 400 with a message`, r.status === 400 && typeof r.body?.message === 'string', `${r.status} ${JSON.stringify(r.body)}`);
}
check('S8-1 from = to on the same day is valid', (await call('GET', `/reports/summary?from=${day(0)}&to=${day(0)}`, sup.token)).status === 200);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) console.log('FAILED:\n' + fails.join('\n'));
process.exit(failed ? 1 : 0);
