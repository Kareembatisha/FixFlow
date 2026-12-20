import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';

import { ServiceRequest } from '../service-requests/entities/service-request.entity';
import { RequestStatus } from '../service-requests/enums/request-status.enum';
import { User } from '../users/entities/user.entity';
import { UserRole } from '../users/enums/user-role.enum';
import { WorkOrder } from '../workflow/entities/work-order.entity';
import { StatusHistoryService } from '../workflow/status-history.service';
import { WorkflowService } from '../workflow/workflow.service';

import { AddWorkLogDto } from './dto/add-work-log.dto';
import { GetMyWorkOrdersQueryDto } from './dto/get-my-work-orders-query.dto';
import { RejectWorkOrderDto } from './dto/reject-work-order.dto';
import { SubmitReviewDto } from './dto/submit-review.dto';
import { WorkLog } from './entities/work-log.entity';

/** The fields of a service request a job card/details page needs. */
const REQUEST_FIELDS = [
  'serviceRequest.id',
  'serviceRequest.code',
  'serviceRequest.title',
  'serviceRequest.description',
  'serviceRequest.address',
  'serviceRequest.contactPhone',
  'serviceRequest.status',
  'serviceRequest.priority',
  'serviceRequest.serviceTypeId',
  'serviceRequest.preferredDate',
  'serviceRequest.createdAt',
];

@Injectable()
export class WorkOrdersService {
  constructor(
    @InjectRepository(WorkOrder)
    private readonly workOrderRepository: Repository<WorkOrder>,

    @InjectRepository(WorkLog)
    private readonly workLogRepository: Repository<WorkLog>,

    private readonly dataSource: DataSource,
    private readonly workflowService: WorkflowService,
    private readonly statusHistoryService: StatusHistoryService,
  ) {}

