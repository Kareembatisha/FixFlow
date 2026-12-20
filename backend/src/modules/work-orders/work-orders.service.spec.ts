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
const supervisor = {
  id: 's-1',
  fullName: 'Sara',
  role: UserRole.SUPERVISOR,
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

  const statusHistory = { findByEntity: jest.fn().mockResolvedValue([]) };

  const service = new WorkOrdersService(
    {} as never,
    {} as never,
    dataSource,
    workflow as unknown as WorkflowService,
    statusHistory as never,
  );

  return { service, manager, dataSource, workflow, statusHistory };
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

  describe('approve (S7-3)', () => {
    it('moves the request to Completed and stamps completedAt and approvedById', async () => {
      const { service, workflow } = setup(RequestStatus.PENDING_REVIEW);

      const result = await service.approve('w-1', supervisor);

      expect(workflow.changeStatus).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ id: 'r-1' }),
        RequestStatus.COMPLETED,
        supervisor,
      );
      expect(result.serviceRequest.status).toBe(RequestStatus.COMPLETED);
      expect(result.workOrder.completedAt).toBeInstanceOf(Date);
      expect(result.workOrder.approvedById).toBe('s-1');
    });

    it('stores nothing when the workflow refuses the transition', async () => {
      const { service, workflow, manager } = setup(RequestStatus.IN_PROGRESS);
      workflow.changeStatus.mockRejectedValue(
        new BadRequestException('Cannot change request status'),
      );

      await expect(service.approve('w-1', supervisor)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('a missing work order is a 404', async () => {
      const { service, manager } = setup(RequestStatus.PENDING_REVIEW);
      (manager.findOne as jest.Mock).mockResolvedValue(null);

      await expect(
        service.approve('missing', supervisor),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('reject (S7-3)', () => {
    it('sends the job back to In Progress with the supervisor reason', async () => {
      const { service, workflow } = setup(RequestStatus.PENDING_REVIEW);

      const result = await service.reject(
        'w-1',
        { reason: 'Photo missing' },
        supervisor,
      );

      expect(workflow.changeStatus).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ id: 'r-1' }),
        RequestStatus.IN_PROGRESS,
        supervisor,
        'Photo missing',
      );
      expect(result.serviceRequest.status).toBe(RequestStatus.IN_PROGRESS);
    });

    it('does not mark the work order completed', async () => {
      const { service, manager } = setup(RequestStatus.PENDING_REVIEW);

      await service.reject('w-1', { reason: 'Photo missing' }, supervisor);

      expect(manager.save).not.toHaveBeenCalled();
    });
  });

  describe('findOne rejection info (S7-5)', () => {
    function setupDetails(status: RequestStatus) {
      const { service, statusHistory } = setup(status);
      jest.spyOn(service, 'findAccessible').mockResolvedValue({
        id: 'w-1',
        serviceRequestId: 'r-1',
        serviceRequest: { status },
      } as unknown as WorkOrder);
      (service as unknown as { findLogs: jest.Mock }).findLogs = jest
        .fn()
        .mockResolvedValue([]);

      return { service, statusHistory };
    }

    const history = [
      // newest first, like StatusHistoryService.findByEntity
      {
        oldStatus: RequestStatus.PENDING_REVIEW,
        newStatus: RequestStatus.IN_PROGRESS,
        reason: 'Second rejection',
        createdAt: new Date('2026-11-29T12:00:00Z'),
        changedBy: { id: 's-1', fullName: 'Sara' },
      },
      {
        oldStatus: RequestStatus.IN_PROGRESS,
        newStatus: RequestStatus.PENDING_REVIEW,
        reason: null,
        createdAt: new Date('2026-11-29T11:00:00Z'),
        changedBy: { id: 't-1', fullName: 'Omar' },
      },
      {
        oldStatus: RequestStatus.PENDING_REVIEW,
        newStatus: RequestStatus.IN_PROGRESS,
        reason: 'First rejection',
        createdAt: new Date('2026-11-29T10:00:00Z'),
        changedBy: { id: 's-1', fullName: 'Sara' },
      },
    ];

    it('returns the latest rejection while the job is back In Progress', async () => {
      const { service, statusHistory } = setupDetails(
        RequestStatus.IN_PROGRESS,
      );
      statusHistory.findByEntity.mockResolvedValue(history);

      const details = await service.findOne('w-1', technician);

      expect(details.lastRejection).toEqual({
        reason: 'Second rejection',
        rejectedAt: new Date('2026-11-29T12:00:00Z'),
        rejectedBy: { id: 's-1', fullName: 'Sara' },
      });
    });

    it('is null when the job was never rejected', async () => {
      const { service } = setupDetails(RequestStatus.IN_PROGRESS);

      const details = await service.findOne('w-1', technician);

      expect(details.lastRejection).toBeNull();
    });

    it.each([RequestStatus.PENDING_REVIEW, RequestStatus.COMPLETED])(
      'is null (and the history is not read) while the job is %s',
      async (status) => {
        const { service, statusHistory } = setupDetails(status);
        statusHistory.findByEntity.mockResolvedValue(history);

        const details = await service.findOne('w-1', technician);

        expect(details.lastRejection).toBeNull();
        expect(statusHistory.findByEntity).not.toHaveBeenCalled();
      },
    );
  });
});
