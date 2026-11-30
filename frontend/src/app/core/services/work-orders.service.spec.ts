import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { API, envelope, errorEnvelope } from '../../../testing/test-utils';
import { WorkOrdersService } from './work-orders.service';

describe('WorkOrdersService', () => {
  let service: WorkOrdersService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(WorkOrdersService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('my() sends only the filters that are set and returns the page with its meta', () => {
    let page: unknown;
    service.my({ page: 2, limit: 10, status: 'in_progress' }).subscribe((r) => (page = r));
    const req = http.expectOne((r) => r.url === `${API}/work-orders/my`);
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('page')).toBe('2');
    expect(req.request.params.get('limit')).toBe('10');
    expect(req.request.params.get('status')).toBe('in_progress');
    req.flush({
      ...envelope([{ id: 'w-1' }]),
      meta: { page: 2, limit: 10, total: 11, totalPages: 2 },
    });
    expect(page).toMatchObject({ items: [{ id: 'w-1' }], meta: { total: 11, totalPages: 2 } });
  });

  it('my() leaves out empty filters', () => {
    service.my({}).subscribe();
    const req = http.expectOne((r) => r.url === `${API}/work-orders/my`);
    expect(req.request.params.keys()).toEqual([]);
    req.flush({ ...envelope([]), meta: { page: 1, limit: 10, total: 0, totalPages: 0 } });
  });

  it('getById() reads one job', () => {
    let job: unknown;
    service.getById('w-1').subscribe((r) => (job = r));
    const req = http.expectOne(`${API}/work-orders/w-1`);
    expect(req.request.method).toBe('GET');
    req.flush(envelope({ id: 'w-1', logs: [] }));
    expect(job).toEqual({ id: 'w-1', logs: [] });
  });

  it('start() PATCHes /start', () => {
    service.start('w-1').subscribe();
    const req = http.expectOne(`${API}/work-orders/w-1/start`);
    expect(req.request.method).toBe('PATCH');
    req.flush(envelope({ serviceRequest: { id: 'r-1', status: 'in_progress' }, workOrder: {} }));
  });

  it('addLog() POSTs only the note and returns the saved note', () => {
    let log: unknown;
    service.addLog('w-1', 'Replaced the joint').subscribe((r) => (log = r));
    const req = http.expectOne(`${API}/work-orders/w-1/logs`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ note: 'Replaced the joint' });
    req.flush(envelope({ id: 'l-1', note: 'Replaced the joint' }, 201));
    expect(log).toEqual({ id: 'l-1', note: 'Replaced the joint' });
  });

  it('submitReview() POSTs the summary', () => {
    service.submitReview('w-1', 'All done').subscribe();
    const req = http.expectOne(`${API}/work-orders/w-1/submit-review`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ summary: 'All done' });
    req.flush(envelope({ serviceRequest: { id: 'r-1', status: 'pending_review' }, workOrder: {} }));
  });

  it('keeps the backend message when an action is refused', () => {
    let message = '';
    service.addLog('w-1', 'x').subscribe({ error: (e) => (message = e.error.message) });
    http
      .expectOne(`${API}/work-orders/w-1/logs`)
      .flush(errorEnvelope(400, 'Notes can only be added while the job is in progress'), {
        status: 400,
        statusText: 'Bad Request',
      });
    expect(message).toContain('only be added while the job is in progress');
  });
});
