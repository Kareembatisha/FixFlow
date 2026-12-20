import { RequestStatus } from '../../service-requests/enums/request-status.enum';

export interface StatusCount {
  status: RequestStatus;
  count: number;
}

/** Every status in workflow order, with 0 for the ones the query did not return. */
export function fillStatuses(
  rows: { status: RequestStatus; count: string | number }[],
): StatusCount[] {
  const counts = new Map(rows.map((row) => [row.status, Number(row.count)]));

  return Object.values(RequestStatus).map((status) => ({
    status,
    count: counts.get(status) ?? 0,
  }));
}
