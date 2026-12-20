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
import { AttachmentCategory } from '../enums/attachment-category.enum';

/** A photo a technician attached to a job. The file itself lives on disk under storedName. */
@Entity('attachments')
@Index(['workOrderId'])
export class Attachment {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => WorkOrder, { nullable: false })
  @JoinColumn({ name: 'workOrderId' })
  workOrder!: WorkOrder;

  @Column({ type: 'uuid' })
  workOrderId!: string;

  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'uploadedById' })
  uploadedBy!: User;

  @Column({ type: 'uuid' })
  uploadedById!: string;

  /** The name the technician's device gave the file. Display only, never used as a path. */
  @Column({ type: 'varchar', length: 255 })
  originalName!: string;

  /** The generated name on disk (uuid + extension). Never sent to clients. */
  @Column({ type: 'varchar', length: 255, unique: true })
  storedName!: string;

  @Column({ type: 'varchar', length: 100 })
  mimeType!: string;

  @Column({ type: 'int' })
  size!: number;

  @Column({
    type: 'enum',
    enum: AttachmentCategory,
    default: AttachmentCategory.OTHER,
  })
  category!: AttachmentCategory;

  @CreateDateColumn()
  createdAt!: Date;
}
