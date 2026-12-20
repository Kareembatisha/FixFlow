import { RequestCustomer, RequestPriority, RequestStatus } from './service-request.model';

/** The slice of a service request the technician's job screens need. */
export interface WorkOrderRequest {
  id: string;
  code: string;
  title: string;
  description: string;
  address: string;
  contactPhone: string;
  /** The job's status lives on its request: assigned, in_progress, pending_review... */
  status: RequestStatus;
  priority: RequestPriority;
  serviceTypeId: string;
  preferredDate: string | null;
  createdAt?: string;
  serviceType?: { id: string; name: string } | null;
  /** Only on GET /work-orders/:id. */
  customer?: RequestCustomer | null;
}

/** A technician's note, written while the job is In Progress. */
export interface WorkLog {
  id: string;
  workOrderId: string;
  note: string;
  createdAt: string;
  author?: { id: string; fullName: string; role: string } | null;
}

/** Where a photo fits in the job. */
export type AttachmentCategory = 'before' | 'after' | 'other';

/** A photo attached to a job. The image itself is fetched separately (it needs the token). */
export interface Attachment {
  id: string;
  workOrderId: string;
  originalName: string;
  mimeType: string;
  size: number;
  category: AttachmentCategory;
  createdAt: string;
  uploadedBy?: { id: string; fullName: string } | null;
}

/** Why a supervisor sent the job back. Only on GET /work-orders/:id, while it is In Progress. */
export interface WorkOrderRejection {
  reason: string | null;
  rejectedAt: string;
  rejectedBy: { id: string; fullName: string } | null;
}

/** One job: a request assigned to a technician. */
export interface WorkOrder {
  id: string;
  serviceRequestId: string;
  technicianId: string;
  scheduledAt: string | null;
  startedAt: string | null;
  submittedAt: string | null;
  completedAt: string | null;
  summary: string | null;
  approvedById?: string | null;
  serviceRequest?: WorkOrderRequest;
  /** Only on GET /work-orders/:id. */
  technician?: { id: string; fullName: string; phone: string | null } | null;
  /** Only on GET /work-orders/:id, newest first. */
  logs?: WorkLog[];
  /** Only on GET /work-orders/:id: set while a rejected job is back In Progress. */
  lastRejection?: WorkOrderRejection | null;
}

/** Query of GET /work-orders/my. */
export interface WorkOrderQuery {
  /** Status of the job's request. */
  status?: RequestStatus;
  page?: number;
  /** The API allows at most 50. */
  limit?: number;
}

/** What start, submit-review, approve and reject return. */
export interface WorkOrderActionResult {
  serviceRequest: { id: string; status: RequestStatus };
  workOrder: WorkOrder;
}
