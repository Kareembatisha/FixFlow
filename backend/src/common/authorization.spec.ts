/* eslint-disable @typescript-eslint/no-unsafe-return */
// @nestjs/typeorm ships as ESM-only; controllers only reach it through the services we mock.
jest.mock('@nestjs/typeorm', () => ({
  InjectRepository: () => () => undefined,
  InjectDataSource: () => () => undefined,
  getRepositoryToken: (entity: unknown) => entity,
}));

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AttachmentsController } from '../modules/attachments/attachments.controller';
import { AttachmentsService } from '../modules/attachments/attachments.service';
import { JwtStrategy } from '../modules/auth/strategies/jwt.strategy';
import { ReportsController } from '../modules/reports/reports.controller';
import { ReportsService } from '../modules/reports/reports.service';
import { ServiceRequestsController } from '../modules/service-requests/service-requests.controller';
import { ServiceRequestsService } from '../modules/service-requests/service-requests.service';
import { ServiceTypesController } from '../modules/service-types/service-types.controller';
import { ServiceTypesService } from '../modules/service-types/service-types.service';
import { User } from '../modules/users/entities/user.entity';
import { UserRole } from '../modules/users/enums/user-role.enum';
import { UsersController } from '../modules/users/users.controller';
import { UsersService } from '../modules/users/users.service';
import { WorkOrdersController } from '../modules/work-orders/work-orders.controller';
import { WorkOrdersService } from '../modules/work-orders/work-orders.service';

// S9-2: who may call what. The real JwtStrategy + JwtAuthGuard + RolesGuard run; only the
// services behind the controllers are mocked, so this proves the guards, not the business logic.

const SECRET = 'test-secret-test-secret-test-secret-123';
const ID = '3f2b8c1e-5d4a-4e6b-9a7c-1d2e3f4a5b6c';

const ROLES = [
  UserRole.CUSTOMER,
  UserRole.TECHNICIAN,
  UserRole.SUPERVISOR,
  UserRole.ADMIN,
] as const;

const { CUSTOMER: C, TECHNICIAN: T, SUPERVISOR: S, ADMIN: A } = UserRole;

// [method, path, roles that may call it]
type Route = ['get' | 'post' | 'patch' | 'delete', string, readonly UserRole[]];
const ROUTES: Route[] = [
  // service requests
  ['post', '/service-requests', [C]],
  ['get', '/service-requests', [C, T, S, A]],
  ['get', `/service-requests/${ID}`, [C, T, S, A]],
  ['get', `/service-requests/${ID}/history`, [C, T, S, A]],
  ['patch', `/service-requests/${ID}/review`, [S, A]],
  ['post', `/service-requests/${ID}/assign`, [S, A]],
  ['patch', `/service-requests/${ID}/cancel`, [C, S, A]],
  ['patch', `/service-requests/${ID}/reassign`, [S, A]],
  // work orders
  ['get', '/work-orders/my', [T]],
  ['get', `/work-orders/${ID}`, [T, S, A]],
  ['patch', `/work-orders/${ID}/start`, [T]],
  ['post', `/work-orders/${ID}/logs`, [T]],
  ['get', `/work-orders/${ID}/logs`, [T, S, A]],
  ['post', `/work-orders/${ID}/submit-review`, [T]],
  ['post', `/work-orders/${ID}/approve`, [S, A]],
  ['post', `/work-orders/${ID}/reject`, [S, A]],
  // attachments
  ['post', `/work-orders/${ID}/attachments`, [T]],
  ['get', `/work-orders/${ID}/attachments`, [T, S, A]],
  // users
  ['get', '/users', [A]],
  ['post', '/users', [A]],
  ['get', '/users/technicians', [S, A]],
  // service types (writes are admin only)
  ['post', '/service-types', [A]],
  ['patch', `/service-types/${ID}`, [A]],
  ['delete', `/service-types/${ID}`, [A]],
  // reports
  ['get', '/reports/summary', [S, A]],
];

/** A service whose every method resolves to an empty object. */
const fakeService = () =>
  new Proxy(
    {},
    {
      get: (target: Record<string, unknown>, key: string) => {
        if (key === 'then') return undefined;
        target[key] ??= jest.fn().mockResolvedValue({});
        return target[key];
      },
    },
  );

