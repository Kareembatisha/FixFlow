import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { API, envelope, errorEnvelope } from '../../../testing/test-utils';
import { ReportSummary } from '../../core/models/report.model';
import { Dashboard } from './dashboard';

const URL = `${API}/reports/summary`;

const STATUSES = [
  'new',
  'reviewed',
  'assigned',
  'in_progress',
  'pending_review',
  'completed',
  'cancelled',
] as const;

/** Builds a summary from a status -> count map; the total is their sum. */
function summary(
  counts: Partial<Record<(typeof STATUSES)[number], number>> = {},
  extra: Partial<ReportSummary> = {},
): ReportSummary {
  const byStatus = STATUSES.map((status) => ({ status, count: counts[status] ?? 0 }));
  return {
    range: { from: null, to: null },
    total: byStatus.reduce((sum, item) => sum + item.count, 0),
    byStatus,
    overdue: 0,
    avgCompletionHours: null,
    perTechnician: [],
    ...extra,
  };
}

const BUSY = summary(
  {
    new: 2,
    reviewed: 2,
    assigned: 2,
    in_progress: 2,
    pending_review: 2,
    completed: 2,
    cancelled: 2,
  },
  {
    overdue: 2,
    avgCompletionHours: 36.9,
    perTechnician: [
      { technicianId: 't-1', fullName: 'Nour Technician', completed: 5, active: 3 },
      { technicianId: 't-2', fullName: 'Omar Technician', completed: 1, active: 0 },
    ],
  },
);

