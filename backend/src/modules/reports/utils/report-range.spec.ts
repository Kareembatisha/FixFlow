import { BadRequestException } from '@nestjs/common';

import { parseReportRange } from './report-range';

describe('parseReportRange', () => {
  it('accepts no range at all', () => {
    expect(parseReportRange()).toEqual({ from: null, to: null });
  });

  it('keeps the days as plain strings (no timezone conversion)', () => {
    expect(parseReportRange('2026-12-01', '2026-12-31')).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
    });
  });

  it('accepts only one side, or the same day on both sides', () => {
    expect(parseReportRange('2026-12-01')).toEqual({
      from: '2026-12-01',
      to: null,
    });
    expect(parseReportRange(undefined, '2026-12-01')).toEqual({
      from: null,
      to: '2026-12-01',
    });
    expect(parseReportRange('2026-12-01', '2026-12-01')).toEqual({
      from: '2026-12-01',
      to: '2026-12-01',
    });
  });

  it('knows leap years', () => {
    expect(parseReportRange('2028-02-29').from).toBe('2028-02-29');
    expect(() => parseReportRange('2027-02-29')).toThrow(BadRequestException);
  });

  it.each(['2026-02-31', '2026-13-01', '2026-00-10', '2026-04-31'])(
    'rejects %s, which is not a real day',
    (value) => {
      expect(() => parseReportRange(value)).toThrow('from is not a real date');
      expect(() => parseReportRange(undefined, value)).toThrow(
        'to is not a real date',
      );
    },
  );

  it('rejects a range that ends before it starts', () => {
    expect(() => parseReportRange('2026-12-05', '2026-12-01')).toThrow(
      'from must not be after to',
    );
  });
});
