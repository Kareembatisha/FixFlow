# FixFlow

**Maintenance and field-service management: from a customer's request to an approved, documented job.**

A full-stack app built with **Angular**, **NestJS** and **PostgreSQL**. It replaces phone calls and
WhatsApp threads with one tracked workflow: customers ask, supervisors review and assign,
technicians do the job and document it with notes and photos, and supervisors approve the result.

> Demo video / GIF: _add it here (customer creates -> supervisor assigns -> technician works -> supervisor approves)_

## The problem

A maintenance company (AC, electrical, plumbing) receives requests all day. Without one system,
requests get lost, nobody knows which technician is free, the customer cannot see where their
request is, there is no record of the work done, and management cannot measure anything.

## Roles

| Role | What they can do |
| --- | --- |
| **Customer** | Registers by themselves. Creates requests, follows only their own requests, cancels while a request is still New. |
| **Supervisor** | Sees all requests. Reviews and sets priority, assigns or reassigns a technician, approves or rejects finished work, cancels (with a reason), sees the dashboard. |
| **Technician** | Sees only the jobs assigned to them. Starts a job, adds notes, uploads before/after photos, sends the job for review. |
| **Admin** | Everything a supervisor can do, plus creating staff accounts and managing service types. The first admin comes from a seed. |

## The workflow

```
New -> Reviewed -> Assigned -> In Progress -> Pending Review -> Completed
 |         |           |            |               |
 |         |           |            |               +-- reject (reason) --> In Progress
 +---------+-----------+------------+--> Cancelled (reason required)
```

Completed and Cancelled are final. Every change is stored in `status_history` (who, when, why) and
shown as a Timeline in the app. There is **no endpoint that accepts a status directly**: every move
goes through one `WorkflowService.changeStatus`, which checks the transition table, the role, the
ownership and the required reason, inside a database transaction with a row lock.

## Features

- JWT authentication, bcrypt password hashing, role-based access on every endpoint (guards) and
  ownership checks in the services (a customer cannot read another customer's request; a technician
  cannot touch another technician's job).
- Request lifecycle with priorities, assignment, reassignment, cancel and reject with reasons.
- Job notes and **photo upload** that checks the real file bytes (not just the extension or
  `Content-Type`), limits type and size (JPEG, PNG, WebP, 5 MB), stores files under a UUID name and
  serves them only to people allowed to see that job.
- **Dashboard and report** for supervisors/admins: requests by status, overdue, average completion
  time, technician performance, with a date filter.
- Lists with pagination and filters, Swagger documentation, validated input (DTOs) and one error
  format for the whole API.

### Left out of the MVP on purpose

Maps, online payment, smart scheduling, a separate mobile app, multiple branches/companies, spare
parts, e-mail notifications. They can be added on top of the working workflow.

## Tech stack

| Part | Technology |
| --- | --- |
| Frontend | Angular (standalone components, signals), Vitest |
| Backend | NestJS, TypeORM, class-validator, Passport JWT, Multer |
| Database | PostgreSQL (schema managed by TypeORM migrations) |
| API docs | Swagger (OpenAPI) at `/api/docs` |
| Tests | Jest + Supertest (backend), Vitest (frontend) |

```
Browser (Angular SPA) --HTTP/JSON + JWT--> NestJS API --TypeORM--> PostgreSQL
                                              |
                                              +--> uploads/ (job photos)
```

Backend modules: `auth`, `users`, `service-types`, `service-requests`, `workflow`, `work-orders`,
`attachments`, `reports`. The database diagram is in [docs/ERD.md](docs/ERD.md).

## Run it locally

You need Node.js 22+ and PostgreSQL.

```bash
# 1. Database
createdb -U postgres fixflow

# 2. Backend
cd backend
npm install
cp .env.example .env          # then set DB_PASSWORD, JWT_SECRET (32+ chars), ADMIN_PASSWORD (12+ chars)
npm run migration:run         # creates all tables
npm run seed:admin            # first admin from the ADMIN_* variables
npm run seed:service-types    # AC, electrical, plumbing...
npm run seed:demo             # optional: demo people and 14 requests in every state
npm run start:dev             # http://localhost:3000/api   (Swagger: /api/docs)

# 3. Frontend (new terminal)
cd frontend
npm install
npm start                     # http://localhost:4200
```

### Demo accounts

After `npm run seed:demo` (not available in production). All demo accounts share one password,
printed by the seed (default `Demo#Pass12345`, change it with `DEMO_PASSWORD`).

| Role | Email |
| --- | --- |
| Admin | the `ADMIN_EMAIL` from your `.env` |
| Supervisor | `demo.supervisor@fixflow.demo` |
| Technician | `demo.omar@fixflow.demo`, `demo.nour@fixflow.demo` |
| Customer | `demo.karim@fixflow.demo`, `demo.laila@fixflow.demo` |

## Tests

```bash
cd backend
npm test            # unit + validation + authorization tests (no database needed)
npm run test:e2e    # full journey through the real API on a PostgreSQL database

cd ../frontend
npm test            # component and service tests
```

- **Unit:** every `(from, to)` pair of the workflow for every role, required reasons, ownership
  rules, file-type detection, report maths.
- **Validation:** bad input to each DTO returns 400 (and fields such as `role` cannot be injected).
- **Authorization:** the real JWT strategy and guards are run against every protected route for
  each of the four roles (401 without/with a bad token, 403 for the wrong role).
- **E2E:** register -> create -> review -> assign -> start -> note and photo -> submit -> reject ->
  fix -> approve -> timeline, plus visibility and cancel rules.

The E2E suite needs its **own empty database whose name ends in `_test`** (it refuses to run on
anything else, so it cannot touch your development data):

```bash
createdb -U postgres fixflow_test
cp backend/.env.test.example backend/.env.test    # set DB_PASSWORD
```

## Engineering decisions

- **Separate `ServiceRequest` and `WorkOrder`.** The request is what the customer asked for; the
  work order is what a technician did. They have different owners, timestamps and rules.
- **One central workflow.** All status changes go through a single service and a single transition
  table, so no screen or endpoint can skip a step, and the history cannot be forgotten.
- **Transactions and row locks** around assign / start / submit / approve / reject, so two people
  acting on the same request at once cannot both succeed, and a failure half-way leaves no
  work order or history row behind.
- **The server decides permissions.** Hiding a button in Angular is only convenience; the API
  checks the token, the role, the ownership and the transition on every call. The role is read
  from the database, not trusted from the token.
- **Uploads are treated as hostile.** Type is detected from the file's bytes, size is capped, the
  stored name is a UUID, and files are served through an authorized endpoint with `nosniff`.
- **Migrations instead of `synchronize`**, so a production database is built reproducibly.

## Project layout

```
backend/    NestJS API (src/modules/*, src/database/migrations, seeds, test/)
frontend/   Angular app (src/app/core, features, shared, layout)
docs/       ERD and deployment notes
```

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for putting it online.
