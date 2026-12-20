import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { API, envelope, errorEnvelope } from '../../../../testing/test-utils';
import { MyJobs } from './my-jobs';

const job = (n: number, over: object = {}) => ({
  id: `w-${n}`,
  serviceRequestId: `r-${n}`,
  technicianId: 't-1',
  scheduledAt: '2030-01-01T10:00:00.000Z',
  startedAt: null,
  submittedAt: null,
  completedAt: null,
  summary: null,
  serviceRequest: {
    id: `r-${n}`,
    code: `SR-000${n}`,
    title: `Leaking pipe ${n}`,
    description: 'Water',
    address: `${n} Nile St`,
    contactPhone: '01000000000',
    status: 'assigned',
    priority: 'high',
    serviceTypeId: 'st-1',
    preferredDate: null,
    serviceType: { id: 'st-1', name: 'Plumbing' },
  },
  ...over,
});

const page = (items: object[], total = items.length, pageNo = 1) => ({
  ...envelope(items),
  meta: { page: pageNo, limit: 10, total, totalPages: Math.max(1, Math.ceil(total / 10)) },
});

describe('MyJobs', () => {
  let fixture: ComponentFixture<MyJobs>;
  let el: HTMLElement;
  let ctrl: HttpTestingController;

  const $ = <T extends HTMLElement>(sel: string) => el.querySelector<T>(sel);
  const call = () => ctrl.expectOne((r) => r.url === `${API}/work-orders/my`);

  async function settle() {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MyJobs],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    ctrl = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(MyJobs);
    el = fixture.nativeElement;
    fixture.detectChanges();
  });

  afterEach(() => ctrl.verify());

  it('shows a loading state, then one card per job with what a technician needs', async () => {
    expect($('.state')?.textContent).toContain('Loading');
    const req = call();
    expect(req.request.params.get('page')).toBe('1');
    expect(req.request.params.get('limit')).toBe('10');
    req.flush(page([job(1), job(2)]));
    await settle();

    const cards = el.querySelectorAll('li.card');
    expect(cards).toHaveLength(2);
    const first = cards[0].textContent!;
    expect(first).toContain('SR-0001');
    expect(first).toContain('Leaking pipe 1');
    expect(first).toContain('Plumbing');
    expect(first).toContain('1 Nile St');
    expect(first).toContain('Assigned');
    expect(first).toContain('High');
    expect(first).toMatch(/2030/); // the appointment
  });

  it('opens a job from its title (the whole card is the tap target)', async () => {
    call().flush(page([job(1)]));
    await settle();
    expect($('li.card a.open')?.getAttribute('href')).toBe('/work-orders/w-1');
  });

  it('says so when a job has no appointment', async () => {
    call().flush(page([job(1, { scheduledAt: null })]));
    await settle();
    expect($('li.card')?.textContent).toContain('Not scheduled');
  });

  it('explains an empty list', async () => {
    call().flush(page([]));
    await settle();
    expect($('.state')?.textContent).toMatch(/no jobs yet/i);
    expect($('li.card')).toBeNull();
  });

  it('filters by status on the server and can clear the filter', async () => {
    call().flush(page([job(1)]));
    await settle();

    const select = $<HTMLSelectElement>('#job-status')!;
    select.value = 'in_progress';
    select.dispatchEvent(new Event('change'));
    const filtered = call();
    expect(filtered.request.params.get('status')).toBe('in_progress');
    expect(filtered.request.params.get('page')).toBe('1');
    filtered.flush(page([]));
    await settle();

    expect($('.state')?.textContent).toMatch(/no jobs match/i);
    $<HTMLButtonElement>('.state button')!.click();
    const cleared = call();
    expect(cleared.request.params.has('status')).toBe(false);
    cleared.flush(page([job(1)]));
    await settle();
    expect(el.querySelectorAll('li.card')).toHaveLength(1);
  });

  it('pages through the jobs', async () => {
    call().flush(page([job(1)], 12, 1));
    await settle();
    expect($('.pager')?.textContent).toContain('Page 1 of 2');
    expect($<HTMLButtonElement>('.pager button:first-child')!.disabled).toBe(true);

    $<HTMLButtonElement>('.pager button:last-child')!.click();
    const next = call();
    expect(next.request.params.get('page')).toBe('2');
    next.flush(page([job(11)], 12, 2));
    await settle();
    expect($('.pager')?.textContent).toContain('Page 2 of 2');
    expect($<HTMLButtonElement>('.pager button:last-child')!.disabled).toBe(true);
  });

  it('hides the pager when everything fits on one page', async () => {
    call().flush(page([job(1)]));
    await settle();
    expect($('.pager')).toBeNull();
  });

  it('shows the backend message with a retry when loading fails', async () => {
    call().flush(errorEnvelope(500, 'Server down'), { status: 500, statusText: 'Server Error' });
    await settle();
    expect($('.alert-error')?.textContent).toMatch(/something went wrong on our side/i);

    $<HTMLButtonElement>('.alert-error button')!.click();
    call().flush(page([job(1)]));
    await settle();
    expect(el.querySelectorAll('li.card')).toHaveLength(1);
  });
});
