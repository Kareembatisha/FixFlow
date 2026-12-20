import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CurrentUser } from '../users/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';
import { UserRole } from '../users/enums/user-role.enum';

import { AddWorkLogDto } from './dto/add-work-log.dto';
import { GetMyWorkOrdersQueryDto } from './dto/get-my-work-orders-query.dto';
import { RejectWorkOrderDto } from './dto/reject-work-order.dto';
import { SubmitReviewDto } from './dto/submit-review.dto';
import { WorkOrdersService } from './work-orders.service';

@ApiTags('Work Orders')
@ApiBearerAuth('access-token')
@Controller('work-orders')
@UseGuards(JwtAuthGuard, RolesGuard)
export class WorkOrdersController {
  constructor(private readonly workOrdersService: WorkOrdersService) {}

  // 'my' must stay above ':id' so it is not read as an id.
  @ApiOperation({ summary: "The technician's own jobs (technician)" })
  @Get('my')
  @Roles(UserRole.TECHNICIAN)
  findMine(@Query() query: GetMyWorkOrdersQueryDto, @CurrentUser() user: User) {
    return this.workOrdersService.findMine(query, user);
  }

  @ApiOperation({
    summary:
      'Job details with request and notes (assigned technician, supervisor, admin)',
  })
  @Get(':id')
  @Roles(UserRole.TECHNICIAN, UserRole.SUPERVISOR, UserRole.ADMIN)
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: User) {
    return this.workOrdersService.findOne(id, user);
  }

  @ApiOperation({
    summary: 'Start the job: Assigned -> In Progress (assigned technician)',
  })
  @Patch(':id/start')
  @Roles(UserRole.TECHNICIAN)
  start(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: User) {
    return this.workOrdersService.start(id, user);
  }

  @ApiOperation({
    summary: 'Add a note, only while In Progress (assigned technician)',
  })
  @Post(':id/logs')
  @Roles(UserRole.TECHNICIAN)
  @HttpCode(HttpStatus.CREATED)
  addLog(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddWorkLogDto,
    @CurrentUser() user: User,
  ) {
    return this.workOrdersService.addLog(id, dto, user);
  }

  @ApiOperation({ summary: "List the job's notes, newest first" })
  @Get(':id/logs')
  @Roles(UserRole.TECHNICIAN, UserRole.SUPERVISOR, UserRole.ADMIN)
  findLogs(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: User) {
    return this.workOrdersService.findLogsFor(id, user);
  }

  @ApiOperation({
    summary: 'Send for review: In Progress -> Pending Review, summary required',
  })
  @Post(':id/submit-review')
  @Roles(UserRole.TECHNICIAN)
  @HttpCode(HttpStatus.OK)
  submitReview(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SubmitReviewDto,
    @CurrentUser() user: User,
  ) {
    return this.workOrdersService.submitReview(id, dto, user);
  }

  @ApiOperation({
    summary:
      'Approve the work: Pending Review -> Completed (supervisor, admin)',
  })
  @Post(':id/approve')
  @Roles(UserRole.SUPERVISOR, UserRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  approve(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: User) {
    return this.workOrdersService.approve(id, user);
  }

  @ApiOperation({
    summary:
      'Reject the work: Pending Review -> In Progress, reason required (supervisor, admin)',
  })
  @Post(':id/reject')
  @Roles(UserRole.SUPERVISOR, UserRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectWorkOrderDto,
    @CurrentUser() user: User,
  ) {
    return this.workOrdersService.reject(id, dto, user);
  }
}
