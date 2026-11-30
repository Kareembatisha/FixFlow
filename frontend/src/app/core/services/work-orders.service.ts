import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';

import { API_URL } from '../config/api.config';
import { ApiResponse } from '../models/api-response.model';
import { Paginated } from '../models/pagination.model';
import {
  WorkLog,
  WorkOrder,
  WorkOrderActionResult,
  WorkOrderQuery,
} from '../models/work-order.model';
import { unwrap, unwrapPage } from '../utils/api-response';

/** Technician work API: my jobs, job details, start, notes and send-for-review. */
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

  private url(id: string): string {
    return `${this.apiUrl}/work-orders/${encodeURIComponent(id)}`;
  }
}
