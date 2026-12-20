import { HttpErrorResponse } from '@angular/common/http';

import { fakeJwt } from '../../../testing/test-utils';
import { parseApiError } from './api-error';
import { isApiRequest, isPublicRequest } from './http-url';
import { getTokenExpiry, isTokenExpired } from './jwt';
import { safeReturnUrl } from './return-url';

describe('parseApiError', () => {
  it('uses the server message and validation details', () => {
    const err = new HttpErrorResponse({
      status: 400,
      error: { message: 'Validation failed', errors: ['email must be an email'] },
    });
    expect(parseApiError(err)).toEqual({
      status: 400,
      message: 'Validation failed',
      details: ['email must be an email'],
    });
  });

  it('preserves a 409 message', () => {
    const err = new HttpErrorResponse({
      status: 409,
      error: { message: 'Email already registered', errors: null },
    });
    expect(parseApiError(err).message).toBe('Email already registered');
  });

  it('explains an unreachable server (status 0)', () => {
    const info = parseApiError(
      new HttpErrorResponse({ status: 0, error: new ProgressEvent('error') }),
    );
    expect(info.status).toBe(0);
    expect(info.message).toMatch(/cannot reach the server/i);
  });

  it('falls back to generic text for unexpected bodies and non-HTTP errors', () => {
    expect(parseApiError(new HttpErrorResponse({ status: 500, error: '<html>' })).message).toMatch(
      /something went wrong/i,
    );
    expect(parseApiError(new Error('boom')).message).toMatch(/something went wrong/i);
  });
});

describe('jwt helpers', () => {
  it('reads exp and detects expiry', () => {
    expect(getTokenExpiry(fakeJwt(60))).toBeGreaterThan(Date.now() / 1000);
    expect(isTokenExpired(fakeJwt(60))).toBe(false);
    expect(isTokenExpired(fakeJwt(-60))).toBe(true);
  });

  it('treats malformed tokens as expired', () => {
    expect(isTokenExpired('not-a-jwt')).toBe(true);
    expect(isTokenExpired('a.b.c')).toBe(true);
    expect(getTokenExpiry('a.%%%.c')).toBeNull();
  });
});

describe('safeReturnUrl', () => {
  it('accepts in-app paths', () => {
    expect(safeReturnUrl('/profile')).toBe('/profile');
    expect(safeReturnUrl('/team?x=1')).toBe('/team?x=1');
  });

  it('rejects open-redirect attempts and auth pages', () => {
    for (const bad of [
      '//evil.com',
      'https://evil.com',
      '/\\evil.com',
      'profile',
      '/login',
      '/login?x=1',
      '/register',
      null,
      42,
    ]) {
      expect(safeReturnUrl(bad)).toBeNull();
    }
  });
});

describe('http-url helpers', () => {
  const api = 'http://localhost:3000';

  it('recognises API requests only for the configured origin', () => {
    expect(isApiRequest(`${api}/auth/me`, api)).toBe(true);
    expect(isApiRequest('https://evil.com/auth/me', api)).toBe(false);
    expect(isApiRequest('http://localhost:30001/x', api)).toBe(false);
  });

  it('recognises public endpoints', () => {
    expect(isPublicRequest(`${api}/auth/login`, api)).toBe(true);
    expect(isPublicRequest(`${api}/auth/register?x=1`, api)).toBe(true);
    expect(isPublicRequest(`${api}/auth/me`, api)).toBe(false);
    expect(isPublicRequest('https://evil.com/auth/login', api)).toBe(false);
  });
});

describe('parseApiError: friendly messages (S8-5)', () => {
  const failure = (status: number, message: string, errors: string[] | null = null) =>
    parseApiError(new HttpErrorResponse({ status, error: { message, errors } }));

  it.each([
    [500, 'Internal server error'],
    [500, 'connect ECONNREFUSED 127.0.0.1:5432'],
    [502, 'Bad Gateway'],
    [503, 'Service Unavailable'],
  ])('never shows what the server said about its own failure (%s "%s")', (status, message) => {
    expect(failure(status, message).message).toBe(
      'Something went wrong on our side. Please try again in a moment.',
    );
  });

  it.each([
    [401, 'Unauthorized', 'Your session has expired. Please sign in again.'],
    [403, 'Forbidden resource', "You don't have permission to do this."],
    [404, 'Not Found', "We couldn't find what you were looking for."],
    [404, 'Cannot GET /api/nothing-here', "We couldn't find what you were looking for."],
    [409, 'Conflict', 'This was just changed by someone else. Please refresh and try again.'],
    [413, 'File too large', 'That file is too large. Photos can be up to 5 MB.'],
    [429, 'Too Many Requests', 'Too many attempts. Please wait a moment and try again.'],
    [400, 'Bad Request', 'Please check what you entered and try again.'],
    [400, 'Validation failed (uuid is expected)', 'Please check what you entered and try again.'],
    [
      400,
      "Expected property name or '}' in JSON at position 1 (line 1 column 2)",
      'Please check what you entered and try again.',
    ],
  ])('turns the technical text of a %s ("%s") into plain words', (status, message, expected) => {
    expect(failure(status, message).message).toBe(expected);
  });

  it.each([
    [401, 'Invalid email or password'],
    [403, 'You do not have permission to access this resource'],
    [404, 'Work order not found'],
    [409, 'Email already registered'],
    [400, 'Only jpeg, png and webp images are allowed'],
    [400, 'from must not be after to'],
    [400, 'Photos can only be added while the job is in progress'],
  ])('keeps a message the API wrote for people (%s "%s")', (status, message) => {
    expect(failure(status, message).message).toBe(message);
  });

  it('keeps the generic "Validation failed" because the details explain it', () => {
    const info = failure(400, 'Validation failed', ['title must not be empty']);
    expect(info.message).toBe('Validation failed');
    expect(info.details).toEqual(['title must not be empty']);
  });

  it('uses the friendly text for the status when the body has no message at all', () => {
    expect(parseApiError(new HttpErrorResponse({ status: 404, error: null })).message).toBe(
      "We couldn't find what you were looking for.",
    );
    expect(parseApiError(new HttpErrorResponse({ status: 418, error: null })).message).toBe(
      'Something went wrong. Please try again.',
    );
  });

  it('keeps the status code so callers can still decide what to do', () => {
    expect(failure(403, 'Forbidden resource').status).toBe(403);
    expect(failure(500, 'Internal server error').status).toBe(500);
  });
});
