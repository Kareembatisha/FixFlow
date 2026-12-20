import { RequestStatus } from '../models/service-request.model';
import { UserRole } from '../models/user.model';

/**
 * What a user can do on the job screen:
 * - `start`:  the technician starts an Assigned job
 * - `work`:   the technician adds notes and photos and writes the summary (In Progress)
 * - `review`: a supervisor/admin approves or rejects a Pending Review job
 *
 * Like `canDo`, it mirrors the backend rules so nobody sees a button the API would refuse.
 * It is UX only: the API remains the authority.
 */
export type WorkOrderAction = 'start' | 'work' | 'review';

const STAFF: readonly UserRole[] = ['supervisor', 'admin'];

export function canDoWork(
  action: WorkOrderAction,
  role: UserRole | null | undefined,
  status: RequestStatus | string | null | undefined,
): boolean {
  if (!role || !status) return false;

  switch (action) {
    case 'start':
      return role === 'technician' && status === 'assigned';
    case 'work':
      return role === 'technician' && status === 'in_progress';
    case 'review':
      return STAFF.includes(role) && status === 'pending_review';
    default:
      return false;
  }
}
