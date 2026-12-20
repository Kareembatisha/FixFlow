// Sprint 7 smoke test against a RUNNING API and a migrated + seeded database:
// photo upload, protected file serving, approve / reject and the full MVP journey.
// Creates its own users/requests (unique emails), so it is safe to re-run.
//   ADMIN_PASSWORD=... BASE_URL=http://localhost:3000/api node test/smoke/sprint7.smoke.mjs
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
// multipart upload: bytes + the mimetype/filename the client claims
async function upload(workOrderId, token, bytes, { type = 'image/png', name = 'photo.png', category } = {}) {
  const form = new FormData();
  if (bytes) form.append('file', new Blob([bytes], { type }), name);
  if (category) form.append('category', category);
  const res = await fetch(`${BASE}/work-orders/${workOrderId}/attachments`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  let json = null; try { json = await res.json(); } catch {}
  return { status: res.status, body: json, data: json?.data };
}
async function download(workOrderId, attachmentId, token) {
  const res = await fetch(`${BASE}/work-orders/${workOrderId}/attachments/${attachmentId}/file`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return { status: res.status, type: res.headers.get('content-type'), nosniff: res.headers.get('x-content-type-options'), bytes: Buffer.from(await res.arrayBuffer()) };
}
const login = async (email, password) => (await call('POST', '/auth/login', null, { email, password })).data.accessToken;

// ---- tiny valid image files (only the signature + a bit of payload matters) ----
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('png-payload-1')]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('jpg-payload-2')]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x10, 0, 0, 0]), Buffer.from('WEBP'), Buffer.from('webp-payload-3')]);
const PDF = Buffer.from('%PDF-1.4 fake pdf');
const TEXT = Buffer.from('this is plain text pretending to be a photo');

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
await call('POST', '/auth/register', null, { fullName: 'Carl Customer', email: cEmail, password: 'Passw0rd!x' });
const cust = await login(cEmail, 'Passw0rd!x');
const serviceTypeId = (await call('GET', '/service-types', cust)).data[0].id;

async function newJob(title, tech = t1) {
  const r = (await call('POST', '/service-requests', cust, {
    serviceTypeId, title, description: 'desc long enough', address: '1 Nile St', contactPhone: '01000000000',
  })).data;
  await call('PATCH', `/service-requests/${r.id}/review`, sup.token, { priority: 'high' });
  const a = await call('POST', `/service-requests/${r.id}/assign`, sup.token, { technicianId: tech.id });
  return { requestId: r.id, woId: a.data.workOrder.id };
}

// =============================== S7-1 / S7-2: photos ===============================
const { requestId, woId } = await newJob('Leaking pipe');

check('S7-1 upload before start = 400', (await upload(woId, t1.token, PNG)).status === 400);
await call('PATCH', `/work-orders/${woId}/start`, t1.token);

const up1 = await upload(woId, t1.token, PNG, { category: 'before' });
check('S7-1 png upload = 201 with metadata', up1.status === 201 && up1.data?.category === 'before' && up1.data?.mimeType === 'image/png' && up1.data?.size === PNG.length && up1.data?.originalName === 'photo.png' && up1.data?.uploadedBy?.fullName === t1.name, JSON.stringify(up1.body));
check('S7-1 response never leaks the disk name', !JSON.stringify(up1.body).includes('storedName'));
await new Promise((r) => setTimeout(r, 30));
const up2 = await upload(woId, t1.token, JPG, { type: 'image/jpeg', name: 'after.jpg', category: 'after' });
check('S7-1 jpeg upload = 201', up2.status === 201 && up2.data?.mimeType === 'image/jpeg', JSON.stringify(up2.body));
await new Promise((r) => setTimeout(r, 30));
const up3 = await upload(woId, t1.token, WEBP, { type: 'image/webp', name: 'تسريب المياه.webp' });
check('S7-1 webp upload = 201, category defaults to other', up3.status === 201 && up3.data?.mimeType === 'image/webp' && up3.data?.category === 'other', JSON.stringify(up3.body));
check('S7-1 Arabic file name is kept intact', up3.data?.originalName === 'تسريب المياه.webp', JSON.stringify(up3.data?.originalName));

check('S7-1 PDF (wrong type) = 400', (await upload(woId, t1.token, PDF, { type: 'application/pdf', name: 'a.pdf' })).status === 400);
check('S7-1 text pretending to be png = 400 (real bytes checked)', (await upload(woId, t1.token, TEXT, { type: 'image/png', name: 'fake.png' })).status === 400);
check('S7-1 pdf bytes labelled jpeg = 400', (await upload(woId, t1.token, PDF, { type: 'image/jpeg', name: 'fake.jpg' })).status === 400);
const big = await upload(woId, t1.token, Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]));
check('S7-1 file over 5MB = 413', big.status === 413, String(big.status) + ' ' + JSON.stringify(big.body));
check('S7-1 no file = 400', (await upload(woId, t1.token, null)).status === 400);
check('S7-1 bad category = 400', (await upload(woId, t1.token, PNG, { category: 'nope' })).status === 400);

