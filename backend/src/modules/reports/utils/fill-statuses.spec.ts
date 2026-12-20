import { RequestStatus } from '../../service-requests/enums/request-status.enum';

import { fillStatuses } from './fill-statuses';

describe('fillStatuses', () => {
  it('lists every status in workflow order, with zeros for the missing ones', () => {
    expect(fillStatuses([])).toEqual([
      { status: 'new', count: 0 },
      { status: 'reviewed', count: 0 },
      { status: 'assigned', count: 0 },
      { status: 'in_progress', count: 0 },
      { status: 'pending_review', count: 0 },
      { status: 'completed', count: 0 },
      { status: 'cancelled', count: 0 },
    ]);
  });

  it('turns the counts the database returns as strings into numbers', () => {
    const result = fillStatuses([
      { status: RequestStatus.COMPLETED, count: '27' },
      { status: RequestStatus.NEW, count: 3 },
    ]);

    expect(
      result.find((item) => item.status === RequestStatus.COMPLETED)?.count,
    ).toBe(27);
    expect(
      result.find((item) => item.status === RequestStatus.NEW)?.count,
    ).toBe(3);
    expect(
      result.find((item) => item.status === RequestStatus.ASSIGNED)?.count,
    ).toBe(0);
  });

  it('keeps the order whatever order the rows arrive in', () => {
    const result = fillStatuses([
      { status: RequestStatus.CANCELLED, count: 1 },
      { status: RequestStatus.NEW, count: 1 },
    ]);

    expect(result.map((item) => item.status)).toEqual(
      Object.values(RequestStatus),
    );
  });
});
