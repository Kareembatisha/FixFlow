import { Component, computed, ElementRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  BehaviorSubject,
  catchError,
  combineLatest,
  finalize,
  map,
  of,
  switchMap,
  tap,
} from 'rxjs';

import { REQUEST_PRIORITY_LABELS } from '../../../core/config/request-labels.config';
import { WorkLog, WorkOrder } from '../../../core/models/work-order.model';
import { AuthService } from '../../../core/services/auth.service';
import { ToastService } from '../../../core/services/toast.service';
import { WorkOrdersService } from '../../../core/services/work-orders.service';
import { ApiErrorInfo, parseApiError } from '../../../core/utils/api-error';
import { formatDate } from '../../../core/utils/format-date';
import { firstError } from '../../../shared/forms/form-errors';
import { maxTrimmed, notBlank } from '../../../shared/forms/validators';
import { Modal } from '../../../shared/modal/modal';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { errorOutcome } from '../../service-requests/workflow-dialogs/workflow-errors';

const NOTE_MAX = 2000;
const SUMMARY_MAX = 2000;

/**
 * One job. The assigned technician works it here, in the order the job goes:
 * Start (Assigned) -> add notes and write the summary (In Progress) -> send for review.
 * Supervisors and admins can open it read-only. What is shown depends on the request's status;
 * the API still enforces who may do what. After start/submit the page reloads in the background;
 * a new note appears at once without waiting for a reload.
 */
@Component({
  selector: 'app-work-order-details',
  imports: [ReactiveFormsModule, RouterLink, StatusBadge, Modal],
  templateUrl: './work-order-details.html',
  styleUrl: './work-order-details.scss',
})
export class WorkOrderDetails {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(WorkOrdersService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);

  protected readonly formatDate = formatDate;
  protected readonly priorityLabel = (priority: string): string =>
    (REQUEST_PRIORITY_LABELS as Record<string, string>)[priority] ?? priority;
  protected readonly noteMax = NOTE_MAX;
  protected readonly summaryMax = SUMMARY_MAX;

  protected readonly loading = signal(true);
  protected readonly workOrder = signal<WorkOrder | null>(null);
  protected readonly error = signal<ApiErrorInfo | null>(null);
  protected readonly notFound = computed(() => {
    const status = this.error()?.status;
    return status === 404 || status === 400;
  });

  /** Notes, newest first. Kept apart from `workOrder` so a new note shows up instantly. */
  protected readonly logs = signal<WorkLog[]>([]);

  protected readonly request = computed(() => this.workOrder()?.serviceRequest ?? null);
  protected readonly status = computed(() => this.request()?.status);

  protected readonly isTechnician = computed(() => this.auth.role() === 'technician');
  protected readonly canStart = computed(() => this.isTechnician() && this.status() === 'assigned');
  /** Notes and the summary can only be written while the job is In Progress. */
  protected readonly canWork = computed(
    () => this.isTechnician() && this.status() === 'in_progress',
  );

  protected readonly listPath = computed(() => (this.isTechnician() ? '/my-jobs' : '/requests'));
  protected readonly backLabel = computed(() => (this.isTechnician() ? 'My jobs' : 'Requests'));

  // ---- start ----
  protected readonly starting = signal(false);

  // ---- notes ----
  protected readonly noteControl = new FormControl('', {
    nonNullable: true,
    validators: [notBlank, maxTrimmed(NOTE_MAX)],
  });
  protected readonly addingNote = signal(false);
  protected readonly noteServerError = signal<ApiErrorInfo | null>(null);
  /** Read out by screen readers when a note is added (the list changing is silent otherwise). */
  protected readonly noteAnnouncement = signal('');
  private readonly noteField = viewChild<ElementRef<HTMLTextAreaElement>>('noteField');

  protected readonly noteError = () =>
    firstError(this.noteControl, {
      required: 'Write the note first.',
      maxlength: `A note can be up to ${NOTE_MAX} characters.`,
    });

  // ---- summary + submit ----
  protected readonly summaryControl = new FormControl('', {
    nonNullable: true,
    validators: [notBlank, maxTrimmed(SUMMARY_MAX)],
  });
  protected readonly confirmingSubmit = signal(false);
  protected readonly submitting = signal(false);
  protected readonly submitServerError = signal<ApiErrorInfo | null>(null);

