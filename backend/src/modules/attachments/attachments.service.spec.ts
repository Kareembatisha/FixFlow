/* eslint-disable @typescript-eslint/unbound-method, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-member-access */
// @nestjs/typeorm and @nestjs/config ship as ESM-only, which this project's Jest setup
// (ts-jest, CommonJS) cannot load. The service under test only needs their decorators and
// the ConfigService type, so stub them out.
jest.mock('@nestjs/typeorm', () => ({
  InjectRepository: () => () => undefined,
  InjectDataSource: () => () => undefined,
  getRepositoryToken: (entity: unknown) => entity,
}));
jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));

import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource, EntityManager } from 'typeorm';

import { RequestStatus } from '../service-requests/enums/request-status.enum';
import { User } from '../users/entities/user.entity';
import { UserRole } from '../users/enums/user-role.enum';
import { WorkOrdersService } from '../work-orders/work-orders.service';
import { AttachmentsService } from './attachments.service';
import { Attachment } from './entities/attachment.entity';
import { AttachmentCategory } from './enums/attachment-category.enum';

const technician = {
  id: 't-1',
  fullName: 'Omar',
  role: UserRole.TECHNICIAN,
} as User;

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('payload'),
]);

function multerFile(buffer: Buffer, originalname = 'photo.png') {
  return {
    buffer,
    originalname,
    size: buffer.length,
    mimetype: 'image/png',
  } as Express.Multer.File;
}

