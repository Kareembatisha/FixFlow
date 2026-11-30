import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { API, envelope, errorEnvelope } from '../../../../testing/test-utils';
import { RequestStatus } from '../../../core/models/service-request.model';
import { UserRole } from '../../../core/models/user.model';
import { WorkOrder } from '../../../core/models/work-order.model';
import { AuthService } from '../../../core/services/auth.service';
import { ToastService } from '../../../core/services/toast.service';
import { WorkOrderDetails } from './work-order-details';

const URL = `${API}/work-orders/w-1`;

const job = (status: RequestStatus, over: Partial<WorkOrder> = {}): WorkOrder => ({
  id: 'w-1',
  serviceRequestId: 'r-1',
  technicianId: 't-1',
  scheduledAt: '2030-01-01T10:00:00.000Z',
  startedAt: status === 'assigned' ? null : '2030-01-01T10:05:00.000Z',
  submittedAt: null,
  completedAt: null,
  summary: null,
  serviceRequest: {
    id: 'r-1',
    code: 'SR-0001',
    title: 'Leaking pipe',
    description: 'Water under the sink',
    address: '1 Nile St',
    contactPhone: '010 0000-0000',
    status,
    priority: 'high',
    serviceTypeId: 'st-1',
    preferredDate: null,
    serviceType: { id: 'st-1', name: 'Plumbing' },
    customer: { id: 'c-1', fullName: 'Carl Customer', email: 'c@x.com', phone: null },
  },
  technician: { id: 't-1', fullName: 'Omar Tech', phone: null },
  logs: [],
  ...over,
});

const log = (id: string, note: string) => ({
  id,
  workOrderId: 'w-1',
  note,
  createdAt: '2030-01-01T11:00:00.000Z',
  author: { id: 't-1', fullName: 'Omar Tech', role: 'technician' },
});

