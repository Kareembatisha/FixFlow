import { IsOptional, Matches } from 'class-validator';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MESSAGE = 'must be a date in the format YYYY-MM-DD';

export class GetReportSummaryQueryDto {
  /** First day to include (by the request's creation date). Omit for "from the beginning". */
  @IsOptional()
  @Matches(DATE_ONLY, { message: `from ${DATE_MESSAGE}` })
  from?: string;

  /** Last day to include, the whole day. Omit for "until now". */
  @IsOptional()
  @Matches(DATE_ONLY, { message: `to ${DATE_MESSAGE}` })
  to?: string;
}
