import { BadRequestException } from '@nestjs/common';

export interface ReportRange {
  from: string | null;
  to: string | null;
}

/** True for a real calendar day: "2026-02-31" has the right shape but is not one. */
function isRealDate(value: string): boolean {
  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

/**
 * Checks the optional from/to days. The dates stay plain "YYYY-MM-DD" strings on purpose: the
 * database compares them with its own (timezone-less) timestamps, so a day means the same day
 * everywhere and no timezone conversion can move a request to the neighbouring day.
 */
export function parseReportRange(from?: string, to?: string): ReportRange {
  for (const [name, value] of [
    ['from', from],
    ['to', to],
  ] as const) {
    if (value !== undefined && !isRealDate(value)) {
      throw new BadRequestException(`${name} is not a real date`);
    }
  }

  if (from && to && from > to) {
    throw new BadRequestException('from must not be after to');
  }

  return { from: from ?? null, to: to ?? null };
}
