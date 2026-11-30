import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { catchError, map, of, Subject, switchMap } from 'rxjs';

import {
  REQUEST_PRIORITY_LABELS,
  REQUEST_STATUS_LABELS,
} from '../../../core/config/request-labels.config';
import { Paginated } from '../../../core/models/pagination.model';
import { RequestStatus } from '../../../core/models/service-request.model';
import { WorkOrder, WorkOrderQuery } from '../../../core/models/work-order.model';
import { WorkOrdersService } from '../../../core/services/work-orders.service';
import { ApiErrorInfo, parseApiError } from '../../../core/utils/api-error';
import { formatDate } from '../../../core/utils/format-date';
import { StatusBadge } from '../../../shared/status-badge/status-badge';

const PAGE_SIZE = 10;

type StatusFilter = RequestStatus | '';

/** The statuses a job can be in once it exists (a job always starts at Assigned). */
const JOB_STATUSES: readonly RequestStatus[] = [
  'assigned',
  'in_progress',
  'pending_review',
  'completed',
];

/**
 * The technician's jobs as cards, built for a phone first: one column, big tap targets, the
 * whole card opens the job. Filtering and paging happen on the server (GET /work-orders/my).
 */
@Component({
  selector: 'app-my-jobs',
  imports: [ReactiveFormsModule, RouterLink, StatusBadge],
  templateUrl: './my-jobs.html',
  styleUrl: './my-jobs.scss',
})
export class MyJobs implements OnInit {
  private readonly api = inject(WorkOrdersService);

  protected readonly formatDate = formatDate;
  protected readonly priorityLabel = (priority: string): string =>
    (REQUEST_PRIORITY_LABELS as Record<string, string>)[priority] ?? priority;

  protected readonly statusOptions = JOB_STATUSES.map((value) => ({
    value,
    label: REQUEST_STATUS_LABELS[value],
  }));
  protected readonly statusControl = new FormControl<StatusFilter>('', { nonNullable: true });

  private readonly filters = signal<{ status: StatusFilter; page: number }>({
    status: '',
    page: 1,
  });
  protected readonly hasFilter = computed(() => !!this.filters().status);

  protected readonly error = signal<ApiErrorInfo | null>(null);
  protected readonly result = signal<Paginated<WorkOrder> | null>(null);
  /** True while a page is being fetched, including when the previous page stays on screen. */
  protected readonly loading = signal(true);

  private readonly queries = new Subject<WorkOrderQuery>();

  constructor() {
    this.queries
      .pipe(
        switchMap((query) =>
          this.api.my(query).pipe(
            map((page) => ({ page, error: null })),
            catchError((error: unknown) => of({ page: null, error: parseApiError(error) })),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((outcome) => this.show(outcome));

    this.statusControl.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((status) => this.update({ status }));
  }

  ngOnInit(): void {
    this.fetch();
  }

  protected retry(): void {
    this.fetch();
  }

  protected clearFilter(): void {
    this.statusControl.setValue('', { emitEvent: false });
    this.update({ status: '' });
  }

  protected previousPage(): void {
    const meta = this.result()?.meta;
    if (meta && meta.page > 1) this.update({ page: meta.page - 1 });
  }

  protected nextPage(): void {
    const meta = this.result()?.meta;
    if (meta && meta.page < meta.totalPages) this.update({ page: meta.page + 1 });
  }

  /** Any filter change returns to page 1 unless the patch sets the page itself. */
  private update(patch: Partial<{ status: StatusFilter; page: number }>): void {
    this.filters.update((current) => ({ ...current, page: 1, ...patch }));
    this.fetch();
  }

  private fetch(): void {
    const { status, page } = this.filters();
    this.loading.set(true);
    this.error.set(null);
    this.queries.next({ page, limit: PAGE_SIZE, ...(status ? { status } : {}) });
  }

  private show(outcome: { page: Paginated<WorkOrder> | null; error: ApiErrorInfo | null }): void {
    if (!outcome.page) {
      this.result.set(null);
      this.error.set(outcome.error);
      this.loading.set(false);
      return;
    }
    const { items, meta } = outcome.page;
    // The last page can disappear (jobs completed meanwhile): step back instead of showing nothing.
    if (items.length === 0 && meta.totalPages > 0 && meta.page > meta.totalPages) {
      this.update({ page: meta.totalPages });
      return;
    }
    this.result.set(outcome.page);
    this.loading.set(false);
  }
}