function makeUser(role: UserRole, isActive = true, id = `${role}-id`): User {
  return { id, role, isActive, fullName: role } as User;
}

describe('Authorization (guards on every protected route)', () => {
  let app: INestApplication;
  let jwt: JwtService;
  const users = new Map<string, User>();

  const tokenFor = (user: User) =>
    jwt.sign({ sub: user.id, email: `${user.id}@x.com`, role: user.role });

  beforeAll(async () => {
    for (const role of ROLES) users.set(`${role}-id`, makeUser(role));
    users.set('inactive-id', makeUser(UserRole.ADMIN, false, 'inactive-id'));

    const moduleRef = await Test.createTestingModule({
      imports: [
        PassportModule.register({ defaultStrategy: 'jwt' }),
        JwtModule.register({ secret: SECRET, signOptions: { expiresIn: '1h' } }),
      ],
      controllers: [
        ServiceRequestsController,
        WorkOrdersController,
        AttachmentsController,
        UsersController,
        ServiceTypesController,
        ReportsController,
      ],
      providers: [
        JwtStrategy,
        { provide: ConfigService, useValue: { getOrThrow: () => SECRET } },
        {
          provide: UsersService,
          useValue: Object.assign(fakeService(), {
            findById: (id: string) => Promise.resolve(users.get(id) ?? null),
          }),
        },
        { provide: ServiceRequestsService, useValue: fakeService() },
        { provide: WorkOrdersService, useValue: fakeService() },
        { provide: AttachmentsService, useValue: fakeService() },
        { provide: ServiceTypesService, useValue: fakeService() },
        { provide: ReportsService, useValue: fakeService() },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    jwt = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    await app.close();
  });

  const call = (method: Route[0], path: string, token?: string) => {
    const req = request(app.getHttpServer())[method](path);
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  };

  describe('401 - not signed in', () => {
    it.each(ROUTES)('%s %s without a token', async (method, path) => {
      await call(method, path).expect(401);
    });

    it('rejects a garbage token', async () => {
      await call('get', '/reports/summary', 'not.a.jwt').expect(401);
    });

    it('rejects a token signed with another secret', async () => {
      const forged = new JwtService({ secret: 'another-secret-another-secret-123' }).sign({
        sub: 'admin-id',
        role: 'admin',
      });
      await call('get', '/reports/summary', forged).expect(401);
    });

    it('rejects an expired token', async () => {
      const expired = jwt.sign({ sub: 'admin-id', role: 'admin' }, { expiresIn: -10 });
      await call('get', '/reports/summary', expired).expect(401);
    });

    it('rejects a valid token of a deactivated account', async () => {
      const token = tokenFor(users.get('inactive-id')!);
      await call('get', '/reports/summary', token).expect(401);
    });

    it('rejects a token of a user that no longer exists', async () => {
      const token = jwt.sign({ sub: 'deleted-id', role: 'admin' });
      await call('get', '/reports/summary', token).expect(401);
    });
  });

  describe('403 - signed in with the wrong role', () => {
    const denied = ROUTES.flatMap(([method, path, allowed]) =>
      ROLES.filter((role) => !allowed.includes(role)).map(
        (role) => [role, method, path] as const,
      ),
    );

    it.each(denied)('%s cannot %s %s', async (role, method, path) => {
      const token = tokenFor(users.get(`${role}-id`)!);
      await call(method, path, token).expect(403);
    });
  });

  describe('allowed roles get past the guards', () => {
    const allowed = ROUTES.flatMap(([method, path, roles]) =>
      roles.map((role) => [role, method, path] as const),
    );

    it.each(allowed)('%s can reach %s %s', async (role, method, path) => {
      const token = tokenFor(users.get(`${role}-id`)!);
      const res = await call(method, path, token);

      // The guards let it in. The body may still be invalid (400) - that is the pipes' job.
      expect([401, 403]).not.toContain(res.status);
    });
  });

  describe('the token role is not trusted', () => {
    it('uses the role stored in the database, not the one inside the token', async () => {
      // A customer token that CLAIMS to be admin must still be a customer.
      const token = jwt.sign({ sub: 'customer-id', role: 'admin' });
      await call('get', '/reports/summary', token).expect(403);
    });
  });
});
