import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';

import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CurrentUser } from '../users/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';
import { UserRole } from '../users/enums/user-role.enum';

import {
  ALLOWED_IMAGE_TYPES,
  MAX_ATTACHMENT_SIZE,
} from './attachments.constants';
import { AttachmentsService } from './attachments.service';
import { UploadAttachmentDto } from './dto/upload-attachment.dto';
import { AttachmentCategory } from './enums/attachment-category.enum';

@ApiTags('Attachments')
@ApiBearerAuth('access-token')
@Controller('work-orders/:id/attachments')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AttachmentsController {
  constructor(private readonly attachmentsService: AttachmentsService) {}

  @ApiOperation({
    summary: 'Upload a job photo, only while In Progress (assigned technician)',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        category: { type: 'string', enum: Object.values(AttachmentCategory) },
      },
    },
  })
  @Post()
  @Roles(UserRole.TECHNICIAN)
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(
    FileInterceptor('file', {
      // Memory storage: the file stays in a Buffer until the service has checked everything.
      limits: { fileSize: MAX_ATTACHMENT_SIZE, files: 1 },
      // First, cheap filter on the claimed type. The service checks the real bytes too.
      fileFilter: (_request, file, callback) => {
        if (file.mimetype in ALLOWED_IMAGE_TYPES) {
          callback(null, true);
        } else {
          callback(
            new BadRequestException(
              'Only jpeg, png and webp images are allowed',
            ),
            false,
          );
        }
      },
    }),
  )
  upload(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() dto: UploadAttachmentDto,
    @CurrentUser() user: User,
  ) {
    return this.attachmentsService.upload(id, file, dto, user);
  }

  @ApiOperation({
    summary: "List the job's photos (assigned technician, supervisor, admin)",
  })
  @Get()
  @Roles(UserRole.TECHNICIAN, UserRole.SUPERVISOR, UserRole.ADMIN)
  findAll(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: User) {
    return this.attachmentsService.findAll(id, user);
  }

  @ApiOperation({
    summary: 'Download one photo (assigned technician, supervisor, admin)',
  })
  @Get(':attachmentId/file')
  @Roles(UserRole.TECHNICIAN, UserRole.SUPERVISOR, UserRole.ADMIN)
  async getFile(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @CurrentUser() user: User,
    @Res() response: Response,
  ): Promise<void> {
    const { filePath, mimeType } = await this.attachmentsService.getFile(
      id,
      attachmentId,
      user,
    );

    // The raw bytes, not the usual JSON envelope - that is why @Res() is used here.
    response.setHeader('Content-Type', mimeType);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'private, max-age=3600');
    response.sendFile(filePath);
  }
}