/** A local calendar day as the page computes it. */
function day(offset = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

describe('Dashboard', () => {
  let fixture: ComponentFixture<Dashboard>;
  let el: HTMLElement;
  let ctrl: HttpTestingController;

  const $ = <T extends HTMLElement>(sel: string) => el.querySelector<T>(sel);
  const text = () => el.textContent ?? '';

  async function settle() {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  /** The one outstanding request, checked for its date parameters. */
  function request(from: string | null = null, to: string | null = null) {
    const req = ctrl.expectOne((r) => r.url === URL);
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('from')).toBe(from);
    expect(req.request.params.get('to')).toBe(to);
    return req;
  }

  async function open(data: ReportSummary = BUSY) {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    ctrl = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Dashboard);
    el = fixture.nativeElement;
    fixture.detectChanges();
    request().flush(envelope(data));
    await settle();
  }

  const card = (label: string) => {
    const found = Array.from(el.querySelectorAll('.card')).find(
      (c) => c.querySelector('.card-label')?.textContent === label,
    );
    return {
      value: found?.querySelector('.card-value')?.textContent?.trim(),
      hint: found?.querySelector('.card-hint')?.textContent?.trim(),
      el: found,
    };
  };
  const chip = (label: string) =>
    Array.from(el.querySelectorAll<HTMLButtonElement>('.chip-button')).find(
      (b) => b.textContent?.trim() === label,
    )!;
  const setDate = async (id: 'from' | 'to', value: string) => {
    const input = $<HTMLInputElement>(`#${id}`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('change'));
    await settle();
  };
  const refreshButton = () => $<HTMLButtonElement>('header button')!;

  afterEach(() => ctrl.verify());

  describe('loading', () => {
    it('asks for all time first and shows a loading message meanwhile', async () => {
      TestBed.configureTestingModule({
        providers: [provideHttpClient(), provideHttpClientTesting()],
      });
      ctrl = TestBed.inject(HttpTestingController);
      fixture = TestBed.createComponent(Dashboard);
      el = fixture.nativeElement;
      fixture.detectChanges();
      expect($('[role=status]')?.textContent).toContain('Loading the dashboard');
      request().flush(envelope(BUSY));
      await settle();
      expect($('[role=status]')).toBeNull();
      expect($('.cards')).not.toBeNull();
    });

    it('shows when the numbers were last updated', async () => {
      await open();
      expect($('.updated')?.textContent).toMatch(/Updated \d{2}:\d{2}/);
    });

    it('can retry after a failure', async () => {
      TestBed.configureTestingModule({
        providers: [provideHttpClient(), provideHttpClientTesting()],
      });
      ctrl = TestBed.inject(HttpTestingController);
      fixture = TestBed.createComponent(Dashboard);
      el = fixture.nativeElement;
      fixture.detectChanges();
      request().flush(errorEnvelope(500, 'Server down'), {
        status: 500,
        statusText: 'Server Error',
      });
      await settle();
      expect($('.alert-error')?.textContent).toContain('Something went wrong on our side');
      expect($('.cards')).toBeNull();

      $<HTMLButtonElement>('.alert-error button')!.click();
      request().flush(envelope(BUSY));
      await settle();
      expect($('.alert-error')).toBeNull();
      expect($('.cards')).not.toBeNull();
    });
  });

  describe('the numbers (S8-2)', () => {
    it('shows total, open, overdue, completed and the average time', async () => {
      await open();
      expect(card('Requests').value).toBe('14');
      expect(card('Open').value).toBe('10'); // 14 - 2 completed - 2 cancelled
      expect(card('Overdue').value).toBe('2');
      expect(card('Completed').value).toBe('2');
      expect(card('Average time to complete').value).toBe('36.9 h');
      expect(card('Average time to complete').hint).toBe('From request to approval');
    });

    it('highlights overdue only when there is some', async () => {
      await open();
      expect(card('Overdue').el?.classList).toContain('alert-card');

      fixture.destroy();
      TestBed.resetTestingModule();
      await open(summary({ new: 1 }));
      expect(card('Overdue').el?.classList).not.toContain('alert-card');
    });

    it('explains an empty average instead of showing a bare dash', async () => {
      await open(summary({ new: 3 }));
      expect(card('Average time to complete').value).toBe('—');
      expect(card('Average time to complete').hint).toBe('Nothing has been completed yet');
    });

    it('reads a very short average in words', async () => {
      await open(summary({ completed: 2 }, { avgCompletionHours: 0 }));
      expect(card('Average time to complete').value).toBe('Under 1 min');
    });
  });

  describe('requests by status', () => {
    it('lists every status in workflow order with its count and share', async () => {
      await open();
      const rows = Array.from(el.querySelectorAll('.bar-row')).map((r) =>
        r.textContent?.replace(/\s+/g, ' ').trim(),
      );
      expect(rows).toEqual([
        'New 2 (14%)',
        'Reviewed 2 (14%)',
        'Assigned 2 (14%)',
        'In Progress 2 (14%)',
        'Pending Review 2 (14%)',
        'Completed 2 (14%)',
        'Cancelled 2 (14%)',
      ]);
    });

    it('scales the bars to the biggest status; an empty status has no bar', async () => {
      await open(summary({ new: 2, completed: 8 }));
      const widths = Array.from(el.querySelectorAll<HTMLElement>('.bar-fill')).map(
        (b) => b.style.width,
      );
      expect(widths).toEqual(['25%', '0%', '0%', '0%', '0%', '100%', '0%']);
    });

    it('keeps a one-in-a-thousand status visible', async () => {
      await open(summary({ new: 1, completed: 1000 }));
      expect($<HTMLElement>('.bar-fill')!.style.width).toBe('2%');
    });

    it('hides the bars from screen readers; the numbers carry the meaning', async () => {
      await open();
      expect($('.bar-track')?.getAttribute('aria-hidden')).toBe('true');
    });
  });

  describe('technician performance', () => {
    it('shows each technician with completed and active jobs', async () => {
      await open();
      const rows = Array.from(el.querySelectorAll('tbody tr')).map((tr) =>
        Array.from(tr.children).map((c) => c.textContent?.trim()),
      );
      expect(rows).toEqual([
        ['Nour Technician', '5', '3'],
        ['Omar Technician', '1', '0'],
      ]);
      expect(text()).toContain('Active = assigned, in progress or waiting for review.');
    });

    it('has real table headers for screen readers', async () => {
      await open();
      const headers = Array.from(el.querySelectorAll('thead th')).map((th) => [
        th.textContent?.trim(),
        th.getAttribute('scope'),
      ]);
      expect(headers).toEqual([
        ['Technician', 'col'],
        ['Completed', 'col'],
        ['Active', 'col'],
      ]);
    });

    it('says so when there are no technicians', async () => {
      await open(summary({ new: 1 }));
      expect($('table')).toBeNull();
      expect(text()).toContain('There are no technicians yet.');
    });
  });

  describe('the period (S8-2)', () => {
    it('starts on All time', async () => {
      await open();
      expect(chip('All time').getAttribute('aria-pressed')).toBe('true');
      expect(chip('Last 7 days').getAttribute('aria-pressed')).toBe('false');
      expect($<HTMLInputElement>('#from')!.value).toBe('');
    });

    it('Last 7 days asks for today and the 6 days before', async () => {
      await open();
      chip('Last 7 days').click();
      request(day(-6), day(0)).flush(envelope(BUSY));
      await settle();
      expect(chip('Last 7 days').getAttribute('aria-pressed')).toBe('true');
      expect(chip('All time').getAttribute('aria-pressed')).toBe('false');
      expect($<HTMLInputElement>('#from')!.value).toBe(day(-6));
      expect($<HTMLInputElement>('#to')!.value).toBe(day(0));
    });

    it('Last 30 days asks for today and the 29 days before', async () => {
      await open();
      chip('Last 30 days').click();
      request(day(-29), day(0)).flush(envelope(BUSY));
    });

    it('All time clears the dates again', async () => {
      await open();
      chip('Last 30 days').click();
      request(day(-29), day(0)).flush(envelope(BUSY));
      await settle();
      chip('All time').click();
      request().flush(envelope(BUSY));
      await settle();
      expect($<HTMLInputElement>('#from')!.value).toBe('');
    });

    it('a picked date makes it a custom range and reloads', async () => {
      await open();
      await setDate('from', '2026-11-01');
      request('2026-11-01', null).flush(envelope(BUSY));
      await settle();
      expect(el.querySelectorAll('.chip-button[aria-pressed=true]')).toHaveLength(0);
      expect(text()).toContain('Created in this period');

      await setDate('to', '2026-11-30');
      request('2026-11-01', '2026-11-30').flush(envelope(BUSY));
    });

    it('does not ask the API when the start is after the end, and says why', async () => {
      await open();
      await setDate('from', '2026-12-10');
      request('2026-12-10', null).flush(envelope(BUSY));
      await settle();

      await setDate('to', '2026-12-01');
      ctrl.expectNone((r) => r.url === URL);
      expect($('#range-error')?.textContent).toContain('start date must not be after the end date');
      expect($('#range-error')?.getAttribute('role')).toBe('alert');
      expect($('#from')?.getAttribute('aria-invalid')).toBe('true');
      expect(refreshButton().disabled).toBe(true);

      await setDate('to', '2026-12-20');
      request('2026-12-10', '2026-12-20').flush(envelope(BUSY));
      await settle();
      expect($('#range-error')).toBeNull();
      expect(refreshButton().disabled).toBe(false);
    });

    it('accepts a single day as both ends', async () => {
      await open();
      await setDate('from', '2026-12-01');
      request('2026-12-01', null).flush(envelope(BUSY));
      await settle();
      await setDate('to', '2026-12-01');
      request('2026-12-01', '2026-12-01').flush(envelope(BUSY));
      await settle();
      expect($('#range-error')).toBeNull();
    });

    it('a newer choice cancels the answer still on its way', async () => {
      await open();
      chip('Last 7 days').click();
      const slow = request(day(-6), day(0));
      chip('Last 30 days').click();
      expect(slow.cancelled).toBe(true);
      request(day(-29), day(0)).flush(envelope(summary({ new: 5 })));
      await settle();
      expect(card('Requests').value).toBe('5');
    });
  });

  describe('refresh', () => {
    it('reloads the same period and keeps the old numbers visible meanwhile', async () => {
      await open();
      chip('Last 7 days').click();
      request(day(-6), day(0)).flush(envelope(BUSY));
      await settle();

      refreshButton().click();
      await settle();
      expect(refreshButton().textContent?.trim()).toBe('Refreshing…');
      expect(refreshButton().disabled).toBe(true);
      expect($('.content')?.classList).toContain('busy');
      expect(card('Requests').value).toBe('14');

      request(day(-6), day(0)).flush(envelope(summary({ new: 20 })));
      await settle();
      expect(refreshButton().textContent?.trim()).toBe('Refresh');
      expect(card('Requests').value).toBe('20');
    });

    it('keeps the last numbers on screen if a refresh fails', async () => {
      await open();
      refreshButton().click();
      request().flush(errorEnvelope(500, 'Server down'), {
        status: 500,
        statusText: 'Server Error',
      });
      await settle();
      expect($('.alert-error')?.textContent).toContain('Something went wrong on our side');
      expect(card('Requests').value).toBe('14');
    });
  });

  describe('an empty period', () => {
    it('says no requests exist yet when there is nothing at all', async () => {
      await open(summary());
      expect(text()).toContain('No requests were created so far.');
      expect($('.cards')).toBeNull();
      expect(text()).not.toContain('Show all time');
    });

    it('offers to go back to all time when a period is empty', async () => {
      await open();
      chip('Last 7 days').click();
      request(day(-6), day(0)).flush(envelope(summary()));
      await settle();
      expect(text()).toContain('No requests were created in the last 7 days.');

      Array.from(el.querySelectorAll<HTMLButtonElement>('.empty button'))
        .find((b) => b.textContent?.includes('Show all time'))!
        .click();
      request().flush(envelope(BUSY));
      await settle();
      expect($('.cards')).not.toBeNull();
      expect(chip('All time').getAttribute('aria-pressed')).toBe('true');
    });
  });
});
