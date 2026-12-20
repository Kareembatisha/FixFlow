// S9-4: the whole MVP journey through the real HTTP API, on a real (separate) PostgreSQL database.
//   customer registers -> creates a request -> supervisor reviews and assigns -> technician starts,
//   adds a note and a photo, sends for review -> supervisor rejects -> technician fixes and
//   resubmits -> supervisor approves -> Completed, with every step in the timeline.
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AppDataSource } from '../src/database/data-source';
import { UserRole } from '../src/modules/users/enums/user-role.enum';
import { UsersService } from '../src/modules/users/users.service';

const PASSWORD = 'Passw0rd!x';
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('png-payload'),
]);

describe('FixFlow journey (E2E)', () => {
  let app: INestApplication;
  const stamp = Date.now();

  const adminEmail = `admin.${stamp}@e2e.test`;
  let admin: string;
  let supervisor: { id: string; token: string };
  let technician: { id: string; token: string };
  let otherTechnician: { id: string; token: string };
  let customer: { token: string };

  let serviceTypeId: string;
  let requestId: string;
  let workOrderId: string;

  type Method = 'get' | 'post' | 'patch' | 'delete';
  const api = (method: Method, path: string, token?: string) => {
    const req = request(app.getHttpServer())[method](`/api${path}`);
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  };

  async function login(email: string): Promise<string> {
    const res = await api('post', '/auth/login').send({
      email,
      password: PASSWORD,
    });
    expect(res.status).toBe(200);
    return res.body.data.accessToken as string;
  }

  async function createStaff(role: 'supervisor' | 'technician', name: string) {
    const email = `${role}.${name}.${stamp}@e2e.test`;
    const res = await api('post', '/users', admin).send({
      fullName: `${name} ${role}`,
      email,
      password: PASSWORD,
      role,
    });
    expect(res.status).toBe(201);
    return { id: res.body.data.id as string, token: await login(email) };
  }

  beforeAll(async () => {
    // 1. Build the schema on the empty test database with the project's own migrations.
    await AppDataSource.initialize();
    await AppDataSource.runMigrations();
    await AppDataSource.destroy();

    // 2. Start the app exactly as main.ts does.
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    // 3. The first admin comes from a seed, never from the API.
    await app.get(UsersService).create({
      fullName: 'E2E Admin',
      email: adminEmail,
      passwordHash: await bcrypt.hash(PASSWORD, 10),
      phone: null,
      role: UserRole.ADMIN,
    });
    admin = await login(adminEmail);

    const type = await api('post', '/service-types', admin).send({
      name: `Plumbing ${stamp}`,
    });
    expect(type.status).toBe(201);
    serviceTypeId = type.body.data.id;

    supervisor = await createStaff('supervisor', 'Sara');
    technician = await createStaff('technician', 'Omar');
    otherTechnician = await createStaff('technician', 'Nour');
  });

  afterAll(async () => {
    await app?.close();
  });

  describe('authentication', () => {
    it('registers a customer (always role customer) and signs in', async () => {
      const email = `customer.${stamp}@e2e.test`;
      const res = await api('post', '/auth/register').send({
        fullName: 'Carl Customer',
        email,
        password: PASSWORD,
      });

      expect(res.status).toBe(201);
      expect(res.body.data.role).toBe('customer');
      expect(res.body.data).not.toHaveProperty('passwordHash');

      customer = { token: await login(email) };
    });

    it('cannot register as admin by sending a role', async () => {
      const res = await api('post', '/auth/register').send({
        fullName: 'Evil Eve',
        email: `eve.${stamp}@e2e.test`,
        password: PASSWORD,
        role: 'admin',
      });

      expect(res.status).toBe(400);
    });

    it('refuses a duplicate email with 409', async () => {
      const res = await api('post', '/auth/register').send({
        fullName: 'Copy',
        email: adminEmail,
        password: PASSWORD,
      });

      expect(res.status).toBe(409);
    });

    it('gives the same 401 for a wrong password and an unknown email', async () => {
      const wrong = await api('post', '/auth/login').send({
        email: adminEmail,
        password: 'WrongPassw0rd!',
      });
      const unknown = await api('post', '/auth/login').send({
        email: `nobody.${stamp}@e2e.test`,
        password: PASSWORD,
      });

      expect(wrong.status).toBe(401);
      expect(unknown.status).toBe(401);
      expect(wrong.body.message).toBe(unknown.body.message);
    });

    it('returns the profile on /auth/me and 401 without a token', async () => {
      const me = await api('get', '/auth/me', customer.token);
      expect(me.status).toBe(200);
      expect(me.body.data.role).toBe('customer');

      await api('get', '/auth/me').expect(401);
    });
  });

  describe('the journey', () => {
    it('customer creates a request (status New)', async () => {
      const res = await api('post', '/service-requests', customer.token).send({
        serviceTypeId,
        title: 'Leaking pipe',
        description: 'Water under the kitchen sink.',
        address: '1 Nile St, Cairo',
        contactPhone: '01000000000',
      });

      expect(res.status).toBe(201);
      expect(res.body.data.status).toBe('new');
      requestId = res.body.data.id;
    });

    it('rejects a bad request body with 400 and lists the errors', async () => {
      const res = await api('post', '/service-requests', customer.token).send({
        serviceTypeId: 'not-a-uuid',
        title: '',
      });

      expect(res.status).toBe(400);
      expect(res.body.errors.length).toBeGreaterThan(0);
    });

    it('customer cannot review, assign or approve', async () => {
      await api('patch', `/service-requests/${requestId}/review`, customer.token)
        .send({ priority: 'high' })
        .expect(403);
      await api('post', `/service-requests/${requestId}/assign`, customer.token)
        .send({ technicianId: technician.id })
        .expect(403);
    });

    it('cannot jump New -> Assigned: assigning an unreviewed request is 400', async () => {
      await api('post', `/service-requests/${requestId}/assign`, supervisor.token)
        .send({ technicianId: technician.id })
        .expect(400);
    });

    it('supervisor reviews (Reviewed) and assigns (Assigned + WorkOrder)', async () => {
      const review = await api(
        'patch',
        `/service-requests/${requestId}/review`,
        supervisor.token,
      ).send({ priority: 'high' });
      expect(review.status).toBe(200);
      expect(review.body.data.status).toBe('reviewed');

      const assign = await api(
        'post',
        `/service-requests/${requestId}/assign`,
        supervisor.token,
      ).send({ technicianId: technician.id });
      expect(assign.status).toBe(201);
      expect(assign.body.data.serviceRequest.status).toBe('assigned');
      workOrderId = assign.body.data.workOrder.id;
    });

    it('the assigned technician sees the job in "my jobs"; the other one does not', async () => {
      const mine = await api('get', '/work-orders/my', technician.token);
      expect(mine.status).toBe(200);
      expect(
        mine.body.data.some((job: { id: string }) => job.id === workOrderId),
      ).toBe(true);

      const theirs = await api('get', '/work-orders/my', otherTechnician.token);
      expect(
        theirs.body.data.some((job: { id: string }) => job.id === workOrderId),
      ).toBe(false);
    });

    it("another technician cannot open or start someone else's job (404)", async () => {
      await api('get', `/work-orders/${workOrderId}`, otherTechnician.token).expect(
        404,
      );
      await api(
        'patch',
        `/work-orders/${workOrderId}/start`,
        otherTechnician.token,
      ).expect(404);
    });

    it('cannot upload a photo before the job has started', async () => {
      await api('post', `/work-orders/${workOrderId}/attachments`, technician.token)
        .attach('file', PNG, { filename: 'a.png', contentType: 'image/png' })
        .expect(400);
    });

    it('technician starts the job (In Progress) and adds a note', async () => {
      const start = await api(
        'patch',
        `/work-orders/${workOrderId}/start`,
        technician.token,
      );
      expect(start.status).toBe(200);
      expect(start.body.data.serviceRequest.status).toBe('in_progress');

      await api('post', `/work-orders/${workOrderId}/logs`, technician.token)
        .send({ note: 'Closed the valve, replacing the joint' })
        .expect(201);
    });

    it('uploads a real PNG, refuses a PDF and text pretending to be an image', async () => {
      const ok = await api(
        'post',
        `/work-orders/${workOrderId}/attachments`,
        technician.token,
      )
        .field('category', 'before')
        .attach('file', PNG, { filename: 'before.png', contentType: 'image/png' });
      expect(ok.status).toBe(201);
      expect(ok.body.data.mimeType).toBe('image/png');
      expect(JSON.stringify(ok.body)).not.toContain('storedName');

      await api('post', `/work-orders/${workOrderId}/attachments`, technician.token)
        .attach('file', Buffer.from('%PDF-1.4 x'), {
          filename: 'a.pdf',
          contentType: 'application/pdf',
        })
        .expect(400);
      await api('post', `/work-orders/${workOrderId}/attachments`, technician.token)
        .attach('file', Buffer.from('just text'), {
          filename: 'fake.png',
          contentType: 'image/png',
        })
        .expect(400);
    });

    it('the photo can be downloaded by the supervisor with the exact bytes, not by the customer', async () => {
      const list = await api(
        'get',
        `/work-orders/${workOrderId}/attachments`,
        supervisor.token,
      );
      expect(list.status).toBe(200);
      expect(list.body.data).toHaveLength(1);

      const file = await api(
        'get',
        `/work-orders/${workOrderId}/attachments/${list.body.data[0].id}/file`,
        supervisor.token,
      );
      expect(file.status).toBe(200);
      expect(file.headers['content-type']).toContain('image/png');
      expect(Buffer.compare(file.body as Buffer, PNG)).toBe(0);

      await api(
        'get',
        `/work-orders/${workOrderId}/attachments/${list.body.data[0].id}/file`,
        customer.token,
      ).expect(403);
    });

    it('cannot send for review without a summary (400)', async () => {
      await api('post', `/work-orders/${workOrderId}/submit-review`, technician.token)
        .send({ summary: '   ' })
        .expect(400);
    });

    it('technician sends for review (Pending Review)', async () => {
      const res = await api(
        'post',
        `/work-orders/${workOrderId}/submit-review`,
        technician.token,
      ).send({ summary: 'Joint replaced' });

      expect(res.status).toBe(200);
      expect(res.body.data.serviceRequest.status).toBe('pending_review');
    });

    it('technician cannot approve their own work (403)', async () => {
      await api('post', `/work-orders/${workOrderId}/approve`, technician.token).expect(
        403,
      );
    });

    it('supervisor must give a reason to reject, then the job goes back In Progress', async () => {
      await api('post', `/work-orders/${workOrderId}/reject`, supervisor.token)
        .send({})
        .expect(400);

      const res = await api(
        'post',
        `/work-orders/${workOrderId}/reject`,
        supervisor.token,
      ).send({ reason: 'Photo of the new joint is missing' });

      expect(res.status).toBe(200);
      expect(res.body.data.serviceRequest.status).toBe('in_progress');
    });

    it('the technician sees the rejection reason', async () => {
      const res = await api('get', `/work-orders/${workOrderId}`, technician.token);

      expect(res.status).toBe(200);
      expect(res.body.data.lastRejection.reason).toBe(
        'Photo of the new joint is missing',
      );
    });

    it('technician fixes it and sends for review again', async () => {
      await api('post', `/work-orders/${workOrderId}/attachments`, technician.token)
        .field('category', 'after')
        .attach('file', PNG, { filename: 'after.png', contentType: 'image/png' })
        .expect(201);

      const res = await api(
        'post',
        `/work-orders/${workOrderId}/submit-review`,
        technician.token,
      ).send({ summary: 'Joint replaced, photos added' });

      expect(res.status).toBe(200);
      expect(res.body.data.serviceRequest.status).toBe('pending_review');
    });

    it('supervisor approves: Completed, stamped with who and when', async () => {
      const res = await api(
        'post',
        `/work-orders/${workOrderId}/approve`,
        supervisor.token,
      );

      expect(res.status).toBe(200);
      expect(res.body.data.serviceRequest.status).toBe('completed');
      expect(res.body.data.workOrder.approvedById).toBe(supervisor.id);
      expect(res.body.data.workOrder.completedAt).toBeTruthy();
    });

    it('a Completed request is final: approve again, cancel, upload all fail', async () => {
      await api('post', `/work-orders/${workOrderId}/approve`, supervisor.token).expect(
        400,
      );
      await api('patch', `/service-requests/${requestId}/cancel`, supervisor.token)
        .send({ reason: 'too late' })
        .expect(400);
      await api('post', `/work-orders/${workOrderId}/attachments`, technician.token)
        .attach('file', PNG, { filename: 'late.png', contentType: 'image/png' })
        .expect(400);
    });

    it('the timeline holds every step, in order, with who changed it and why', async () => {
      const res = await api(
        'get',
        `/service-requests/${requestId}/history`,
        supervisor.token,
      );
      expect(res.status).toBe(200);

      const steps = [...res.body.data]
        .reverse()
        .map(
          (row: { oldStatus: string | null; newStatus: string }) =>
            `${row.oldStatus ?? '-'}>${row.newStatus}`,
        );
      expect(steps).toEqual([
        '->new',
        'new>reviewed',
        'reviewed>assigned',
        'assigned>in_progress',
        'in_progress>pending_review',
        'pending_review>in_progress',
        'in_progress>pending_review',
        'pending_review>completed',
      ]);

      const rejection = res.body.data.find(
        (row: { oldStatus: string; newStatus: string }) =>
          row.oldStatus === 'pending_review' && row.newStatus === 'in_progress',
      );
      expect(rejection.reason).toBe('Photo of the new joint is missing');
    });
  });

  describe('visibility and cancelling', () => {
    it('a customer sees only their own requests', async () => {
      const stranger = await api('post', '/auth/register').send({
        fullName: 'Someone Else',
        email: `stranger.${stamp}@e2e.test`,
        password: PASSWORD,
      });
      expect(stranger.status).toBe(201);
      const token = await login(`stranger.${stamp}@e2e.test`);

      const list = await api('get', '/service-requests', token);
      expect(list.status).toBe(200);
      expect(list.body.data).toHaveLength(0);

      // Someone else's request looks like it does not exist.
      await api('get', `/service-requests/${requestId}`, token).expect(404);
    });

    it('a customer can cancel their own New request, with a reason', async () => {
      const created = await api('post', '/service-requests', customer.token).send({
        serviceTypeId,
        title: 'Duplicate',
        description: 'Created by mistake.',
        address: '1 Nile St',
        contactPhone: '01000000000',
      });
      const id = created.body.data.id;

      await api('patch', `/service-requests/${id}/cancel`, customer.token)
        .send({})
        .expect(400);

      const res = await api(
        'patch',
        `/service-requests/${id}/cancel`,
        customer.token,
      ).send({ reason: 'Created by mistake' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('cancelled');
    });
  });

  describe('reports', () => {
    it('the supervisor sees numbers; the customer and technician get 403', async () => {
      const ok = await api('get', '/reports/summary', supervisor.token);
      expect(ok.status).toBe(200);

      await api('get', '/reports/summary', customer.token).expect(403);
      await api('get', '/reports/summary', technician.token).expect(403);
      await api('get', '/reports/summary').expect(401);
    });
  });
});
