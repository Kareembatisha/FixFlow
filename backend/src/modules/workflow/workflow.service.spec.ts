/* eslint-disable @typescript-eslint/unbound-method */
// @nestjs/typeorm ships as ESM-only, which this project's Jest setup (ts-jest, CommonJS)
// cannot load. The services under test only need its decorators, so stub them out.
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
import { WorkflowService } from './workflow.service';

const user = (role: UserRole, id = 'u-1') => ({ id, role }) as User;

function setup(status: RequestStatus, assignedCount = 1) {
  const request = { id: 'r-1', status, customerId: 'c-1' } as ServiceRequest;
  const manager = {
    findOne: jest.fn().mockResolvedValue({ ...request }),
    count: jest.fn().mockResolvedValue(assignedCount),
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

describe('WorkflowService - technician rules', () => {
  it('lets the assigned technician start a job (Assigned -> In Progress)', async () => {
    const { service, manager, request, history } = setup(
      RequestStatus.ASSIGNED,
      1,
    );

    const saved = await service.changeStatus(
      manager,
      request,
      RequestStatus.IN_PROGRESS,
      user(UserRole.TECHNICIAN),
    );

    expect(saved.status).toBe(RequestStatus.IN_PROGRESS);
    expect(manager.count).toHaveBeenCalledTimes(1);
    expect(history.record).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({
        oldStatus: RequestStatus.ASSIGNED,
        newStatus: RequestStatus.IN_PROGRESS,
        changedById: 'u-1',
      }),
    );
  });

  it('lets the assigned technician send a job for review (In Progress -> Pending Review)', async () => {
    const { service, manager, request } = setup(RequestStatus.IN_PROGRESS, 1);

    const saved = await service.changeStatus(
      manager,
      request,
      RequestStatus.PENDING_REVIEW,
      user(UserRole.TECHNICIAN),
    );

    expect(saved.status).toBe(RequestStatus.PENDING_REVIEW);
  });

  it('refuses a technician who is not assigned to the request', async () => {
    const { service, manager, request, history } = setup(
      RequestStatus.ASSIGNED,
      0,
    );

    await expect(
      service.changeStatus(
        manager,
        request,
        RequestStatus.IN_PROGRESS,
        user(UserRole.TECHNICIAN),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(manager.save).not.toHaveBeenCalled();
    expect(history.record).not.toHaveBeenCalled();
  });

  it.each([
    [RequestStatus.NEW, RequestStatus.REVIEWED],
    [RequestStatus.REVIEWED, RequestStatus.ASSIGNED],
    [RequestStatus.ASSIGNED, RequestStatus.CANCELLED],
    [RequestStatus.IN_PROGRESS, RequestStatus.CANCELLED],
    [RequestStatus.PENDING_REVIEW, RequestStatus.COMPLETED],
  ])('a technician can never do %s -> %s', async (from, to) => {
    const { service, manager, request } = setup(from, 1);

    await expect(
      service.changeStatus(
        manager,
        request,
        to,
        user(UserRole.TECHNICIAN),
        'reason',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('still rejects an impossible jump with a 400, even for the assigned technician', async () => {
    const { service, manager, request } = setup(RequestStatus.ASSIGNED, 1);

    await expect(
      service.changeStatus(
        manager,
        request,
        RequestStatus.PENDING_REVIEW,
        user(UserRole.TECHNICIAN),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('does not change what customers and supervisors may do', async () => {
    const supervisor = setup(RequestStatus.NEW);
    await expect(
      supervisor.service.changeStatus(
        supervisor.manager,
        supervisor.request,
        RequestStatus.REVIEWED,
        user(UserRole.SUPERVISOR),
      ),
    ).resolves.toMatchObject({ status: RequestStatus.REVIEWED });

    const customer = setup(RequestStatus.ASSIGNED);
    await expect(
      customer.service.changeStatus(
        customer.manager,
        customer.request,
        RequestStatus.IN_PROGRESS,
        user(UserRole.CUSTOMER),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
