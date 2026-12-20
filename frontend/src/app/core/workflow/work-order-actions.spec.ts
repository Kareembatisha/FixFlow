import { RequestStatus } from '../models/service-request.model';
import { UserRole } from '../models/user.model';
import { canDoWork, WorkOrderAction } from './work-order-actions';

const ROLES: UserRole[] = ['customer', 'technician', 'supervisor', 'admin'];
const STATUSES: RequestStatus[] = [
  'new',
  'reviewed',
  'assigned',
  'in_progress',
  'pending_review',
  'completed',
  'cancelled',
];

/** Every (role, status) pair that may do the action; all other pairs must be refused. */
const ALLOWED: Record<WorkOrderAction, [UserRole, RequestStatus][]> = {
  start: [['technician', 'assigned']],
  work: [['technician', 'in_progress']],
  review: [
    ['supervisor', 'pending_review'],
    ['admin', 'pending_review'],
  ],
};

describe('canDoWork', () => {
  for (const action of Object.keys(ALLOWED) as WorkOrderAction[]) {
    it(`${action}: allowed for exactly the right (role, status) pairs`, () => {
      for (const role of ROLES) {
        for (const status of STATUSES) {
          const expected = ALLOWED[action].some(([r, s]) => r === role && s === status);
          expect(canDoWork(action, role, status), `${action} ${role} ${status}`).toBe(expected);
        }
      }
    });
  }

  it.each([
    [null, 'assigned'],
    [undefined, 'assigned'],
    ['technician', null],
    ['technician', undefined],
  ])('is false when the role or status is missing (%s, %s)', (role, status) => {
    expect(canDoWork('start', role as UserRole | null, status as RequestStatus | null)).toBe(false);
  });
});
