/* eslint-disable @typescript-eslint/unbound-method, @typescript-eslint/no-unsafe-return */
// @nestjs/typeorm ships as ESM-only, which this project's Jest setup (ts-jest, CommonJS)
// cannot load. The services under test only need its decorators, so stub them out.
jest.mock('@nestjs/typeorm', () => ({
  InjectRepository: () => () => undefined,
  InjectDataSource: () => () => undefined,
  getRepositoryToken: (entity: unknown) => entity,
}));

import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

import { ServiceRequest } from '../service-requests/entities/service-request.entity';
import { RequestStatus } from '../service-requests/enums/request-status.enum';
import { User } from '../users/entities/user.entity';
import { UserRole } from '../users/enums/user-role.enum';
import { WorkOrder } from '../workflow/entities/work-order.entity';
import { WorkflowService } from '../workflow/workflow.service';
import { WorkLog } from './entities/work-log.entity';
import { WorkOrdersService } from './work-orders.service';

const technician = {
  id: 't-1',
  fullName: 'Omar',
  role: UserRole.TECHNICIAN,
} as User;
const otherTechnician = {
  id: 't-2',
  fullName: 'Nour',
  role: UserRole.TECHNICIAN,
} as User;

function setup(status: RequestStatus, technicianId = 't-1') {
  const workOrder = {
    id: 'w-1',
    serviceRequestId: 'r-1',
    technicianId,
  } as WorkOrder;
  const request = { id: 'r-1', status } as ServiceRequest;

  const manager = {
    findOne: jest
      .fn()
      .mockImplementation((entity: unknown) =>
        Promise.resolve(
          entity === WorkOrder
            ? { ...workOrder }
            : entity === ServiceRequest
              ? { ...request }
              : null,
        ),
      ),
    create: jest.fn().mockImplementation((_entity, value) => value),
    save: jest.fn().mockImplementation((_entity, value) =>
      Promise.resolve({
        id: 'saved-1',
        createdAt: new Date('2026-11-29T10:00:00Z'),
        ...value,
      }),
    ),
  } as unknown as EntityManager;

  const dataSource = {
    transaction: jest
      .fn()
      .mockImplementation((work: (m: EntityManager) => unknown) =>
        work(manager),
      ),
  } as unknown as DataSource;

  const workflow = {
    changeStatus: jest
      .fn()
      .mockImplementation((_m, req: ServiceRequest, to: RequestStatus) =>
        Promise.resolve({ ...req, status: to }),
      ),
  };

  const service = new WorkOrdersService(
    {} as never,
    {} as never,
    dataSource,
    workflow as unknown as WorkflowService,
  );

  return { service, manager, dataSource, workflow };
}

describe('WorkOrdersService', () => {
  describe('ownership (S6-2)', () => {
    it.each([
      ['start', (s: WorkOrdersService) => s.start('w-1', otherTechnician)],
      [
        'addLog',
        (s: WorkOrdersService) =>
          s.addLog('w-1', { note: 'x' }, otherTechnician),
      ],
      [
        'submitReview',
        (s: WorkOrdersService) =>
          s.submitReview('w-1', { summary: 'x' }, otherTechnician),
      ],
    ])(
      '%s by another technician is a 404 and changes nothing',
      async (_name, run) => {
        const { service, workflow, manager } = setup(RequestStatus.IN_PROGRESS);

        await expect(run(service)).rejects.toBeInstanceOf(NotFoundException);
        expect(workflow.changeStatus).not.toHaveBeenCalled();
        expect(manager.save).not.toHaveBeenCalled();
      },
    );

    it('a missing work order is a 404', async () => {
      const { service, manager } = setup(RequestStatus.ASSIGNED);
      (manager.findOne as jest.Mock).mockResolvedValue(null);

      await expect(service.start('missing', technician)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('start', () => {
    it('moves the request to In Progress and stamps startedAt', async () => {
      const { service, workflow } = setup(RequestStatus.ASSIGNED);

      const result = await service.start('w-1', technician);

      expect(workflow.changeStatus).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ id: 'r-1' }),
        RequestStatus.IN_PROGRESS,
        technician,
      );
      expect(result.serviceRequest.status).toBe(RequestStatus.IN_PROGRESS);
      expect(result.workOrder.startedAt).toBeInstanceOf(Date);
    });
  });

  describe('addLog (S6-3)', () => {
    it.each([
      RequestStatus.ASSIGNED,
      RequestStatus.PENDING_REVIEW,
      RequestStatus.COMPLETED,
      RequestStatus.CANCELLED,
    ])('is refused while the request is %s', async (status) => {
      const { service, manager } = setup(status);

      await expect(
        service.addLog('w-1', { note: 'x' }, technician),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('saves the note for the signed-in author while In Progress', async () => {
      const { service, manager } = setup(RequestStatus.IN_PROGRESS);

      const log = await service.addLog(
        'w-1',
        { note: 'Replaced the joint' },
        technician,
      );

      expect(manager.save).toHaveBeenCalledWith(
        WorkLog,
        expect.objectContaining({
          workOrderId: 'w-1',
          authorId: 't-1',
          note: 'Replaced the joint',
        }),
      );
      expect(log).toMatchObject({
        note: 'Replaced the joint',
        author: { id: 't-1', fullName: 'Omar', role: UserRole.TECHNICIAN },
      });
      expect(log.author).not.toHaveProperty('passwordHash');
    });
  });

  describe('submitReview (S6-4)', () => {
    it.each(['', '   '])(
      'refuses a blank summary (%j) before touching the database',
      async (summary) => {
        const { service, dataSource } = setup(RequestStatus.IN_PROGRESS);

        await expect(
          service.submitReview('w-1', { summary }, technician),
        ).rejects.toBeInstanceOf(BadRequestException);
        expect(dataSource.transaction).not.toHaveBeenCalled();
      },
    );

    it('moves to Pending Review and stores the trimmed summary and submittedAt', async () => {
      const { service, workflow } = setup(RequestStatus.IN_PROGRESS);

      const result = await service.submitReview(
        'w-1',
        { summary: '  Pipe fixed  ' },
        technician,
      );

      expect(workflow.changeStatus).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        RequestStatus.PENDING_REVIEW,
        technician,
      );
      expect(result.serviceRequest.status).toBe(RequestStatus.PENDING_REVIEW);
      expect(result.workOrder.summary).toBe('Pipe fixed');
      expect(result.workOrder.submittedAt).toBeInstanceOf(Date);
    });

    it('does not store anything when the workflow rejects the transition', async () => {
      const { service, workflow, manager } = setup(RequestStatus.ASSIGNED);
      workflow.changeStatus.mockRejectedValue(
        new BadRequestException('Cannot change request status'),
      );

      await expect(
        service.submitReview('w-1', { summary: 'x' }, technician),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(manager.save).not.toHaveBeenCalled();
    });
  });
});
