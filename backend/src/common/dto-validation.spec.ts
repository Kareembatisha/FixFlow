import { BadRequestException } from '@nestjs/common';

import { LoginDto } from '../modules/auth/dto/login.dto';
import { RegisterDto } from '../modules/auth/dto/register.dto';
import { AssignServiceRequestDto } from '../modules/service-requests/dto/assign-service-request.dto';
import { CancelServiceRequestDto } from '../modules/service-requests/dto/cancel-service-request.dto';
import { CreateServiceRequestDto } from '../modules/service-requests/dto/create-service-request.dto';
import { ReviewServiceRequestDto } from '../modules/service-requests/dto/review-service-request.dto';
import { GetReportSummaryQueryDto } from '../modules/reports/dto/get-report-summary-query.dto';
import { CreateUserDto } from '../modules/users/dto/create-user.dto';
import { GetMyWorkOrdersQueryDto } from '../modules/work-orders/dto/get-my-work-orders-query.dto';
import { RejectWorkOrderDto } from '../modules/work-orders/dto/reject-work-order.dto';
import { SubmitReviewDto } from '../modules/work-orders/dto/submit-review.dto';
import { validateBody, validateQuery } from './testing/dto-pipe';

// S9-3: bad input must come back as 400, never reach a service.

const UUID = '3f2b8c1e-5d4a-4e6b-9a7c-1d2e3f4a5b6c';

const validRequest = {
  serviceTypeId: UUID,
  title: 'AC is not cooling',
  description: 'The unit in the living room blows warm air.',
  address: '12 Nile St, Cairo',
  contactPhone: '01012345678',
};