describe('WorkOrderDetails', () => {
  let fixture: ComponentFixture<WorkOrderDetails>;
  let el: HTMLElement;
  let ctrl: HttpTestingController;
  let toast: ToastService;

  const $ = <T extends HTMLElement>(sel: string) => el.querySelector<T>(sel);
  const text = () => el.textContent ?? '';

  async function settle() {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function load(role: UserRole, workOrder: WorkOrder) {
    TestBed.configureTestingModule({
      imports: [WorkOrderDetails],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { role: signal(role) } },
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: 'w-1' })) } },
      ],
    });
    ctrl = TestBed.inject(HttpTestingController);
    toast = TestBed.inject(ToastService);
    fixture = TestBed.createComponent(WorkOrderDetails);
    el = fixture.nativeElement;
    fixture.detectChanges();
    ctrl.expectOne(URL).flush(envelope(workOrder));
    await settle();
  }

  const reload = async (workOrder: WorkOrder) => {
    ctrl.expectOne(URL).flush(envelope(workOrder));
    await settle();
  };

  function type(selector: string, value: string) {
    const field = $<HTMLTextAreaElement>(selector)!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  afterEach(() => ctrl.verify());

  describe('the job information', () => {
    it('shows the job, the request and a tappable phone number', async () => {
      await load('technician', job('assigned'));
      expect($('h1')?.textContent).toBe('SR-0001');
      expect($('app-status-badge')?.textContent).toContain('Assigned');
      expect(text()).toContain('Leaking pipe');
      expect(text()).toContain('Plumbing');
      expect(text()).toContain('1 Nile St');
      expect(text()).toContain('Water under the sink');
      expect(text()).toContain('Carl Customer');
      expect($('a.tel')?.getAttribute('href')).toBe('tel:01000000000');
      expect($('a.back')?.getAttribute('href')).toBe('/my-jobs');
    });

    it('says when there is no appointment', async () => {
      await load('technician', job('assigned', { scheduledAt: null }));
      expect(text()).toContain('Not scheduled');
    });
  });

  describe('Assigned: start the job (S6-2)', () => {
    it('offers Start, and hides the notes and summary forms until the job is started', async () => {
      await load('technician', job('assigned'));
      expect($('.start button')?.textContent).toContain('Start job');
      expect($('#note')).toBeNull();
      expect($('#summary')).toBeNull();
      expect(text()).toContain('Start the job to add notes');
    });

    it('starts the job, then shows the forms and removes the Start button', async () => {
      await load('technician', job('assigned'));
      $<HTMLButtonElement>('.start button')!.click();
      const req = ctrl.expectOne(`${URL}/start`);
      expect(req.request.method).toBe('PATCH');
      req.flush(envelope({ serviceRequest: { id: 'r-1', status: 'in_progress' }, workOrder: {} }));
      await reload(job('in_progress'));

      expect($('app-status-badge')?.textContent).toContain('In Progress');
      expect($('.start')).toBeNull();
      expect($('#note')).not.toBeNull();
      expect($('#summary')).not.toBeNull();
      expect(toast.toasts()[0]).toMatchObject({ kind: 'success' });
    });

    it('explains and reloads when the job was already started elsewhere', async () => {
      await load('technician', job('assigned'));
      $<HTMLButtonElement>('.start button')!.click();
      ctrl
        .expectOne(`${URL}/start`)
        .flush(errorEnvelope(400, 'Cannot change request status from in_progress to in_progress'), {
          status: 400,
          statusText: 'Bad Request',
        });
      expect(toast.toasts()[0]).toMatchObject({ kind: 'error' });
      await reload(job('in_progress'));
      expect($('.start')).toBeNull();
    });
  });

  describe('In Progress: notes (S6-6)', () => {
    it('shows an added note at once, newest first, and clears the box', async () => {
      await load(
        'technician',
        job('in_progress', { logs: [log('l-1', 'Found a corroded joint')] }),
      );
      expect(el.querySelectorAll('.log')).toHaveLength(1);

      type('#note', '  Replaced the joint  ');
      $<HTMLButtonElement>('.note-form button[type=submit]')!.click();
      const req = ctrl.expectOne(`${URL}/logs`);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ note: 'Replaced the joint' });
      req.flush(envelope(log('l-2', 'Replaced the joint'), 201));
      await settle();

      // No reload was needed: afterEach(ctrl.verify) proves no other request went out.
      const notes = Array.from(el.querySelectorAll('.log-note')).map((n) => n.textContent);
      expect(notes).toEqual(['Replaced the joint', 'Found a corroded joint']);
      expect($<HTMLTextAreaElement>('#note')!.value).toBe('');
      expect($('.log-meta')?.textContent).toContain('Omar Tech');
      expect($('[role=status].visually-hidden')?.textContent).toContain('Note added');
    });

    it('does not send an empty note', async () => {
      await load('technician', job('in_progress'));
      type('#note', '   ');
      $<HTMLButtonElement>('.note-form button[type=submit]')!.click();
      fixture.detectChanges();
      expect($('#note-error')?.textContent).toMatch(/write the note/i);
      ctrl.expectNone(`${URL}/logs`);
    });

    it('keeps the text and shows the backend message when saving fails', async () => {
      await load('technician', job('in_progress'));
      type('#note', 'Tightened the valve');
      $<HTMLButtonElement>('.note-form button[type=submit]')!.click();
      ctrl
        .expectOne(`${URL}/logs`)
        .flush(errorEnvelope(500, 'Server down'), { status: 500, statusText: 'Server Error' });
      await settle();

      expect($<HTMLTextAreaElement>('#note')!.value).toBe('Tightened the valve');
      expect($('.note-form .alert-error')?.textContent).toContain('Server down');
      expect(toast.toasts()[0]).toMatchObject({ kind: 'error', message: 'Server down' });
    });

    it('reloads when the job is no longer In Progress', async () => {
      await load('technician', job('in_progress'));
      type('#note', 'Late note');
      $<HTMLButtonElement>('.note-form button[type=submit]')!.click();
      ctrl
        .expectOne(`${URL}/logs`)
        .flush(errorEnvelope(400, 'Notes can only be added while the job is in progress'), {
          status: 400,
          statusText: 'Bad Request',
        });
      await reload(job('pending_review', { summary: 'Done' }));
      expect($('#note')).toBeNull();
    });
  });

  describe('In Progress: summary and submit (S6-7)', () => {
    it('refuses to submit without a summary', async () => {
      await load('technician', job('in_progress'));
      $<HTMLButtonElement>('.summary-form button[type=submit]')!.click();
      fixture.detectChanges();

      expect($('#summary-error')?.textContent).toMatch(/write what was done/i);
      expect($('app-modal')).toBeNull();
      ctrl.expectNone(`${URL}/submit-review`);

      type('#summary', '    ');
      $<HTMLButtonElement>('.summary-form button[type=submit]')!.click();
      fixture.detectChanges();
      expect($('app-modal')).toBeNull();
    });

    it('asks for confirmation and sends nothing if the technician keeps working', async () => {
      await load('technician', job('in_progress'));
      type('#summary', 'Pipe fixed');
      $<HTMLButtonElement>('.summary-form button[type=submit]')!.click();
      await settle();
      expect($('app-modal')?.textContent).toContain('Send for review?');

      $<HTMLButtonElement>('app-modal button.btn-outline')!.click();
      await settle();
      expect($('app-modal')).toBeNull();
      expect($('#summary')).not.toBeNull();
    });

    it('submits: the status changes and the Submit button and forms disappear', async () => {
      await load(
        'technician',
        job('in_progress', { logs: [log('l-1', 'Found a corroded joint')] }),
      );
      type('#summary', '  Pipe fixed and tested  ');
      $<HTMLButtonElement>('.summary-form button[type=submit]')!.click();
      await settle();

      $<HTMLButtonElement>('app-modal button.btn-primary')!.click();
      const req = ctrl.expectOne(`${URL}/submit-review`);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ summary: 'Pipe fixed and tested' });
      req.flush(
        envelope({ serviceRequest: { id: 'r-1', status: 'pending_review' }, workOrder: {} }),
      );
      await reload(
        job('pending_review', {
          summary: 'Pipe fixed and tested',
          submittedAt: '2030-01-01T12:00:00.000Z',
          logs: [log('l-1', 'Found a corroded joint')],
        }),
      );

      expect($('app-modal')).toBeNull();
      expect($('app-status-badge')?.textContent).toContain('Pending Review');
      expect(text()).not.toContain('Submit for review');
      expect($('#summary')).toBeNull();
      expect($('#note')).toBeNull();
      expect(text()).toContain('Pipe fixed and tested'); // read-only summary
      expect(text()).toContain('Sent for review');
      expect(el.querySelectorAll('.log')).toHaveLength(1); // notes stay visible
      expect(toast.toasts()[0]).toMatchObject({ kind: 'success' });
    });

    it('keeps the confirmation open with the backend message on a validation error', async () => {
      await load('technician', job('in_progress'));
      type('#summary', 'x');
      $<HTMLButtonElement>('.summary-form button[type=submit]')!.click();
      await settle();
      $<HTMLButtonElement>('app-modal button.btn-primary')!.click();
      ctrl
        .expectOne(`${URL}/submit-review`)
        .flush(errorEnvelope(400, 'Validation failed', ['summary is too long']), {
          status: 400,
          statusText: 'Bad Request',
        });
      await settle();

      expect($('app-modal .alert-error')?.textContent).toContain('Validation failed');
      expect(toast.toasts()[0]).toMatchObject({ kind: 'error', details: ['summary is too long'] });
    });

    it('closes the confirmation and reloads when the job already moved on', async () => {
      await load('technician', job('in_progress'));
      type('#summary', 'Pipe fixed');
      $<HTMLButtonElement>('.summary-form button[type=submit]')!.click();
      await settle();
      $<HTMLButtonElement>('app-modal button.btn-primary')!.click();
      ctrl
        .expectOne(`${URL}/submit-review`)
        .flush(errorEnvelope(404, 'Work order not found'), {
          status: 404,
          statusText: 'Not Found',
        });
      await reload(job('pending_review', { summary: 'Pipe fixed' }));
      expect($('app-modal')).toBeNull();
      expect($('#summary')).toBeNull();
    });
  });

  describe('after submission', () => {
    it.each<RequestStatus>(['pending_review', 'completed'])(
      'a technician gets no action buttons on a %s job',
      async (status) => {
        await load('technician', job(status, { summary: 'All done', logs: [log('l-1', 'Note')] }));
        expect($('.start')).toBeNull();
        expect($('form')).toBeNull();
        expect(text()).toContain('All done');
      },
    );
  });

  describe('supervisors and admins', () => {
    it.each<UserRole>(['supervisor', 'admin'])('%s can look but not work', async (role) => {
      await load(role, job('in_progress', { logs: [log('l-1', 'Found a corroded joint')] }));
      expect($('.start')).toBeNull();
      expect($('form')).toBeNull();
      expect(text()).toContain('Found a corroded joint');
      expect(text()).toContain('Omar Tech');
      expect($('a.back')?.getAttribute('href')).toBe('/requests');
      expect(el.querySelector('a.link')?.getAttribute('href')).toBe('/requests/r-1');
    });
  });

  describe('loading problems', () => {
    async function loadWith(status: number, message: string) {
      TestBed.configureTestingModule({
        imports: [WorkOrderDetails],
        providers: [
          provideRouter([]),
          provideHttpClient(),
          provideHttpClientTesting(),
          { provide: AuthService, useValue: { role: signal('technician') } },
          { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: 'w-1' })) } },
        ],
      });
      ctrl = TestBed.inject(HttpTestingController);
      fixture = TestBed.createComponent(WorkOrderDetails);
      el = fixture.nativeElement;
      fixture.detectChanges();
      expect($('.state')?.textContent).toContain('Loading');
      ctrl.expectOne(URL).flush(errorEnvelope(status, message), { status, statusText: 'Error' });
      await settle();
    }

    it.each([404, 400])('says "not found" for a job that is not yours (%s)', async (status) => {
      await loadWith(status, 'Work order not found');
      expect($('h1')?.textContent).toBe('Job not found');
      expect(text()).not.toContain('Start job');
    });

    it('offers a retry on other errors', async () => {
      await loadWith(500, 'Server down');
      expect($('.alert-error')?.textContent).toContain('Server down');
      $<HTMLButtonElement>('.alert-error button')!.click();
      await reload(job('assigned'));
      expect($('h1')?.textContent).toBe('SR-0001');
    });
  });
});
