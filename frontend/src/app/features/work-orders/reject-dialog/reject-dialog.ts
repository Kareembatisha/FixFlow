import { Component, inject, input, output, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { finalize } from 'rxjs';

import { ToastService } from '../../../core/services/toast.service';
import { WorkOrdersService } from '../../../core/services/work-orders.service';
import { ApiErrorInfo, parseApiError } from '../../../core/utils/api-error';
import { firstError } from '../../../shared/forms/form-errors';
import { maxTrimmed, notBlank } from '../../../shared/forms/validators';
import { Modal } from '../../../shared/modal/modal';
import { errorOutcome } from '../../service-requests/workflow-dialogs/workflow-errors';

/** Reject: a reason is mandatory, because the technician reads it to fix the job. */
@Component({
  selector: 'app-reject-dialog',
  imports: [ReactiveFormsModule, Modal],
  templateUrl: './reject-dialog.html',
})
export class RejectDialog {
  private readonly api = inject(WorkOrdersService);
  private readonly toast = inject(ToastService);
  private readonly fb = inject(NonNullableFormBuilder);

  readonly workOrderId = input.required<string>();
  readonly requestCode = input('');
  /** `true` when the job changed (rejected, or it was already handled) and the page must reload. */
  readonly closed = output<boolean>();

  protected readonly form = this.fb.group({
    reason: ['', [notBlank, maxTrimmed(1000)]],
  });

  protected readonly submitting = signal(false);
  protected readonly serverError = signal<ApiErrorInfo | null>(null);

  protected readonly reasonError = () =>
    firstError(this.form.controls.reason, {
      required: 'Tell the technician what needs to be fixed.',
      maxlength: 'The reason must be 1000 characters or fewer.',
    });

  protected submit(): void {
    if (this.submitting()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.submitting.set(true);
    this.serverError.set(null);

    this.api
      .reject(this.workOrderId(), this.form.controls.reason.value.trim())
      .pipe(finalize(() => this.submitting.set(false)))
      .subscribe({
        next: () => {
          this.toast.success(`${this.requestCode() || 'The job'} was sent back to the technician.`);
          this.closed.emit(true);
        },
        error: (error: unknown) => {
          const info = parseApiError(error);
          this.toast.error(info);
          if (errorOutcome(info) === 'refresh') this.closed.emit(true);
          else this.serverError.set(info);
        },
      });
  }
}
