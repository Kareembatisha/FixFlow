# FixFlow - CV, LinkedIn and interview notes

## Line for the CV

**FixFlow** - Full-stack field-service management system (Angular, NestJS, PostgreSQL, TypeORM).
Role-based access (JWT + guards + ownership checks), a request workflow with enforced transitions,
transactions and a full audit timeline, secure photo upload, supervisor dashboard and reports,
and unit, authorization and end-to-end tests with CI.

Links to add: GitHub repository - live demo - Swagger (local) - 2-minute video.

## Short LinkedIn description

Built FixFlow, a maintenance-management app where customers submit requests, supervisors assign
technicians, technicians document the work with notes and photos, and supervisors approve it.
The backend enforces the workflow (state machine, roles, ownership, transactions) and records who
changed what and why. Stack: Angular, NestJS, PostgreSQL, TypeORM, Jest, Supertest.

## The 3-minute explanation

1. **Problem:** maintenance requests arrive by phone/WhatsApp, get lost, and nobody can see their status.
2. **Roles:** customer, supervisor, technician, admin.
3. **Workflow:** New -> Reviewed -> Assigned -> In Progress -> Pending Review -> Completed (or Cancelled);
   a rejected job goes back to In Progress with a reason.
4. **One engineering decision:** all status changes go through a single `WorkflowService.changeStatus`
   (transition table + role + ownership + reason, inside a transaction with a row lock), so no
   endpoint can skip a step, and every change writes a history row.

## Likely questions - where the answer is in the code

| Question | Answer and where to point |
| --- | --- |
| How do you stop a user from doing something they should not? | Four layers: `JwtAuthGuard` (signed in), `RolesGuard` (role), service checks (ownership: technician must be assigned, customer owns the request), `WorkflowService` (transition allowed). The role is loaded from the database in `JwtStrategy.validate`, so a stale or forged token role is useless. Test: `src/common/authorization.spec.ts`. |
| Why no endpoint that takes a `status`? | A client-supplied status would let anyone skip steps. Each action (`review`, `assign`, `start`, `submit-review`, `approve`, `reject`, `cancel`) maps to exactly one allowed transition. |
| When do you use a transaction? | assign, start, submit, approve, reject: they change the request, the work order and the history together. If one fails, none is saved. |
| Two supervisors approve the same job at once? | `changeStatus` reloads the request with a `pessimistic_write` lock; the second one sees `completed` and gets a 400. |
| How is file upload protected? | Type is detected from the real bytes, 5 MB limit, UUID file name on disk, authorized download endpoint, `nosniff` header, uploads only while the job is In Progress. Tests: `attachments.service.spec.ts`, `detect-image-type.spec.ts`, E2E. |
| What if there were a million requests? | Pagination everywhere, indexes on `(status, createdAt)`, `customerId`, `priority`, `createdAt`, `technicianId`; report queries are aggregates, not row loops. |
| How did you test it? | Unit tests for every workflow pair and role, DTO validation tests, authorization tests over every route for all four roles, and an E2E journey on a separate PostgreSQL database built from the migrations. |
| What did you leave out, and why? | Maps, payments, notifications, mobile app, multi-company: not needed to prove the core workflow; they sit on top of it. |
| What would you improve next? | Move photos to cloud storage, add e-mail notifications, optimistic locking on edits, rate limiting on login. |
