import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ServiceRequest } from '../service-requests/entities/service-request.entity';
import { WorkOrder } from '../workflow/entities/work-order.entity';
import { WorkflowModule } from '../workflow/workflow.module';

import { WorkLog } from './entities/work-log.entity';
import { WorkOrdersController } from './work-orders.controller';
import { WorkOrdersService } from './work-orders.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([WorkOrder, WorkLog, ServiceRequest]),
    WorkflowModule,
  ],
  controllers: [WorkOrdersController],
  providers: [WorkOrdersService],
  exports: [WorkOrdersService],
})
export class WorkOrdersModule {}
