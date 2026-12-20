/* eslint-disable @typescript-eslint/unbound-method */
// @nestjs/typeorm ships as ESM-only; the workflow service only needs its decorators.
jest.mock('@nestjs/typeorm', () => ({
  InjectRepository: () => () => undefined,
  InjectDataSource: () => () => undefined,
  getRepositoryToken: (entity: unknown) => entity,
}));

import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { ServiceRequest } from '../service-requests/entities/service-request.entity';
import { RequestStatus } from '../service-requests/enums/request-status.enum';
import { User } from '../users/entities/user.entity';
import { UserRole } from '../users/enums/user-role.enum';
import { StatusHistoryService } from './status-history.service';
import { TRANSITIONS } from './transitions';
import { WorkflowService } from './workflow.service';

// S9-1: every (from, to) pair, so a changed rule in TRANSITIONS makes a test fail.

const ALL = Object.values(RequestStatus);
const PAIRS = ALL.flatMap((from) => ALL.map((to) => [from, to] as const));
const ALLOWED = PAIRS.filter(([from, to]) => TRANSITIONS[from].includes(to));
const FORBIDDEN = PAIRS.filter(([from, to]) => !TRANSITIONS[from].includes(to));

const user = (role: UserRole, id = 'u-1') => ({ id, role }) as User;

function setup(status: RequestStatus, customerId = 'c-1') {
  const request = { id: 'r-1', status, customerId } as ServiceRequest;
  const manager = {
    findOne: jest.fn().mockResolvedValue({ ...request }),
    count: jest.fn().mockResolvedValue(1),
    save: jest
      .fn()
      .mockImplementation((_entity, value) => Promise.resolve(value)),
  } as unknown as EntityManager;
  const history = { record: jest.fn().mockResolvedValue({}) };
  const service = new WorkflowService(
    history as unknown as StatusHistoryService,
  );
  return { service, manager, request, history };
}

describe('TRANSITIONS map', () => {
  it('has the 10 allowed moves of the workflow, no more', () => {
    expect(ALLOWED).toHaveLength(10);
  });

  it.each([RequestStatus.COMPLETED, RequestStatus.CANCELLED])(
    '%s is a final state with no way out',
    (status) => {
      expect(TRANSITIONS[status]).toEqual([]);
    },
  );
});

