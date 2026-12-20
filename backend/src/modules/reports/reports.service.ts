import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';

import { RequestStatus } from '../service-requests/enums/request-status.enum';
import { ServiceRequest } from '../service-requests/entities/service-request.entity';
import { User } from '../users/entities/user.entity';
import { UserRole } from '../users/enums/user-role.enum';
import { WorkOrder } from '../workflow/entities/work-order.entity';

import { GetReportSummaryQueryDto } from './dto/get-report-summary-query.dto';
import { fillStatuses } from './utils/fill-statuses';
import { parseReportRange, ReportRange } from './utils/report-range';

/** A job counts as late when its appointment has passed and it is not yet with the supervisor. */
const OVERDUE_STATUSES = [RequestStatus.ASSIGNED, RequestStatus.IN_PROGRESS];

/** Jobs a technician still has to finish or get approved. */
const ACTIVE_STATUSES = [
  RequestStatus.ASSIGNED,
  RequestStatus.IN_PROGRESS,
  RequestStatus.PENDING_REVIEW,
];

@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(ServiceRequest)
    private readonly requestRepository: Repository<ServiceRequest>,

    @InjectRepository(WorkOrder)
    private readonly workOrderRepository: Repository<WorkOrder>,

    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  /**
   * The dashboard numbers. Everything is about the requests created inside the date range
   * (or all of them when no range is given), so the cards and the table always agree.
   */
  async getSummary(query: GetReportSummaryQueryDto) {
    const range = parseReportRange(query.from, query.to);

    const [statusRows, overdue, avgSeconds, perTechnician] = await Promise.all([
      this.countByStatus(range),
      this.countOverdue(range),
      this.averageCompletionSeconds(range),
      this.technicianPerformance(range),
    ]);

    const byStatus = fillStatuses(statusRows);

    return {
      range,
      total: byStatus.reduce((sum, item) => sum + item.count, 0),
      byStatus,
      overdue,
      // Rounded to one decimal; null when nothing has been completed yet.
      avgCompletionHours:
        avgSeconds === null ? null : Math.round((avgSeconds / 3600) * 10) / 10,
      perTechnician,
    };
  }

  /** Requests per status (GROUP BY). */
  private countByStatus(range: ReportRange) {
    return this.inRange(
      this.requestRepository
        .createQueryBuilder('r')
        .select('r.status', 'status')
        .addSelect('COUNT(*)', 'count'),
      range,
    )
      .groupBy('r.status')
      .getRawMany<{ status: RequestStatus; count: string }>();
  }

  /** Jobs whose appointment has passed while they are Assigned or In Progress. */
  private countOverdue(range: ReportRange): Promise<number> {
    return this.inRange(
      this.workOrderRepository
        .createQueryBuilder('w')
        .innerJoin('w.serviceRequest', 'r')
        .where('w.scheduledAt < :now', { now: new Date() })
        .andWhere('r.status IN (:...overdueStatuses)', {
          overdueStatuses: OVERDUE_STATUSES,
        }),
      range,
    ).getCount();
  }

  /** Average time from "request created" to "approved", in seconds. */
  private async averageCompletionSeconds(
    range: ReportRange,
  ): Promise<number | null> {
    const row = await this.inRange(
      this.workOrderRepository
        .createQueryBuilder('w')
        .innerJoin('w.serviceRequest', 'r')
        .select(
          'AVG(EXTRACT(EPOCH FROM (w.completedAt - r.createdAt)))',
          'seconds',
        )
        .where('r.status = :completed', { completed: RequestStatus.COMPLETED })
        .andWhere('w.completedAt IS NOT NULL'),
      range,
    ).getRawOne<{ seconds: string | null }>();

    return row?.seconds == null ? null : Number(row.seconds);
  }

  /**
   * Completed and still-open jobs per technician. The jobs are counted once per technician in a
   * sub-query, then joined to the technicians, so a technician with no jobs in the range still
   * shows up with zeros. (Joining the two tables row by row instead was about 4x slower.)
   */
  private async technicianPerformance(range: ReportRange) {
    const jobs = this.inRange(
      this.workOrderRepository
        .createQueryBuilder('w')
        .innerJoin('w.serviceRequest', 'r')
        .select('w.technicianId', 'technicianId')
        .addSelect('COUNT(*) FILTER (WHERE r.status = :completed)', 'completed')
        .addSelect('COUNT(*) FILTER (WHERE r.status IN (:...active))', 'active')
        .groupBy('w.technicianId'),
      range,
    );

    const rows = await this.userRepository
      .createQueryBuilder('u')
      .leftJoin(`(${jobs.getQuery()})`, 'jobs', 'jobs."technicianId" = u.id')
      .setParameters({
        ...jobs.getParameters(),
        completed: RequestStatus.COMPLETED,
        active: ACTIVE_STATUSES,
      })
      .select('u.id', 'technicianId')
      .addSelect('u.fullName', 'fullName')
      .addSelect('COALESCE(jobs.completed, 0)', 'completed')
      .addSelect('COALESCE(jobs.active, 0)', 'active')
      .where('u.role = :role', { role: UserRole.TECHNICIAN })
      // A deactivated technician only matters while they have jobs in the range.
      .andWhere('(u.isActive = true OR jobs."technicianId" IS NOT NULL)')
      .orderBy('completed', 'DESC')
      .addOrderBy('u.fullName', 'ASC')
      .getRawMany<{
        technicianId: string;
        fullName: string;
        completed: string;
        active: string;
      }>();

    return rows.map((row) => ({
      technicianId: row.technicianId,
      fullName: row.fullName,
      completed: Number(row.completed),
      active: Number(row.active),
    }));
  }

  /** Adds the "created between from and to (whole day)" condition on the request alias `r`. */
  private inRange<T extends object>(
    qb: SelectQueryBuilder<T>,
    range: ReportRange,
  ): SelectQueryBuilder<T> {
    if (range.from) {
      qb.andWhere('r.createdAt >= :from', { from: range.from });
    }

    if (range.to) {
      // "< the day after to" keeps the whole last day without caring about the time of day.
      qb.andWhere("r.createdAt < (CAST(:to AS date) + INTERVAL '1 day')", {
        to: range.to,
      });
    }

    return qb;
  }
}
