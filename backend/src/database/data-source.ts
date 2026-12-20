import 'dotenv/config';

import { DataSource } from 'typeorm';
import { User } from '../modules/users/entities/user.entity';
import { ServiceType } from '../modules/service-types/entities/service-type.entity';
import { ServiceRequest } from '../modules/service-requests/entities/service-request.entity';
import { StatusHistory } from '../modules/workflow/entities/status-history.entity';
import { WorkOrder } from '../modules/workflow/entities/work-order.entity';
import { WorkLog } from '../modules/work-orders/entities/work-log.entity';
import { Attachment } from '../modules/attachments/entities/attachment.entity';

export const AppDataSource = new DataSource({
  type: 'postgres',

  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  username: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_DATABASE,

  entities: [User, ServiceType, ServiceRequest, StatusHistory, WorkOrder, WorkLog, Attachment],

  migrations: ['src/database/migrations/*.ts'],

  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,

  synchronize: false,
});