describe('CreateServiceRequestDto', () => {
  it('accepts a valid request and trims text', async () => {
    const dto = await validateBody(CreateServiceRequestDto, {
      ...validRequest,
      title: '  AC is not cooling  ',
    });

    expect(dto.title).toBe('AC is not cooling');
  });

  it.each([
    ['serviceTypeId is not a UUID', { serviceTypeId: 'abc' }],
    ['title is blank', { title: '   ' }],
    ['title is over 150 characters', { title: 'x'.repeat(151) }],
    ['description is blank', { description: '' }],
    ['address is missing', { address: undefined }],
    ['contactPhone is over 20 characters', { contactPhone: '1'.repeat(21) }],
    ['preferredDate is not a date', { preferredDate: 'tomorrow' }],
  ])('rejects when %s', async (_name, patch) => {
    await expect(
      validateBody(CreateServiceRequestDto, { ...validRequest, ...patch }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects fields it does not know (cannot set status or customerId)', async () => {
    await expect(
      validateBody(CreateServiceRequestDto, {
        ...validRequest,
        status: 'completed',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      validateBody(CreateServiceRequestDto, {
        ...validRequest,
        customerId: UUID,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('RegisterDto', () => {
  const valid = {
    fullName: 'Mona Ali',
    email: '  Mona@Example.com ',
    password: 'Passw0rd!',
  };

  it('accepts a valid body and lower-cases the email', async () => {
    const dto = await validateBody(RegisterDto, valid);

    expect(dto.email).toBe('mona@example.com');
  });

  it.each([
    ['a bad email', { email: 'not-an-email' }],
    ['a short password', { password: '1234567' }],
    ['a password over 72 characters (bcrypt limit)', { password: 'a'.repeat(73) }],
    ['a one-letter name', { fullName: 'M' }],
    ['a missing name', { fullName: undefined }],
  ])('rejects %s', async (_name, patch) => {
    await expect(
      validateBody(RegisterDto, { ...valid, ...patch }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a role in the body, so nobody registers as admin', async () => {
    await expect(
      validateBody(RegisterDto, { ...valid, role: 'admin' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('LoginDto', () => {
  it('accepts valid credentials', async () => {
    await expect(
      validateBody(LoginDto, { email: 'a@b.com', password: 'Passw0rd!' }),
    ).resolves.toMatchObject({ email: 'a@b.com' });
  });

  it.each([
    [{ email: 'a@b.com' }],
    [{ password: 'Passw0rd!' }],
    [{ email: 'nope', password: 'Passw0rd!' }],
    [{ email: 'a@b.com', password: 'short' }],
  ])('rejects %j', async (body) => {
    await expect(validateBody(LoginDto, body)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe('CreateUserDto (admin creates staff)', () => {
  const valid = {
    fullName: 'Omar Hassan',
    email: 'omar@fixflow.dev',
    password: 'Passw0rd!',
    role: 'technician',
  };

  it.each(['technician', 'supervisor'])('accepts role %s', async (role) => {
    await expect(
      validateBody(CreateUserDto, { ...valid, role }),
    ).resolves.toMatchObject({ role });
  });

  it.each(['admin', 'customer', 'root', ''])(
    'rejects role "%s"',
    async (role) => {
      await expect(
        validateBody(CreateUserDto, { ...valid, role }),
      ).rejects.toBeInstanceOf(BadRequestException);
    },
  );
});

describe('workflow action bodies', () => {
  it('review needs a valid priority', async () => {
    await expect(
      validateBody(ReviewServiceRequestDto, { priority: 'high' }),
    ).resolves.toMatchObject({ priority: 'high' });
    await expect(
      validateBody(ReviewServiceRequestDto, { priority: 'asap' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      validateBody(ReviewServiceRequestDto, {}),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('assign needs a technicianId UUID and an optional ISO date', async () => {
    await expect(
      validateBody(AssignServiceRequestDto, { technicianId: UUID }),
    ).resolves.toBeDefined();
    await expect(
      validateBody(AssignServiceRequestDto, {
        technicianId: UUID,
        scheduledAt: '2026-12-25T10:00:00Z',
      }),
    ).resolves.toBeDefined();
    await expect(
      validateBody(AssignServiceRequestDto, { technicianId: '123' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      validateBody(AssignServiceRequestDto, {
        technicianId: UUID,
        scheduledAt: 'next week',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('cancel needs a reason', async () => {
    await expect(
      validateBody(CancelServiceRequestDto, { reason: 'duplicate' }),
    ).resolves.toBeDefined();
    await expect(
      validateBody(CancelServiceRequestDto, { reason: '' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      validateBody(CancelServiceRequestDto, {}),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('submit-review needs a summary, blank is refused', async () => {
    await expect(
      validateBody(SubmitReviewDto, { summary: 'Replaced the capacitor' }),
    ).resolves.toBeDefined();
    await expect(
      validateBody(SubmitReviewDto, { summary: '   ' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      validateBody(SubmitReviewDto, {}),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('reject needs a reason, blank is refused', async () => {
    await expect(
      validateBody(RejectWorkOrderDto, { reason: 'Photos are blurry' }),
    ).resolves.toBeDefined();
    await expect(
      validateBody(RejectWorkOrderDto, { reason: '  ' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('query DTOs', () => {
  it('my-jobs uses defaults and converts numbers', async () => {
    const empty = await validateQuery(GetMyWorkOrdersQueryDto, {});
    expect(empty).toMatchObject({ page: 1, limit: 10 });

    const paged = await validateQuery(GetMyWorkOrdersQueryDto, {
      page: '2',
      limit: '5',
      status: 'in_progress',
    });
    expect(paged).toMatchObject({ page: 2, limit: 5, status: 'in_progress' });
  });

  it.each([
    [{ page: '0' }],
    [{ limit: '51' }],
    [{ limit: 'ten' }],
    [{ status: 'finished' }],
  ])('my-jobs rejects %j', async (query) => {
    await expect(
      validateQuery(GetMyWorkOrdersQueryDto, query),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('reports/summary takes YYYY-MM-DD dates only', async () => {
    await expect(
      validateQuery(GetReportSummaryQueryDto, {
        from: '2026-12-01',
        to: '2026-12-31',
      }),
    ).resolves.toBeDefined();
    await expect(
      validateQuery(GetReportSummaryQueryDto, { from: '01-12-2026' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      validateQuery(GetReportSummaryQueryDto, { to: 'today' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
