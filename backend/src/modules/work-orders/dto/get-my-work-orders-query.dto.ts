import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';

import { RequestStatus } from '../../service-requests/enums/request-status.enum';

export class GetMyWorkOrdersQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit: number = 10;

  /** Status of the job's service request (e.g. assigned, in_progress). */
  @IsOptional()
  @IsEnum(RequestStatus)
  status?: RequestStatus;
}
