import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { UserRole } from '../users/enums/user-role.enum';

import { GetReportSummaryQueryDto } from './dto/get-report-summary-query.dto';
import { ReportsService } from './reports.service';

@ApiTags('Reports')
@ApiBearerAuth('access-token')
@Controller('reports')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @ApiOperation({
    summary:
      'Dashboard numbers: requests by status, overdue, average completion time, technician performance (supervisor, admin)',
  })
  @Get('summary')
  @Roles(UserRole.SUPERVISOR, UserRole.ADMIN)
  getSummary(@Query() query: GetReportSummaryQueryDto) {
    return this.reportsService.getSummary(query);
  }
}
