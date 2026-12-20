import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { API, envelope } from '../../../testing/test-utils';
import { ReportsService } from './reports.service';

describe('ReportsService', () => {
  let service: ReportsService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(ReportsService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('asks for all time when no range is given', () => {
    let result: unknown;
    service.getSummary().subscribe((r) => (result = r));
    const req = http.expectOne(`${API}/reports/summary`);
    expect(req.request.method).toBe('GET');
    expect(req.request.params.keys()).toEqual([]);
    req.flush(envelope({ total: 3 }));
    expect(result).toEqual({ total: 3 });
  });

  it('sends the range as from and to', () => {
    service.getSummary({ from: '2026-12-01', to: '2026-12-31' }).subscribe();
    const req = http.expectOne((r) => r.url === `${API}/reports/summary`);
    expect(req.request.params.get('from')).toBe('2026-12-01');
    expect(req.request.params.get('to')).toBe('2026-12-31');
    req.flush(envelope({}));
  });

  it('leaves out a side that is blank', () => {
    service.getSummary({ from: '', to: '2026-12-31' }).subscribe();
    const req = http.expectOne((r) => r.url === `${API}/reports/summary`);
    expect(req.request.params.has('from')).toBe(false);
    expect(req.request.params.get('to')).toBe('2026-12-31');
    req.flush(envelope({}));
  });
});
