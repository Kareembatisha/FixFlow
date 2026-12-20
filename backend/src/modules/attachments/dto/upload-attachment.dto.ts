import { IsEnum, IsOptional } from 'class-validator';

import { AttachmentCategory } from '../enums/attachment-category.enum';

export class UploadAttachmentDto {
  /** Where the photo fits in the job. Defaults to "other". */
  @IsOptional()
  @IsEnum(AttachmentCategory)
  category: AttachmentCategory = AttachmentCategory.OTHER;
}
