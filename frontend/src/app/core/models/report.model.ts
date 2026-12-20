import { RequestStatus } from './service-request.model';

/** Requests created between `from` and `to` (whole days, "YYYY-MM-DD"). Omit a side to leave it open. */
export interface ReportQuery {
  from?: string;
  to?: string;
}

export interface ReportStatusCount {
  status: RequestStatus;
  count: number;
}

export interface TechnicianPerformance {
  technicianId: string;
  fullName: string;
  /** Jobs approved as Completed. */
  completed: number;
  /** Jobs still assigned, in progress or waiting for review. */
  active: number;
}

/** GET /reports/summary: the numbers behind the dashboard. */
export interface ReportSummary {
  range: { from: string | null; to: string | null };
  total: number;
  /** Every status, in workflow order, zeros included. */
  byStatus: ReportStatusCount[];
  /** Assigned or In Progress jobs whose appointment has passed. */
  overdue: number;
  /** Average time from "request created" to "approved", or null while nothing is completed. */
  avgCompletionHours: number | null;
  perTechnician: TechnicianPerformance[];
}