check('S7-1 other technician cannot upload (404)', (await upload(woId, t2.token, PNG)).status === 404);
check('S7-1 supervisor cannot upload (403)', (await upload(woId, sup.token, PNG)).status === 403);
check('S7-1 customer cannot upload (403)', (await upload(woId, cust, PNG)).status === 403);
check('S7-1 no token = 401', (await upload(woId, null, PNG)).status === 401);
check('S7-1 bad work order id = 400', (await upload('not-a-uuid', t1.token, PNG)).status === 400);

const list = await call('GET', `/work-orders/${woId}/attachments`, t1.token);
check('S7-2 technician lists 3 photos, oldest first', list.status === 200 && list.data.length === 3 && list.data[0].category === 'before' && list.data[1].category === 'after' && list.data[2].mimeType === 'image/webp', JSON.stringify(list.body)?.slice(0, 300));
check('S7-2 list never leaks disk names', !JSON.stringify(list.body).includes('storedName'));
check('S7-2 supervisor lists photos', (await call('GET', `/work-orders/${woId}/attachments`, sup.token)).data?.length === 3);
check('S7-2 admin lists photos', (await call('GET', `/work-orders/${woId}/attachments`, admin)).data?.length === 3);
check('S7-2 other technician list = 404', (await call('GET', `/work-orders/${woId}/attachments`, t2.token)).status === 404);
check('S7-2 customer list = 403', (await call('GET', `/work-orders/${woId}/attachments`, cust)).status === 403);
check('S7-2 no token list = 401', (await call('GET', `/work-orders/${woId}/attachments`, null)).status === 401);

const att = list.data;
const f1 = await download(woId, att[0].id, t1.token);
check('S7-2 file download returns the exact bytes + image type', f1.status === 200 && f1.bytes.equals(PNG) && f1.type === 'image/png' && f1.nosniff === 'nosniff', `${f1.status} ${f1.type}`);
const f2 = await download(woId, att[1].id, sup.token);
check('S7-2 supervisor downloads jpeg', f2.status === 200 && f2.bytes.equals(JPG) && f2.type === 'image/jpeg');
check('S7-2 other technician download = 404', (await download(woId, att[0].id, t2.token)).status === 404);
check('S7-2 customer download = 403', (await download(woId, att[0].id, cust)).status === 403);
check('S7-2 no token download = 401', (await download(woId, att[0].id, null)).status === 401);
check('S7-2 unknown attachment = 404', (await download(woId, '00000000-0000-4000-8000-000000000000', t1.token)).status === 404);

// a photo of job A cannot be read through job B's URL
const other = await newJob('Other job', t1);
await call('PATCH', `/work-orders/${other.woId}/start`, t1.token);
check('S7-2 photo of another job via this job id = 404', (await download(other.woId, att[0].id, t1.token)).status === 404);

// =============================== S7-3: approve / reject ===============================
check('S7-3 approve while In Progress = 400', (await call('POST', `/work-orders/${woId}/approve`, sup.token)).status === 400);
check('S7-3 reject while In Progress = 400', (await call('POST', `/work-orders/${woId}/reject`, sup.token, { reason: 'x' })).status === 400);

await call('POST', `/work-orders/${woId}/submit-review`, t1.token, { summary: 'Pipe fixed, first attempt' });
check('S7-1 upload after submit = 400', (await upload(woId, t1.token, PNG)).status === 400);

check('S7-3 technician cannot approve (403)', (await call('POST', `/work-orders/${woId}/approve`, t1.token)).status === 403);
check('S7-3 technician cannot reject (403)', (await call('POST', `/work-orders/${woId}/reject`, t1.token, { reason: 'x' })).status === 403);
check('S7-3 customer cannot approve (403)', (await call('POST', `/work-orders/${woId}/approve`, cust)).status === 403);
check('S7-3 no token approve = 401', (await call('POST', `/work-orders/${woId}/approve`, null)).status === 401);
check('S7-3 unknown work order = 404', (await call('POST', '/work-orders/00000000-0000-4000-8000-000000000000/approve', sup.token)).status === 404);
check('S7-3 reject without reason = 400', (await call('POST', `/work-orders/${woId}/reject`, sup.token, {})).status === 400);
check('S7-3 reject blank reason = 400', (await call('POST', `/work-orders/${woId}/reject`, sup.token, { reason: '   ' })).status === 400);
check('S7-3 failed attempts left it Pending Review', (await call('GET', `/service-requests/${requestId}`, sup.token)).data.status === 'pending_review');

