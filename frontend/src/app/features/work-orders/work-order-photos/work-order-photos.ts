import {
  Component,
  DestroyRef,
  ElementRef,
  inject,
  input,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';

import { ATTACHMENT_CATEGORY_LABELS } from '../../../core/config/request-labels.config';
import {
  ALLOWED_PHOTO_TYPES,
  MAX_PHOTO_BYTES,
  PHOTO_ACCEPT,
} from '../../../core/config/upload.config';
import { Attachment, AttachmentCategory } from '../../../core/models/work-order.model';
import { ToastService } from '../../../core/services/toast.service';
import { WorkOrdersService } from '../../../core/services/work-orders.service';
import { ApiErrorInfo, parseApiError } from '../../../core/utils/api-error';
import { formatDate } from '../../../core/utils/format-date';
import { Modal } from '../../../shared/modal/modal';

/**
 * A job's photos. Everyone who can open the job sees the gallery; the technician can also add
 * photos while the job is In Progress (`canUpload`).
 *
 * Two things worth knowing:
 * - Uploading sends a FormData (multipart/form-data), not JSON.
 * - The images are protected by the API, and an <img src> cannot send the token. So each image is
 *   downloaded as a Blob and shown through an object URL, which is released when it is no longer
 *   needed.
 */
@Component({
  selector: 'app-work-order-photos',
  imports: [Modal],
  templateUrl: './work-order-photos.html',
  styleUrl: './work-order-photos.scss',
})
export class WorkOrderPhotos implements OnInit {
  private readonly api = inject(WorkOrdersService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  readonly workOrderId = input.required<string>();
  /** Show the upload form (technician, job In Progress). */
  readonly canUpload = input(false);

  protected readonly formatDate = formatDate;
  protected readonly accept = PHOTO_ACCEPT;
  protected readonly maxMb = MAX_PHOTO_BYTES / (1024 * 1024);
  protected readonly categories = (
    Object.entries(ATTACHMENT_CATEGORY_LABELS) as [AttachmentCategory, string][]
  ).map(([value, label]) => ({ value, label }));
  protected readonly categoryLabel = (category: AttachmentCategory): string =>
    ATTACHMENT_CATEGORY_LABELS[category] ?? category;
  protected readonly label = (photo: Attachment): string =>
    `${this.categoryLabel(photo.category)} photo: ${photo.originalName}`;

  // ---- the gallery ----
  protected readonly loading = signal(true);
  protected readonly loadError = signal<ApiErrorInfo | null>(null);
  protected readonly photos = signal<Attachment[]>([]);
  /** Object URL of each photo's image, by attachment id. */
  protected readonly images = signal<Record<string, string>>({});
  /** Ids whose image could not be downloaded. */
  protected readonly failed = signal<readonly string[]>([]);
  protected readonly viewing = signal<Attachment | null>(null);

  // ---- picking and uploading ----
  protected readonly category = signal<AttachmentCategory>('before');
  protected readonly selected = signal<File | null>(null);
  protected readonly preview = signal<string | null>(null);
  protected readonly fileError = signal<string | null>(null);
  protected readonly uploading = signal(false);
  protected readonly uploadError = signal<ApiErrorInfo | null>(null);
  /** Read out by screen readers when a photo is added. */
  protected readonly announcement = signal('');
  private readonly picker = viewChild<ElementRef<HTMLInputElement>>('picker');

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => this.releaseUrls());
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.loadError.set(null);

    this.api
      .listAttachments(this.workOrderId())
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (photos) => {
          this.photos.set(photos);
          photos.forEach((photo) => this.loadImage(photo));
        },
        error: (error: unknown) => this.loadError.set(parseApiError(error)),
      });
  }

  protected retryImage(photo: Attachment): void {
    this.failed.update((ids) => ids.filter((id) => id !== photo.id));
    this.loadImage(photo);
  }

  /** Downloads one image with the token, then shows it from an object URL. */
  private loadImage(photo: Attachment): void {
    this.api
      .attachmentBlob(this.workOrderId(), photo.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (blob) =>
          this.images.update((urls) => ({ ...urls, [photo.id]: URL.createObjectURL(blob) })),
        error: () => this.failed.update((ids) => [...ids, photo.id]),
      });
  }

  /** The user picked a file: check it, then show a preview before anything is sent. */
  protected onFileChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.item(0) ?? null;
    this.clearSelection();
    if (!file) return;

    const problem = this.problemWith(file);
    if (problem) {
      this.fileError.set(problem);
      input.value = '';
      return;
    }
    this.selected.set(file);
    this.preview.set(URL.createObjectURL(file));
  }

  protected onCategoryChange(event: Event): void {
    this.category.set((event.target as HTMLSelectElement).value as AttachmentCategory);
  }

  protected clearSelection(): void {
    const preview = this.preview();
    if (preview) URL.revokeObjectURL(preview);
    this.preview.set(null);
    this.selected.set(null);
    this.fileError.set(null);
    this.uploadError.set(null);
    const picker = this.picker();
    if (picker) picker.nativeElement.value = '';
  }

  protected upload(): void {
    const file = this.selected();
    if (!file || this.uploading()) return;
    this.uploading.set(true);
    this.uploadError.set(null);

    this.api
      .uploadAttachment(this.workOrderId(), file, this.category())
      .pipe(finalize(() => this.uploading.set(false)))
      .subscribe({
        next: (photo) => {
          this.photos.update((current) => [...current, photo]);
          this.loadImage(photo);
          this.clearSelection();
          this.toast.success('Photo added.');
          this.announcement.set('Photo added.');
        },
        error: (error: unknown) => {
          const info = parseApiError(error);
          this.toast.error(info);
          // The photo stays selected so the technician can simply try again.
          this.uploadError.set(info);
        },
      });
  }

  /** The same limits as the API, so the answer is instant. The API still checks the real bytes. */
  private problemWith(file: File): string | null {
    if (!ALLOWED_PHOTO_TYPES.includes(file.type)) return 'Choose a JPEG, PNG or WebP image.';
    if (file.size === 0) return 'This file is empty.';
    if (file.size > MAX_PHOTO_BYTES) return `A photo can be up to ${this.maxMb} MB.`;
    return null;
  }

  private releaseUrls(): void {
    Object.values(this.images()).forEach((url) => URL.revokeObjectURL(url));
    const preview = this.preview();
    if (preview) URL.revokeObjectURL(preview);
  }
}
