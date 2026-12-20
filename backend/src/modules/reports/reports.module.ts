import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ServiceRequest } from '../service-requests/entities/service-request.entity';
import { User } from '../users/entities/user.entity';
import { WorkOrder } from '../workflow/entities/work-order.entity';

import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  imports: [TypeOrmModule.forFeature([ServiceRequest, WorkOrder, User])],
  controllers: [ReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}
