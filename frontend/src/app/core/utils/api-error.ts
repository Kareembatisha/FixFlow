import { HttpErrorResponse } from '@angular/common/http';
import { MAX_PHOTO_BYTES } from '../config/upload.config';
import { ApiResponse } from '../models/api-response.model';

export interface ApiErrorInfo {
  /** HTTP status; 0 means the server could not be reached, -1 a non-HTTP error. */
  status: number;
  /** Human-readable summary: the API's own words when meant for people, otherwise friendly text. */
  message: string;
  /** Individual validation messages (400 responses). */
  details: string[];
}

const NETWORK_MESSAGE = 'Cannot reach the server. Check your connection and try again.';
const FALLBACK_MESSAGE = 'Something went wrong. Please try again.';
const SERVER_MESSAGE = 'Something went wrong on our side. Please try again in a moment.';

/** What the user reads when the server only sent a technical, generic text for that status. */
const FRIENDLY_BY_STATUS: Record<number, string> = {
  400: 'Please check what you entered and try again.',
  401: 'Your session has expired. Please sign in again.',
  403: "You don't have permission to do this.",
  404: "We couldn't find what you were looking for.",
  409: 'This was just changed by someone else. Please refresh and try again.',
  413: `That file is too large. Photos can be up to ${MAX_PHOTO_BYTES / (1024 * 1024)} MB.`,
  429: 'Too many attempts. Please wait a moment and try again.',
};

/**
 * Texts the framework or the parser produce on their own ("Unauthorized", "File too large",
 * "Cannot GET /api/x", "Validation failed (uuid is expected)", a JSON syntax error...). They mean
 * nothing to a user. Messages the API itself writes for people ("Email already registered",
 * "Work order not found") are not in this list and are shown as they are.
 */
const TECHNICAL_MESSAGE =
  /^(unauthorized|forbidden resource|not found|bad request|conflict|payload too large|file too large|too many requests|request timeout)$|^cannot (get|post|put|patch|delete) |^validation failed \(|json|^unexpected |^expected /i;

/** The text to show for an HTTP failure: the API's own words when they are meant for people. */
function messageFor(status: number, serverMessage: string | null): string {
  // Never show what a server said about its own failure.
  if (status >= 500) return SERVER_MESSAGE;
  if (serverMessage && !TECHNICAL_MESSAGE.test(serverMessage)) return serverMessage;
  return FRIENDLY_BY_STATUS[status] ?? FALLBACK_MESSAGE;
}

/**
 * Turns any thrown value into display-ready error info. Understands the FixFlow
 * envelope (`message` + `errors[]`) and falls back to safe generic text.
 */
export function parseApiError(error: unknown): ApiErrorInfo {
  if (!(error instanceof HttpErrorResponse)) {
    return { status: -1, message: FALLBACK_MESSAGE, details: [] };
  }
  if (error.status === 0) {
    return { status: 0, message: NETWORK_MESSAGE, details: [] };
  }
  const body = error.error as Partial<ApiResponse> | null;
  const isObject = body !== null && typeof body === 'object';
  const serverMessage =
    isObject && typeof body.message === 'string' && body.message ? body.message : null;
  const message = messageFor(error.status, serverMessage);
  const details =
    isObject && Array.isArray(body.errors)
      ? body.errors.filter((e): e is string => typeof e === 'string')
      : [];
  return { status: error.status, message, details };
}
