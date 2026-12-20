import 'dotenv/config';

import { NestFactory } from '@nestjs/core';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { deflateSync } from 'node:zlib';
import { Repository } from 'typeorm';

import { AppModule } from '../../app.module';
import { AttachmentsService } from '../../modules/attachments/attachments.service';
import { AttachmentCategory } from '../../modules/attachments/enums/attachment-category.enum';
import { ServiceRequest } from '../../modules/service-requests/entities/service-request.entity';
import { Priority } from '../../modules/service-requests/enums/priority.enum';
import { ServiceRequestsService } from '../../modules/service-requests/service-requests.service';
import { ServiceType } from '../../modules/service-types/entities/service-type.entity';
import { User } from '../../modules/users/entities/user.entity';
import { UserRole } from '../../modules/users/enums/user-role.enum';
import { UsersService } from '../../modules/users/users.service';
import { WorkOrdersService } from '../../modules/work-orders/work-orders.service';

/**
 * Demo data for recording the MVP: people plus 14 requests in every state of the workflow
 * (new, reviewed, assigned, in progress, a rejected job, pending review, completed, cancelled).
 *
 * Everything goes through the real services, so statuses, history, notes and photos are exactly
 * what the app itself would have produced. Safe to re-run: it does nothing if the demo
 * people already exist. Refuses to run in production.
 *
 *   npm run seed:demo        (run seed:admin and seed:service-types first)
 */

const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? 'Demo#Pass12345';

const PEOPLE = {
  supervisor: {
    fullName: 'Sara Supervisor',
    email: 'demo.supervisor@fixflow.demo',
    role: UserRole.SUPERVISOR,
  },
  omar: {
    fullName: 'Omar Technician',
    email: 'demo.omar@fixflow.demo',
    role: UserRole.TECHNICIAN,
  },
  nour: {
    fullName: 'Nour Technician',
    email: 'demo.nour@fixflow.demo',
    role: UserRole.TECHNICIAN,
  },
  karim: {
    fullName: 'Karim Customer',
    email: 'demo.karim@fixflow.demo',
    role: UserRole.CUSTOMER,
  },
  laila: {
    fullName: 'Laila Customer',
    email: 'demo.laila@fixflow.demo',
    role: UserRole.CUSTOMER,
  },
};

type Who = keyof typeof PEOPLE;

// ---------------------------------------------------------------------------
// Placeholder photos: a real, valid PNG (a colour gradient) so the gallery has something to show.

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** A 480x320 diagonal gradient from `from` to `to` (RGB). */
function gradientPng(from: number[], to: number[]): Buffer {
  const width = 480;
  const height = 320;
  const rows: Buffer[] = [];

  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3); // first byte = filter type 0
    for (let x = 0; x < width; x++) {
      const t = (x / width + y / height) / 2;
      for (let channel = 0; channel < 3; channel++) {
        row[1 + x * 3 + channel] = Math.round(
          from[channel] + (to[channel] - from[channel]) * t,
        );
      }
    }
    rows.push(row);
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // colour type: RGB

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(Buffer.concat(rows))),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const BEFORE_PHOTO = gradientPng([120, 98, 80], [60, 48, 40]); // dull brown
const AFTER_PHOTO = gradientPng([14, 85, 96], [120, 200, 190]); // petrol to teal

function multerFile(buffer: Buffer, originalname: string): Express.Multer.File {
  return {
    buffer,
    originalname,
    size: buffer.length,
    mimetype: 'image/png',
  } as Express.Multer.File;
}

// ---------------------------------------------------------------------------