describe('WorkflowService.changeStatus - admin, every pair', () => {
  it.each(ALLOWED)(
    'allows %s -> %s and writes one history row',
    async (from, to) => {
      const { service, manager, request, history } = setup(from);

      const saved = await service.changeStatus(
        manager,
        request,
        to,
        user(UserRole.ADMIN),
        'because',
      );

      expect(saved.status).toBe(to);
      expect(history.record).toHaveBeenCalledTimes(1);
      expect(history.record).toHaveBeenCalledWith(
        manager,
        expect.objectContaining({
          oldStatus: from,
          newStatus: to,
          changedById: 'u-1',
        }),
      );
    },
  );

  it.each(FORBIDDEN)(
    'refuses %s -> %s with 400 and stores nothing',
    async (from, to) => {
      const { service, manager, request, history } = setup(from);

      await expect(
        service.changeStatus(
          manager,
          request,
          to,
          user(UserRole.ADMIN),
          'because',
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(manager.save).not.toHaveBeenCalled();
      expect(history.record).not.toHaveBeenCalled();
    },
  );
});

describe('WorkflowService.changeStatus - reasons', () => {
  it.each([
    [RequestStatus.NEW, RequestStatus.CANCELLED],
    [RequestStatus.REVIEWED, RequestStatus.CANCELLED],
    [RequestStatus.ASSIGNED, RequestStatus.CANCELLED],
    [RequestStatus.IN_PROGRESS, RequestStatus.CANCELLED],
    [RequestStatus.PENDING_REVIEW, RequestStatus.IN_PROGRESS],
  ])('%s -> %s needs a reason (blank is refused)', async (from, to) => {
    const { service, manager, request } = setup(from);

    await expect(
      service.changeStatus(manager, request, to, user(UserRole.ADMIN), '   '),
    ).rejects.toThrow('A reason is required');
    await expect(
      service.changeStatus(manager, request, to, user(UserRole.ADMIN)),
    ).rejects.toThrow('A reason is required');
  });

  it('does not ask for a reason on a normal forward move', async () => {
    const { service, manager, request } = setup(RequestStatus.NEW);

    await expect(
      service.changeStatus(
        manager,
        request,
        RequestStatus.REVIEWED,
        user(UserRole.ADMIN),
      ),
    ).resolves.toMatchObject({ status: RequestStatus.REVIEWED });
  });

  it('stores the cancel reason, trimmed', async () => {
    const { service, manager, request } = setup(RequestStatus.NEW);

    const saved = await service.changeStatus(
      manager,
      request,
      RequestStatus.CANCELLED,
      user(UserRole.ADMIN),
      '  customer called  ',
    );

    expect(saved.cancelReason).toBe('customer called');
  });
});

describe('WorkflowService.changeStatus - supervisor', () => {
  it.each([
    [RequestStatus.NEW, RequestStatus.REVIEWED],
    [RequestStatus.REVIEWED, RequestStatus.ASSIGNED],
    [RequestStatus.PENDING_REVIEW, RequestStatus.COMPLETED],
    [RequestStatus.PENDING_REVIEW, RequestStatus.IN_PROGRESS],
    [RequestStatus.NEW, RequestStatus.CANCELLED],
    [RequestStatus.IN_PROGRESS, RequestStatus.CANCELLED],
  ])('may do %s -> %s', async (from, to) => {
    const { service, manager, request } = setup(from);

    await expect(
      service.changeStatus(
        manager,
        request,
        to,
        user(UserRole.SUPERVISOR),
        'reason',
      ),
    ).resolves.toMatchObject({ status: to });
  });

  it.each([
    [RequestStatus.ASSIGNED, RequestStatus.IN_PROGRESS],
    [RequestStatus.IN_PROGRESS, RequestStatus.PENDING_REVIEW],
  ])(
    'may NOT do the technician move %s -> %s (403)',
    async (from, to) => {
      const { service, manager, request } = setup(from);

      await expect(
        service.changeStatus(
          manager,
          request,
          to,
          user(UserRole.SUPERVISOR),
          'reason',
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    },
  );
});

describe('WorkflowService.changeStatus - customer', () => {
  it('may cancel their own New request', async () => {
    const { service, manager, request } = setup(RequestStatus.NEW, 'c-1');

    await expect(
      service.changeStatus(
        manager,
        request,
        RequestStatus.CANCELLED,
        user(UserRole.CUSTOMER, 'c-1'),
        'changed my mind',
      ),
    ).resolves.toMatchObject({ status: RequestStatus.CANCELLED });
  });

  it("may NOT cancel someone else's request", async () => {
    const { service, manager, request } = setup(RequestStatus.NEW, 'c-1');

    await expect(
      service.changeStatus(
        manager,
        request,
        RequestStatus.CANCELLED,
        user(UserRole.CUSTOMER, 'c-2'),
        'reason',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it.each([
    RequestStatus.REVIEWED,
    RequestStatus.ASSIGNED,
    RequestStatus.IN_PROGRESS,
  ])('may NOT cancel their own request once it is %s', async (status) => {
    const { service, manager, request } = setup(status, 'c-1');

    await expect(
      service.changeStatus(
        manager,
        request,
        RequestStatus.CANCELLED,
        user(UserRole.CUSTOMER, 'c-1'),
        'reason',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it.each(ALLOWED.filter(([, to]) => to !== RequestStatus.CANCELLED))(
    'may NOT do %s -> %s',
    async (from, to) => {
      const { service, manager, request } = setup(from, 'c-1');

      await expect(
        service.changeStatus(
          manager,
          request,
          to,
          user(UserRole.CUSTOMER, 'c-1'),
          'reason',
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    },
  );
});