  /** The signed-in technician's jobs, nearest appointment first. Never anyone else's. */
  async findMine(query: GetMyWorkOrdersQueryDto, user: User) {
    const { page, limit, status } = query;

    const queryBuilder = this.workOrderRepository
      .createQueryBuilder('workOrder')
      .innerJoin('workOrder.serviceRequest', 'serviceRequest')
      .addSelect(REQUEST_FIELDS)
      .leftJoin('serviceRequest.serviceType', 'serviceType')
      .addSelect(['serviceType.id', 'serviceType.name'])
      .where('workOrder.technicianId = :technicianId', {
        technicianId: user.id,
      });

    if (status) {
      queryBuilder.andWhere('serviceRequest.status = :status', { status });
    }

    queryBuilder
      .orderBy('workOrder.scheduledAt', 'ASC', 'NULLS LAST')
      .addOrderBy('workOrder.createdAt', 'DESC')
      .addOrderBy('workOrder.id', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    const [items, total] = await queryBuilder.getManyAndCount();

    return {
      items,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  /**
   * Job details: the work order, its request (with type and customer contact) and the notes.
   * The assigned technician, supervisors and admins can open it; anyone else gets 404.
   */
  async findOne(id: string, user: User) {
    const workOrder = await this.findAccessible(id, user);
    const logs = await this.findLogs(workOrder.id);

    // Only while the job is back In Progress is the last rejection still relevant.
    const lastRejection =
      workOrder.serviceRequest.status === RequestStatus.IN_PROGRESS
        ? await this.findLastRejection(workOrder.serviceRequestId)
        : null;

    return Object.assign(workOrder, { logs, lastRejection });
  }

  async findLogsFor(id: string, user: User) {
    const workOrder = await this.findAccessible(id, user);

    return this.findLogs(workOrder.id);
  }

  /** Assigned -> In Progress. Only the assigned technician. */
  async start(id: string, user: User) {
    return this.dataSource.transaction(async (manager) => {
      const { workOrder, request } = await this.lockForTechnician(
        manager,
        id,
        user,
      );

      // WorkflowService rejects anything but Assigned -> In Progress with a clear 400.
      const serviceRequest = await this.workflowService.changeStatus(
        manager,
        request,
        RequestStatus.IN_PROGRESS,
        user,
      );

      workOrder.startedAt = new Date();
      const savedWorkOrder = await manager.save(WorkOrder, workOrder);

      return { serviceRequest, workOrder: savedWorkOrder };
    });
  }

  /** Adds a note. Allowed only while the job is In Progress. */
  async addLog(id: string, dto: AddWorkLogDto, user: User) {
    return this.dataSource.transaction(async (manager) => {
      const { workOrder, request } = await this.lockForTechnician(
        manager,
        id,
        user,
      );

      if (request.status !== RequestStatus.IN_PROGRESS) {
        throw new BadRequestException(
          'Notes can only be added while the job is in progress',
        );
      }

      const log = await manager.save(
        WorkLog,
        manager.create(WorkLog, {
          workOrderId: workOrder.id,
          authorId: user.id,
          note: dto.note,
        }),
      );

      return {
        id: log.id,
        workOrderId: log.workOrderId,
        note: log.note,
        createdAt: log.createdAt,
        author: { id: user.id, fullName: user.fullName, role: user.role },
      };
    });
  }

  /** In Progress -> Pending Review. A summary is required. */
  async submitReview(id: string, dto: SubmitReviewDto, user: User) {
    const summary = dto.summary?.trim();

    if (!summary) {
      throw new BadRequestException(
        'A summary is required to submit for review',
      );
    }

    return this.dataSource.transaction(async (manager) => {
      const { workOrder, request } = await this.lockForTechnician(
        manager,
        id,
        user,
      );

      const serviceRequest = await this.workflowService.changeStatus(
        manager,
        request,
        RequestStatus.PENDING_REVIEW,
        user,
      );

      workOrder.summary = summary;
      workOrder.submittedAt = new Date();
      const savedWorkOrder = await manager.save(WorkOrder, workOrder);

      return { serviceRequest, workOrder: savedWorkOrder };
    });
  }

  /** Pending Review -> Completed. Supervisor or admin. */
  async approve(id: string, user: User) {
    return this.dataSource.transaction(async (manager) => {
      const { workOrder, request } = await this.lockForStaff(manager, id);

      const serviceRequest = await this.workflowService.changeStatus(
        manager,
        request,
        RequestStatus.COMPLETED,
        user,
      );

      workOrder.completedAt = new Date();
      workOrder.approvedById = user.id;
      const savedWorkOrder = await manager.save(WorkOrder, workOrder);

      return { serviceRequest, workOrder: savedWorkOrder };
    });
  }

  /** Pending Review -> In Progress, with a reason the technician will see. Supervisor or admin. */
  async reject(id: string, dto: RejectWorkOrderDto, user: User) {
    return this.dataSource.transaction(async (manager) => {
      const { workOrder, request } = await this.lockForStaff(manager, id);

      // WorkflowService enforces the reason and writes it to the status history.
      const serviceRequest = await this.workflowService.changeStatus(
        manager,
        request,
        RequestStatus.IN_PROGRESS,
        user,
        dto.reason,
      );

      return { serviceRequest, workOrder };
    });
  }

  // ---------------------------------------------------------------------------

  /** Loads a work order the user may see (404 otherwise). Also used by the attachments module. */
  async findAccessible(id: string, user: User): Promise<WorkOrder> {
    const queryBuilder = this.workOrderRepository
      .createQueryBuilder('workOrder')
      .innerJoin('workOrder.serviceRequest', 'serviceRequest')
      .addSelect(REQUEST_FIELDS)
      .leftJoin('serviceRequest.serviceType', 'serviceType')
      .addSelect(['serviceType.id', 'serviceType.name'])
      .leftJoin('serviceRequest.customer', 'customer')
      .addSelect([
        'customer.id',
        'customer.fullName',
        'customer.email',
        'customer.phone',
      ])
      .leftJoin('workOrder.technician', 'technician')
      .addSelect(['technician.id', 'technician.fullName', 'technician.phone'])
      .where('workOrder.id = :id', { id });

    if (user.role === UserRole.TECHNICIAN) {
      // Someone else's job answers 404, so its existence is not revealed.
      queryBuilder.andWhere('workOrder.technicianId = :technicianId', {
        technicianId: user.id,
      });
    } else if (
      user.role !== UserRole.ADMIN &&
      user.role !== UserRole.SUPERVISOR
    ) {
      throw new ForbiddenException(
        'You do not have permission to access work orders',
      );
    }

    const workOrder = await queryBuilder.getOne();

    if (!workOrder) {
      throw new NotFoundException('Work order not found');
    }

    return workOrder;
  }

  private async findLastRejection(serviceRequestId: string) {
    const history = await this.statusHistoryService.findByEntity(
      'service_request',
      serviceRequestId,
    );

    // Newest first, so the first match is the latest rejection.
    const rejection = history.find(
      (item) =>
        item.oldStatus === RequestStatus.PENDING_REVIEW &&
        item.newStatus === RequestStatus.IN_PROGRESS,
    );

    if (!rejection) {
      return null;
    }

    return {
      reason: rejection.reason,
      rejectedAt: rejection.createdAt,
      rejectedBy: rejection.changedBy
        ? { id: rejection.changedBy.id, fullName: rejection.changedBy.fullName }
        : null,
    };
  }

  private findLogs(workOrderId: string) {
    return this.workLogRepository
      .createQueryBuilder('log')
      .leftJoin('log.author', 'author')
      .addSelect(['author.id', 'author.fullName', 'author.role'])
      .where('log.workOrderId = :workOrderId', { workOrderId })
      .orderBy('log.createdAt', 'DESC')
      .addOrderBy('log.id', 'DESC')
      .getMany();
  }

  /**
   * Locks the job's request, then the work order, and checks that the work order belongs to
   * this technician. Lock order (request first) matches reassign, so the two can't deadlock.
   * A job that isn't theirs - or doesn't exist - is a 404.
   */
  async lockForTechnician(
    manager: EntityManager,
    id: string,
    user: User,
  ): Promise<{ workOrder: WorkOrder; request: ServiceRequest }> {
    const found = await manager.findOne(WorkOrder, { where: { id } });

    if (!found || found.technicianId !== user.id) {
      throw new NotFoundException('Work order not found');
    }

    const request = await manager.findOne(ServiceRequest, {
      where: { id: found.serviceRequestId },
      lock: { mode: 'pessimistic_write' },
    });

    if (!request) {
      throw new NotFoundException('Service request not found');
    }

    // Re-read under lock: the job may have been reassigned a moment ago.
    const workOrder = await manager.findOne(WorkOrder, {
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });

    if (!workOrder || workOrder.technicianId !== user.id) {
      throw new NotFoundException('Work order not found');
    }

    return { workOrder, request };
  }

  /** Same locking as lockForTechnician, for supervisors/admins acting on any job. */
  private async lockForStaff(
    manager: EntityManager,
    id: string,
  ): Promise<{ workOrder: WorkOrder; request: ServiceRequest }> {
    const found = await manager.findOne(WorkOrder, { where: { id } });

    if (!found) {
      throw new NotFoundException('Work order not found');
    }

    const request = await manager.findOne(ServiceRequest, {
      where: { id: found.serviceRequestId },
      lock: { mode: 'pessimistic_write' },
    });

    if (!request) {
      throw new NotFoundException('Service request not found');
    }

    const workOrder = await manager.findOne(WorkOrder, {
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });

    if (!workOrder) {
      throw new NotFoundException('Work order not found');
    }

    return { workOrder, request };
  }
}