async function bootstrap() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('The demo seed never runs in production.');
  }

  const app = await NestFactory.createApplicationContext(AppModule);

  try {
    const usersService = app.get(UsersService);
    const requests = app.get(ServiceRequestsService);
    const workOrders = app.get(WorkOrdersService);
    const attachments = app.get(AttachmentsService);
    const serviceTypeRepository = app.get<Repository<ServiceType>>(
      getRepositoryToken(ServiceType),
    );
    const requestRepository = app.get<Repository<ServiceRequest>>(
      getRepositoryToken(ServiceRequest),
    );

    if (await usersService.findByEmail(PEOPLE.supervisor.email)) {
      console.log(
        'Demo data already exists, nothing to do. (Delete the demo users to start over.)',
      );
      return;
    }

    const serviceTypes = await serviceTypeRepository.find();
    const typeId = (name: string) => {
      const type = serviceTypes.find((item) => item.name === name);
      if (!type) {
        throw new Error(
          `Service type "${name}" is missing. Run seed:service-types first.`,
        );
      }
      return type.id;
    };

    // ---- people ----
    const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);
    const users = {} as Record<Who, User>;

    for (const [key, person] of Object.entries(PEOPLE)) {
      users[key as Who] = await usersService.create({
        fullName: person.fullName,
        email: person.email,
        passwordHash,
        phone: null,
        role: person.role,
      });
    }

    const sara = users.supervisor;
    const inDays = (days: number, hour = 10) => {
      const date = new Date();
      date.setDate(date.getDate() + days);
      date.setHours(hour, 0, 0, 0);
      return date.toISOString();
    };

    // ---- small helpers over the real services ----
    const create = (
      customer: Who,
      type: string,
      title: string,
      description: string,
      address: string,
    ) =>
      requests.create(
        {
          serviceTypeId: typeId(type),
          title,
          description,
          address,
          contactPhone: '01012345678',
        },
        users[customer],
      );

    const review = (id: string, priority: Priority, note?: string) =>
      requests.review(id, { priority, note }, sara);

    const assign = async (id: string, tech: Who, daysAhead: number) => {
      const result = await requests.assign(
        id,
        { technicianId: users[tech].id, scheduledAt: inDays(daysAhead) },
        sara,
      );
      return result.workOrder.id;
    };

    const note = (workOrderId: string, tech: Who, text: string) =>
      workOrders.addLog(workOrderId, { note: text }, users[tech]);

    const photo = (
      workOrderId: string,
      tech: Who,
      category: AttachmentCategory,
    ) =>
      attachments.upload(
        workOrderId,
        multerFile(
          category === AttachmentCategory.AFTER ? AFTER_PHOTO : BEFORE_PHOTO,
          `${category}.png`,
        ),
        { category },
        users[tech],
      );

    const start = (workOrderId: string, tech: Who) =>
      workOrders.start(workOrderId, users[tech]);

    const submit = (workOrderId: string, tech: Who, summary: string) =>
      workOrders.submitReview(workOrderId, { summary }, users[tech]);

    // ===== 1-2. New =====
    await create(
      'karim',
      'Plumbing',
      'Kitchen sink is leaking',
      'Water drips under the kitchen sink every time the tap is used. The cupboard floor is wet.',
      '12 Nile Street, Damanhur',
    );
    await create(
      'laila',
      'Electrical',
      'Living room light keeps flickering',
      'The main ceiling light flickers for a few seconds after it is switched on.',
      '5 Garden Road, Damanhur',
    );

    // ===== 3-4. Reviewed =====
    const r3 = await create(
      'karim',
      'Air Conditioning',
      'Air conditioner is not cooling',
      'The split unit in the bedroom runs but only blows warm air.',
      '12 Nile Street, Damanhur',
    );
    await review(r3.id, Priority.HIGH, 'Check the gas level first.');

    const r4 = await create(
      'laila',
      'Plumbing',
      'Burst pipe in the bathroom',
      'A pipe behind the washbasin burst and water is spreading to the corridor.',
      '5 Garden Road, Damanhur',
    );
    await review(r4.id, Priority.URGENT, 'Send someone today.');

    // ===== 5-6. Assigned =====
    const r5 = await create(
      'karim',
      'Painting',
      'Repaint the hallway',
      'The hallway walls are stained and need two coats of paint.',
      '12 Nile Street, Damanhur',
    );
    await review(r5.id, Priority.LOW);
    await assign(r5.id, 'omar', 1);

    const r6 = await create(
      'laila',
      'Carpentry',
      'Fix a broken wardrobe door',
      'One hinge came off and the wardrobe door no longer closes.',
      '5 Garden Road, Damanhur',
    );
    await review(r6.id, Priority.MEDIUM);
    await assign(r6.id, 'nour', 2);

    // ===== 7. In Progress (notes and a before photo) =====
    const r7 = await create(
      'karim',
      'Electrical',
      'Replace a faulty socket',
      'The socket next to the TV sparks when a plug is inserted.',
      '12 Nile Street, Damanhur',
    );
    await review(r7.id, Priority.HIGH);
    const w7 = await assign(r7.id, 'omar', 0);
    await start(w7, 'omar');
    await note(
      w7,
      'omar',
      'Power is off at the breaker. The socket is burnt inside.',
    );
    await photo(w7, 'omar', AttachmentCategory.BEFORE);
    await note(
      w7,
      'omar',
      'New socket ordered from the shop, back in one hour.',
    );

    // ===== 8. In Progress after a rejection (the technician sees why) =====
    const r8 = await create(
      'laila',
      'Plumbing',
      'Replace the bathroom tap',
      'The mixer tap in the bathroom is loose and drips.',
      '5 Garden Road, Damanhur',
    );
    await review(r8.id, Priority.MEDIUM);
    const w8 = await assign(r8.id, 'nour', 0);
    await start(w8, 'nour');
    await note(w8, 'nour', 'Old tap removed, fitting the new one.');
    await photo(w8, 'nour', AttachmentCategory.BEFORE);
    await submit(w8, 'nour', 'New tap fitted and tested, no leaks.');
    await workOrders.reject(
      w8,
      {
        reason:
          'Please add a photo of the finished tap and check the hot water side.',
      },
      sara,
    );
    await note(
      w8,
      'nour',
      'Hot water side re-tightened, no drip after 10 minutes.',
    );

    // ===== 9-10. Pending Review (the supervisor's queue) =====
    const r9 = await create(
      'karim',
      'Air Conditioning',
      'Service the living room air conditioner',
      'Yearly cleaning and gas check for the living room unit.',
      '12 Nile Street, Damanhur',
    );
    await review(r9.id, Priority.MEDIUM);
    const w9 = await assign(r9.id, 'omar', 0);
    await start(w9, 'omar');
    await note(w9, 'omar', 'Filters were clogged with dust. Cleaned both.');
    await note(w9, 'omar', 'Gas level is normal. Drain pipe cleared.');
    await photo(w9, 'omar', AttachmentCategory.BEFORE);
    await photo(w9, 'omar', AttachmentCategory.AFTER);
    await submit(
      w9,
      'omar',
      'Cleaned the filters and the drain pipe, gas level checked and normal. The unit cools well.',
    );

    const r10 = await create(
      'laila',
      'Painting',
      'Touch up the kitchen ceiling',
      'A damp patch left a yellow stain on the kitchen ceiling.',
      '5 Garden Road, Damanhur',
    );
    await review(r10.id, Priority.LOW);
    const w10 = await assign(r10.id, 'nour', 0);
    await start(w10, 'nour');
    await note(w10, 'nour', 'Stain sealed with primer.');
    await photo(w10, 'nour', AttachmentCategory.BEFORE);
    await photo(w10, 'nour', AttachmentCategory.AFTER);
    await submit(
      w10,
      'nour',
      'Sealed the stain and painted two coats. Colour matches the rest of the ceiling.',
    );

    // ===== 11-12. Completed =====
    const r11 = await create(
      'karim',
      'Plumbing',
      'Unblock the shower drain',
      'The shower drain empties very slowly.',
      '12 Nile Street, Damanhur',
    );
    await review(r11.id, Priority.MEDIUM);
    const w11 = await assign(r11.id, 'omar', 0);
    await start(w11, 'omar');
    await note(w11, 'omar', 'Found a hair blockage about 40 cm down the pipe.');
    await photo(w11, 'omar', AttachmentCategory.BEFORE);
    await photo(w11, 'omar', AttachmentCategory.AFTER);
    await submit(
      w11,
      'omar',
      'Removed the blockage and flushed the drain. Water runs freely.',
    );
    await workOrders.approve(w11, sara);

    const r12 = await create(
      'laila',
      'Electrical',
      'Install a ceiling fan',
      'A new ceiling fan in the bedroom, wiring is already in place.',
      '5 Garden Road, Damanhur',
    );
    await review(r12.id, Priority.MEDIUM);
    const w12 = await assign(r12.id, 'nour', 0);
    await start(w12, 'nour');
    await note(w12, 'nour', 'Fan mounted, balancing the blades.');
    await photo(w12, 'nour', AttachmentCategory.AFTER);
    await submit(
      w12,
      'nour',
      'Fan installed on the existing wiring, speed control tested.',
    );
    await workOrders.approve(w12, sara);

    // ===== 13-14. Cancelled =====
    const r13 = await create(
      'karim',
      'Carpentry',
      'Build a bookshelf',
      'A custom bookshelf for the study room.',
      '12 Nile Street, Damanhur',
    );
    await requests.cancel(
      r13.id,
      'I found a ready-made shelf instead.',
      users.karim,
    );

    const r14 = await create(
      'laila',
      'Painting',
      'Paint the balcony railing',
      'The railing is rusty and needs a protective coat.',
      '5 Garden Road, Damanhur',
    );
    await review(r14.id, Priority.LOW);
    await assign(r14.id, 'omar', 3);
    await requests.cancel(
      r14.id,
      'Customer is travelling, will request again later.',
      sara,
    );

    const total = await requestRepository.count({
      where: [{ customerId: users.karim.id }, { customerId: users.laila.id }],
    });

    console.log(`Demo data created: ${total} requests, 5 people.`);
    console.log(`Password for every demo account: ${DEMO_PASSWORD}`);
    for (const person of Object.values(PEOPLE)) {
      console.log(`  ${person.role.padEnd(10)} ${person.email}`);
    }
  } finally {
    await app.close();
  }
}

bootstrap().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
