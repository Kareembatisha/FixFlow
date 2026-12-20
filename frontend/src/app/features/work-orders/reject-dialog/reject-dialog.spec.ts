import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { API, envelope, errorEnvelope } from '../../../../testing/test-utils';
import { ToastService } from '../../../core/services/toast.service';
import { RejectDialog } from './reject-dialog';

const URL = `${API}/work-orders/w-1/reject`;

describe('RejectDialog', () => {
  let fixture: ComponentFixture<RejectDialog>;
  let el: HTMLElement;
  let ctrl: HttpTestingController;
  let toast: ToastService;
  let closed: boolean[];

  const submit = () => el.querySelector<HTMLButtonElement>('button[type=submit]')!;

  async function settle() {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function typeReason(value: string) {
    const field = el.querySelector<HTMLTextAreaElement>('#reject-reason')!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await settle();
  }

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    ctrl = TestBed.inject(HttpTestingController);
    toast = TestBed.inject(ToastService);
    closed = [];
    fixture = TestBed.createComponent(RejectDialog);
    fixture.componentRef.setInput('workOrderId', 'w-1');
    fixture.componentRef.setInput('requestCode', 'SR-0001');
    fixture.componentInstance.closed.subscribe((v) => closed.push(v));
    el = fixture.nativeElement;
    fixture.detectChanges();
    await settle();
  });

  afterEach(() => ctrl.verify());

  it('cannot be sent without a reason', async () => {
    expect(submit().disabled).toBe(true);
    await typeReason('    ');
    expect(submit().disabled).toBe(true);
    ctrl.expectNone(URL);
  });

  it('sends the trimmed reason, confirms and tells the page to reload', async () => {
    await typeReason('  Photo of the new joint is missing  ');
    submit().click();
    const req = ctrl.expectOne(URL);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ reason: 'Photo of the new joint is missing' });
    req.flush(envelope({ serviceRequest: { id: 'r-1', status: 'in_progress' }, workOrder: {} }));
    await settle();

    expect(toast.toasts()[0]).toMatchObject({ kind: 'success' });
    expect(toast.toasts()[0].message).toContain('SR-0001');
    expect(closed).toEqual([true]);
  });

  it('stays open with the backend message on a validation error', async () => {
    await typeReason('x');
    submit().click();
    ctrl.expectOne(URL).flush(errorEnvelope(400, 'Validation failed', ['reason is too long']), {
      status: 400,
      statusText: 'Bad Request',
    });
    await settle();

    expect(el.querySelector('.alert-error')?.textContent).toContain('Validation failed');
    expect(el.querySelector('.alert-error')?.textContent).toContain('reason is too long');
    expect(closed).toEqual([]);
  });

  it('closes and asks for a reload when the job already moved on', async () => {
    await typeReason('Not good');
    submit().click();
    ctrl
      .expectOne(URL)
      .flush(errorEnvelope(400, 'Cannot change request status from completed to in_progress'), {
        status: 400,
        statusText: 'Bad Request',
      });
    await settle();

    expect(toast.toasts()[0]).toMatchObject({ kind: 'error' });
    expect(closed).toEqual([true]);
  });

  it('closes without changes when the supervisor backs out', async () => {
    el.querySelector<HTMLButtonElement>('button.btn-outline')!.click();
    expect(closed).toEqual([false]);
    ctrl.expectNone(URL);
  });
});