const detPending = await call('GET', `/work-orders/${woId}`, sup.token);
check('S7-5 pending-review details carry summary and no rejection', detPending.data?.summary === 'Pipe fixed, first attempt' && detPending.data?.lastRejection === null, JSON.stringify(detPending.data?.lastRejection));

const rej = await call('POST', `/work-orders/${woId}/reject`, sup.token, { reason: '  Photo of the new joint is missing  ' });
check('S7-3 reject = 200, back to In Progress', rej.status === 200 && rej.data?.serviceRequest?.status === 'in_progress', JSON.stringify(rej.body)?.slice(0, 300));
const detRej = await call('GET', `/work-orders/${woId}`, t1.token);
check('S7-3 technician sees the rejection reason and who', detRej.data?.lastRejection?.reason === 'Photo of the new joint is missing' && detRej.data?.lastRejection?.rejectedBy?.fullName === sup.name && !!detRej.data?.lastRejection?.rejectedAt, JSON.stringify(detRej.data?.lastRejection));
check('S7-3 summary is kept so the technician can edit it', detRej.data?.summary === 'Pipe fixed, first attempt');

// technician fixes the job: new photo, note, resubmit
const upFix = await upload(woId, t1.token, PNG, { category: 'after' });
check('S7-1 upload works again after a rejection', upFix.status === 201, JSON.stringify(upFix.body));
check('S6-3 note works again after a rejection', (await call('POST', `/work-orders/${woId}/logs`, t1.token, { note: 'Added the missing photo' })).status === 201);
const resub = await call('POST', `/work-orders/${woId}/submit-review`, t1.token, { summary: 'Pipe fixed, photos added' });
check('S6-4 resubmit = pending_review with the new summary', resub.status === 200 && resub.data?.serviceRequest?.status === 'pending_review' && resub.data?.workOrder?.summary === 'Pipe fixed, photos added');
check('S7-5 supervisor sees 4 photos before deciding', (await call('GET', `/work-orders/${woId}/attachments`, sup.token)).data?.length === 4);
check('S7-3 no stale rejection while pending review', (await call('GET', `/work-orders/${woId}`, sup.token)).data?.lastRejection === null);

const app = await call('POST', `/work-orders/${woId}/approve`, sup.token);
check('S7-3 approve = 200, request Completed', app.status === 200 && app.data?.serviceRequest?.status === 'completed', JSON.stringify(app.body)?.slice(0, 300));
check('S7-3 approve stamps completedAt and approvedBy', !!app.data?.workOrder?.completedAt && app.data?.workOrder?.approvedById === sup.id, JSON.stringify(app.data?.workOrder));
check('S7-3 approve twice = 400', (await call('POST', `/work-orders/${woId}/approve`, sup.token)).status === 400);
check('S7-3 reject after completion = 400', (await call('POST', `/work-orders/${woId}/reject`, sup.token, { reason: 'late' })).status === 400);
check('S7-1 upload after completion = 400', (await upload(woId, t1.token, PNG)).status === 400);
check('S7-2 photos stay viewable after completion', (await download(woId, att[0].id, sup.token)).status === 200);

const hist = await call('GET', `/service-requests/${requestId}/history`, sup.token);
const steps = [...hist.data].reverse().map((h) => `${h.oldStatus ?? '-'}>${h.newStatus}`);
check('MVP journey is fully recorded in the timeline', JSON.stringify(steps) === JSON.stringify(['->new', 'new>reviewed', 'reviewed>assigned', 'assigned>in_progress', 'in_progress>pending_review', 'pending_review>in_progress', 'in_progress>pending_review', 'pending_review>completed']), JSON.stringify(steps));
const rejectRow = hist.data.find((h) => h.oldStatus === 'pending_review' && h.newStatus === 'in_progress');
check('rejection reason + supervisor are in the history', rejectRow?.reason === 'Photo of the new joint is missing' && rejectRow?.changedBy?.fullName === sup.name, JSON.stringify(rejectRow));
const doneRow = hist.data[0];
check('approval is the last history row, by the supervisor', doneRow.newStatus === 'completed' && doneRow.changedBy?.fullName === sup.name);

// admin may approve too
const adminJob = await newJob('Admin approves', t2);
await call('PATCH', `/work-orders/${adminJob.woId}/start`, t2.token);
await call('POST', `/work-orders/${adminJob.woId}/submit-review`, t2.token, { summary: 'Done' });
const adminApprove = await call('POST', `/work-orders/${adminJob.woId}/approve`, admin);
check('S7-3 admin can approve', adminApprove.status === 200 && adminApprove.data?.workOrder?.approvedById !== null, JSON.stringify(adminApprove.body)?.slice(0, 200));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) console.log('FAILED:\n' + fails.join('\n'));
process.exit(failed ? 1 : 0);