describe('AttachmentsService', () => {
  let uploadDir: string;

  beforeEach(async () => {
    uploadDir = await mkdtemp(join(tmpdir(), 'fixflow-test-'));
  });

  afterEach(async () => {
    await rm(uploadDir, { recursive: true, force: true });
  });

  function setup(status: RequestStatus) {
    const manager = {
      create: jest.fn().mockImplementation((_entity, value) => value),
      save: jest.fn().mockImplementation((_entity, value) =>
        Promise.resolve({
          id: 'a-1',
          createdAt: new Date('2026-11-29T10:00:00Z'),
          ...value,
        }),
      ),
    } as unknown as EntityManager;

    const dataSource = {
      transaction: jest
        .fn()
        .mockImplementation((work: (m: EntityManager) => unknown) =>
          work(manager),
        ),
    } as unknown as DataSource;

    const workOrders = {
      lockForTechnician: jest.fn().mockResolvedValue({
        workOrder: { id: 'w-1' },
        request: { id: 'r-1', status },
      }),
      findAccessible: jest.fn().mockResolvedValue({ id: 'w-1' }),
    };

    const repository = {
      findOne: jest.fn(),
      createQueryBuilder: jest.fn(),
    };

    const service = new AttachmentsService(
      repository as never,
      dataSource,
      workOrders as unknown as WorkOrdersService,
      { get: () => uploadDir } as unknown as ConfigService,
    );

    return { service, manager, dataSource, workOrders, repository };
  }

  describe('upload (S7-1)', () => {
    it('refuses a request without a file', async () => {
      const { service, dataSource } = setup(RequestStatus.IN_PROGRESS);

      await expect(
        service.upload(
          'w-1',
          undefined,
          { category: AttachmentCategory.OTHER },
          technician,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('refuses bytes that are not an image, whatever the client claimed', async () => {
      const { service, dataSource } = setup(RequestStatus.IN_PROGRESS);

      await expect(
        service.upload(
          'w-1',
          multerFile(Buffer.from('%PDF-1.4 not a photo'), 'fake.png'),
          { category: AttachmentCategory.OTHER },
          technician,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(dataSource.transaction).not.toHaveBeenCalled();
      expect(await readdir(uploadDir)).toHaveLength(0);
    });

    it.each([
      RequestStatus.ASSIGNED,
      RequestStatus.PENDING_REVIEW,
      RequestStatus.COMPLETED,
      RequestStatus.CANCELLED,
    ])(
      'is refused while the request is %s, and nothing is written',
      async (status) => {
        const { service, manager } = setup(status);

        await expect(
          service.upload(
            'w-1',
            multerFile(PNG),
            { category: AttachmentCategory.AFTER },
            technician,
          ),
        ).rejects.toBeInstanceOf(BadRequestException);
        expect(manager.save).not.toHaveBeenCalled();
        expect(await readdir(uploadDir)).toHaveLength(0);
      },
    );

    it('only the assigned technician: a not-found job stops everything', async () => {
      const { service, workOrders, manager } = setup(RequestStatus.IN_PROGRESS);
      workOrders.lockForTechnician.mockRejectedValue(
        new NotFoundException('Work order not found'),
      );

      await expect(
        service.upload(
          'w-1',
          multerFile(PNG),
          { category: AttachmentCategory.OTHER },
          technician,
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(manager.save).not.toHaveBeenCalled();
      expect(await readdir(uploadDir)).toHaveLength(0);
    });

    it('saves the row and the file, using the detected type and a generated name', async () => {
      const { service, manager } = setup(RequestStatus.IN_PROGRESS);

      const result = await service.upload(
        'w-1',
        multerFile(PNG, 'my photo.png'),
        { category: AttachmentCategory.BEFORE },
        technician,
      );

      const saved = (manager.save as jest.Mock).mock.calls[0][1] as Attachment;
      expect(saved).toMatchObject({
        workOrderId: 'w-1',
        uploadedById: 't-1',
        originalName: 'my photo.png',
        mimeType: 'image/png',
        size: PNG.length,
        category: AttachmentCategory.BEFORE,
      });
      expect(saved.storedName).toMatch(/^[0-9a-f-]{36}\.png$/);

      const files = await readdir(uploadDir);
      expect(files).toEqual([saved.storedName]);

      expect(result).toMatchObject({
        id: 'a-1',
        category: AttachmentCategory.BEFORE,
        uploadedBy: { id: 't-1', fullName: 'Omar' },
      });
      expect(result).not.toHaveProperty('storedName');
    });

    it('keeps only the file name, never a folder path from the client', async () => {
      const { service, manager } = setup(RequestStatus.IN_PROGRESS);

      await service.upload(
        'w-1',
        multerFile(PNG, '../../etc/passwd.png'),
        { category: AttachmentCategory.OTHER },
        technician,
      );

      const saved = (manager.save as jest.Mock).mock.calls[0][1] as Attachment;
      expect(saved.originalName).toBe('passwd.png');
    });

    it('deletes the file again when the transaction fails after the write', async () => {
      const { service, dataSource } = setup(RequestStatus.IN_PROGRESS);
      (dataSource.transaction as jest.Mock).mockImplementation(
        async (work: (m: EntityManager) => Promise<unknown>) => {
          await work({
            create: (_e: unknown, v: unknown) => v,
            save: (_e: unknown, v: unknown) =>
              Promise.resolve({
                id: 'a-1',
                createdAt: new Date(),
                ...(v as object),
              }),
          } as unknown as EntityManager);
          throw new Error('commit failed');
        },
      );

      await expect(
        service.upload(
          'w-1',
          multerFile(PNG),
          { category: AttachmentCategory.OTHER },
          technician,
        ),
      ).rejects.toThrow('commit failed');
      expect(await readdir(uploadDir)).toHaveLength(0);
    });
  });

  describe('getFile (S7-2)', () => {
    it('is a 404 when the attachment belongs to another job', async () => {
      const { service, repository } = setup(RequestStatus.IN_PROGRESS);
      repository.findOne.mockResolvedValue(null);

      await expect(
        service.getFile('w-1', 'a-9', technician),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(repository.findOne).toHaveBeenCalledWith({
        where: { id: 'a-9', workOrderId: 'w-1' },
      });
    });

    it('is a 404 when the row exists but the file is gone from disk', async () => {
      const { service, repository } = setup(RequestStatus.IN_PROGRESS);
      repository.findOne.mockResolvedValue({
        id: 'a-1',
        storedName: 'missing.png',
        mimeType: 'image/png',
      });

      await expect(
        service.getFile('w-1', 'a-1', technician),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('returns the path and type once access is allowed', async () => {
      const { service, repository, workOrders } = setup(
        RequestStatus.IN_PROGRESS,
      );
      await writeFile(join(uploadDir, 'x.png'), PNG);
      repository.findOne.mockResolvedValue({
        id: 'a-1',
        storedName: 'x.png',
        mimeType: 'image/png',
      });

      const result = await service.getFile('w-1', 'a-1', technician);

      expect(workOrders.findAccessible).toHaveBeenCalledWith('w-1', technician);
      expect(result).toEqual({
        filePath: join(uploadDir, 'x.png'),
        mimeType: 'image/png',
      });
    });

    it('stops at the permission check before touching attachments', async () => {
      const { service, repository, workOrders } = setup(
        RequestStatus.IN_PROGRESS,
      );
      workOrders.findAccessible.mockRejectedValue(
        new NotFoundException('Work order not found'),
      );

      await expect(
        service.getFile('w-1', 'a-1', technician),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(repository.findOne).not.toHaveBeenCalled();
    });
  });
});
