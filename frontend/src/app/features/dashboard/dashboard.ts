import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { catchError, map, of, Subject, switchMap } from 'rxjs';

import { REQUEST_STATUS_LABELS } from '../../core/config/request-labels.config';
import { ReportQuery, ReportSummary } from '../../core/models/report.model';
import { ReportsService } from '../../core/services/reports.service';
import { ApiErrorInfo, parseApiError } from '../../core/utils/api-error';
import { formatDuration } from '../../core/utils/format-duration';

type Preset = '7d' | '30d' | 'all' | 'custom';

const PRESETS: readonly { value: Exclude<Preset, 'custom'>; label: string }[] = [
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'all', label: 'All time' },
];

/** A local calendar day as "YYYY-MM-DD" (not UTC, so "today" is the user's today). */
function localDay(offsetDays = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * The operations dashboard for supervisors and admins: numbers, a request-per-status chart and
 * a technician table, for all time or a date range. The numbers come ready-made from
 * GET /reports/summary; this component only chooses the range and presents the answer.
 */
@Component({
  selector: 'app-dashboard',
  imports: [ReactiveFormsModule],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
})
export class Dashboard implements OnInit {
  private readonly api = inject(ReportsService);

  protected readonly presets = PRESETS;
  protected readonly statusLabel = (status: string): string =>
    (REQUEST_STATUS_LABELS as Record<string, string>)[status] ?? status;
  protected readonly formatDuration = formatDuration;
  protected readonly formatTime = (date: Date): string =>
    date.toLocaleTimeString('en-GB', { timeStyle: 'short' });

  protected readonly preset = signal<Preset>('all');
  protected readonly fromControl = new FormControl('', { nonNullable: true });
  protected readonly toControl = new FormControl('', { nonNullable: true });
  /** Shown when the dates are the wrong way round; nothing is requested until it is fixed. */
  protected readonly rangeError = signal<string | null>(null);

  protected readonly loading = signal(true);
  protected readonly error = signal<ApiErrorInfo | null>(null);
  protected readonly summary = signal<ReportSummary | null>(null);
  protected readonly updatedAt = signal<Date | null>(null);

  /** The period the numbers are about, in words. */
  protected readonly periodLabel = computed(() => {
    const preset = this.preset();
    if (preset === '7d') return 'in the last 7 days';
    if (preset === '30d') return 'in the last 30 days';
    if (preset === 'all') return 'so far';
    return 'in this period';
  });

  protected readonly open = computed(() => {
    const counts = this.counts();
    return (counts['total'] ?? 0) - (counts['completed'] ?? 0) - (counts['cancelled'] ?? 0);
  });
  protected readonly completed = computed(() => this.counts()['completed'] ?? 0);

  /** Bars: each width is relative to the biggest status, so the chart always uses its full width. */
  protected readonly bars = computed(() => {
    const summary = this.summary();
    if (!summary) return [];
    const biggest = Math.max(1, ...summary.byStatus.map((item) => item.count));
    return summary.byStatus.map((item) => ({
      status: item.status,
      label: this.statusLabel(item.status),
      count: item.count,
      percent: summary.total ? Math.round((item.count / summary.total) * 100) : 0,
      // Tiny but visible when there is at least one request.
      width: item.count ? Math.max(2, (item.count / biggest) * 100) : 0,
    }));
  });

  /** Each emission replaces the previous in-flight request, so a slow old answer cannot overwrite a newer one. */
  private readonly queries = new Subject<ReportQuery>();

  constructor() {
    this.queries
      .pipe(
        switchMap((query) =>
          this.api.getSummary(query).pipe(
            map((summary) => ({ summary, error: null })),
            catchError((error: unknown) => of({ summary: null, error: parseApiError(error) })),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe(({ summary, error }) => {
        this.loading.set(false);
        this.error.set(error);
        if (summary) {
          this.summary.set(summary);
          this.updatedAt.set(new Date());
        }
      });
  }

  ngOnInit(): void {
    this.load();
  }

  protected choosePreset(preset: Exclude<Preset, 'custom'>): void {
    this.preset.set(preset);
    this.rangeError.set(null);
    this.fromControl.setValue(preset === 'all' ? '' : localDay(preset === '7d' ? -6 : -29));
    this.toControl.setValue(preset === 'all' ? '' : localDay());
    this.load();
  }

  /** The user typed or picked a date: it is a custom range now. */
  protected onDatesChanged(): void {
    this.preset.set('custom');
    const { from, to } = this.query();
    if (from && to && from > to) {
      this.rangeError.set('The start date must not be after the end date.');
      return;
    }
    this.rangeError.set(null);
    this.load();
  }

  protected refresh(): void {
    if (!this.rangeError()) this.load();
  }

  private query(): ReportQuery {
    return {
      from: this.fromControl.value || undefined,
      to: this.toControl.value || undefined,
    };
  }

  private load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.queries.next(this.query());
  }

  /** Counts by status plus `total`, for the cards. */
  private counts(): Record<string, number> {
    const summary = this.summary();
    if (!summary) return {};
    return {
      ...Object.fromEntries(summary.byStatus.map((item) => [item.status, item.count])),
      total: summary.total,
    };
  }
}
