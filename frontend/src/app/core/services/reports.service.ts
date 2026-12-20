import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';

import { API_URL } from '../config/api.config';
import { ApiResponse } from '../models/api-response.model';
import { ReportQuery, ReportSummary } from '../models/report.model';
import { unwrap } from '../utils/api-response';

/** Dashboard numbers (supervisor and admin only; the API answers 403 to anyone else). */
@Injectable({ providedIn: 'root' })
export class ReportsService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = inject(API_URL);

  /** GET /reports/summary?from&to. Blank dates are left out so the API treats them as "open". */
  getSummary(query: ReportQuery = {}): Observable<ReportSummary> {
    let params = new HttpParams();
    if (query.from) params = params.set('from', query.from);
    if (query.to) params = params.set('to', query.to);

    return this.http
      .get<ApiResponse<ReportSummary>>(`${this.apiUrl}/reports/summary`, { params })
      .pipe(map(unwrap));
  }
}
