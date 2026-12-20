import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';

import { API_URL } from '../config/api.config';
import { ApiResponse } from '../models/api-response.model';
import { Paginated } from '../models/pagination.model';
import {
  Attachment,
  AttachmentCategory,
  WorkLog,
  WorkOrder,
  WorkOrderActionResult,
  WorkOrderQuery,
} from '../models/work-order.model';
import { unwrap, unwrapPage } from '../utils/api-response';

/** Work API: my jobs, job details, start, notes, send-for-review, photos, approve and reject. */
@Injectable({ providedIn: 'root' })
export class WorkOrdersService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = inject(API_URL);

  /** GET /work-orders/my: one page of the signed-in technician's jobs. */
  my(query: WorkOrderQuery = {}): Observable<Paginated<WorkOrder>> {
    let params = new HttpParams();
    if (query.page !== undefined) params = params.set('page', query.page);
    if (query.limit !== undefined) params = params.set('limit', query.limit);
    if (query.status) params = params.set('status', query.status);
    return this.http
      .get<ApiResponse<WorkOrder[]>>(`${this.apiUrl}/work-orders/my`, { params })
      .pipe(map(unwrapPage));
  }

  /** GET /work-orders/:id: the job with its request, customer contact and notes. */
  getById(id: string): Observable<WorkOrder> {
    return this.http.get<ApiResponse<WorkOrder>>(this.url(id)).pipe(map(unwrap));
  }

  /** PATCH /work-orders/:id/start: Assigned -> In Progress. */
  start(id: string): Observable<WorkOrderActionResult> {
    return this.http
      .patch<ApiResponse<WorkOrderActionResult>>(`${this.url(id)}/start`, {})
      .pipe(map(unwrap));
  }

  /** POST /work-orders/:id/logs: only accepted while the job is In Progress. */
  addLog(id: string, note: string): Observable<WorkLog> {
    return this.http.post<ApiResponse<WorkLog>>(`${this.url(id)}/logs`, { note }).pipe(map(unwrap));
  }

  /** POST /work-orders/:id/submit-review: In Progress -> Pending Review. A summary is required. */
  submitReview(id: string, summary: string): Observable<WorkOrderActionResult> {
    return this.http
      .post<ApiResponse<WorkOrderActionResult>>(`${this.url(id)}/submit-review`, { summary })
      .pipe(map(unwrap));
  }

  /** GET /work-orders/:id/attachments: the job's photos, oldest first. */
  listAttachments(id: string): Observable<Attachment[]> {
    return this.http
      .get<ApiResponse<Attachment[]>>(`${this.url(id)}/attachments`)
      .pipe(map(unwrap));
  }

  /**
   * POST /work-orders/:id/attachments as multipart/form-data. No Content-Type header is set on
   * purpose: the browser adds it together with the boundary that separates the parts.
   */
  uploadAttachment(id: string, file: File, category: AttachmentCategory): Observable<Attachment> {
    const form = new FormData();
    form.append('file', file, file.name);
    form.append('category', category);
    return this.http
      .post<ApiResponse<Attachment>>(`${this.url(id)}/attachments`, form)
      .pipe(map(unwrap));
  }

  /** GET .../attachments/:attachmentId/file as a Blob (an <img src> cannot send the token). */
  attachmentBlob(id: string, attachmentId: string): Observable<Blob> {
    return this.http.get(`${this.url(id)}/attachments/${encodeURIComponent(attachmentId)}/file`, {
      responseType: 'blob',
    });
  }

  /** POST /work-orders/:id/approve: Pending Review -> Completed (supervisor, admin). */
  approve(id: string): Observable<WorkOrderActionResult> {
    return this.http
      .post<ApiResponse<WorkOrderActionResult>>(`${this.url(id)}/approve`, {})
      .pipe(map(unwrap));
  }

  /** POST /work-orders/:id/reject: Pending Review -> In Progress. The reason is required. */
  reject(id: string, reason: string): Observable<WorkOrderActionResult> {
    return this.http
      .post<ApiResponse<WorkOrderActionResult>>(`${this.url(id)}/reject`, { reason })
      .pipe(map(unwrap));
  }

  private url(id: string): string {
    return `${this.apiUrl}/work-orders/${encodeURIComponent(id)}`;
  }
}
