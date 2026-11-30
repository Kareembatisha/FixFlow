import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { User } from '../../users/entities/user.entity';
import { WorkOrder } from '../../workflow/entities/work-order.entity';

/** A technician's note written while a job is in progress (diagnosis, steps, problems). */
@Entity('work_logs')
@Index(['workOrderId'])
export class WorkLog {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => WorkOrder, { nullable: false })
  @JoinColumn({ name: 'workOrderId' })
  workOrder!: WorkOrder;

  @Column({ type: 'uuid' })
  workOrderId!: string;

  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'authorId' })
  author!: User;

  @Column({ type: 'uuid' })
  authorId!: string;

  @Column({ type: 'text' })
  note!: string;

  @CreateDateColumn()
  createdAt!: Date;
}