  protected readonly summaryError = () =>
    firstError(this.summaryControl, {
      required: 'Write what was done before sending the job for review.',
      maxlength: `The summary can be up to ${SUMMARY_MAX} characters.`,
    });

  private readonly reload$ = new BehaviorSubject<void>(undefined);

  constructor() {
    combineLatest([this.route.paramMap, this.reload$])
      .pipe(
        tap(([params]) => {
          // A background reload keeps the page on screen; a different job (or first load) doesn't.
          if (this.workOrder()?.id !== params.get('id')) {
            this.workOrder.set(null);
            this.logs.set([]);
            this.loading.set(true);
          }
          this.error.set(null);
        }),
        switchMap(([params]) =>
          this.api.getById(params.get('id') ?? '').pipe(
            map((workOrder) => ({ workOrder, error: null })),
            catchError((error: unknown) => of({ workOrder: null, error: parseApiError(error) })),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe(({ workOrder, error }) => {
        this.workOrder.set(workOrder);
        this.logs.set(workOrder?.logs ?? []);
        this.error.set(error);
        this.loading.set(false);
      });
  }

  protected retry(): void {
    this.reload$.next();
  }

  /** Assigned -> In Progress. */
  protected start(): void {
    const job = this.workOrder();
    if (!job || this.starting()) return;
    this.starting.set(true);

    this.api
      .start(job.id)
      .pipe(finalize(() => this.starting.set(false)))
      .subscribe({
        next: () => {
          this.toast.success('Job started. You can add notes now.');
          this.reload$.next();
        },
        error: (error: unknown) => this.handleFailure(error),
      });
  }

  /** Saves a note and shows it at once from the API's answer (no reload needed). */
  protected addNote(): void {
    const job = this.workOrder();
    if (!job || this.addingNote()) return;
    if (this.noteControl.invalid) {
      this.noteControl.markAsTouched();
      return;
    }
    this.addingNote.set(true);
    this.noteServerError.set(null);

    this.api
      .addLog(job.id, this.noteControl.value.trim())
      .pipe(finalize(() => this.addingNote.set(false)))
      .subscribe({
        next: (log) => {
          this.logs.update((current) => [log, ...current]);
          this.noteControl.reset('');
          this.noteAnnouncement.set('Note added.');
          this.noteField()?.nativeElement.focus();
        },
        error: (error: unknown) => {
          const info = this.handleFailure(error);
          if (errorOutcome(info) === 'stay') this.noteServerError.set(info);
        },
      });
  }

  /** The summary is required: validate first, then ask for confirmation. */
  protected askToSubmit(): void {
    if (this.summaryControl.invalid) {
      this.summaryControl.markAsTouched();
      return;
    }
    this.submitServerError.set(null);
    this.confirmingSubmit.set(true);
  }

  protected closeConfirm(): void {
    if (!this.submitting()) this.confirmingSubmit.set(false);
  }

  protected confirmSubmit(): void {
    const job = this.workOrder();
    if (!job || this.submitting()) return;
    if (this.summaryControl.invalid) {
      this.confirmingSubmit.set(false);
      this.summaryControl.markAsTouched();
      return;
    }
    this.submitting.set(true);
    this.submitServerError.set(null);

    this.api
      .submitReview(job.id, this.summaryControl.value.trim())
      .pipe(finalize(() => this.submitting.set(false)))
      .subscribe({
        next: () => {
          this.confirmingSubmit.set(false);
          this.toast.success(`${this.request()?.code ?? 'Job'} was sent for review.`);
          // The reload moves the status to Pending Review, which hides the forms and the button.
          this.reload$.next();
        },
        error: (error: unknown) => {
          const info = this.handleFailure(error);
          if (errorOutcome(info) === 'stay') {
            this.submitServerError.set(info);
          } else {
            this.confirmingSubmit.set(false);
          }
        },
      });
  }

  /** "tel:" link for a phone number typed with spaces, dashes or brackets. */
  protected telHref(phone: string): string {
    return `tel:${phone.replace(/[^\d+]/g, '')}`;
  }

  /**
   * Shows what the API said and, when the job is no longer in the state the screen assumed
   * (already started, handled elsewhere, reassigned...), reloads so the screen tells the truth.
   */
  private handleFailure(error: unknown): ApiErrorInfo {
    const info = parseApiError(error);
    this.toast.error(info);
    if (errorOutcome(info) === 'refresh') this.reload$.next();
    return info;
  }
}
