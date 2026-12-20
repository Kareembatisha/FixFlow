import { formatDuration } from './format-duration';

describe('formatDuration', () => {
  it.each([null, undefined, NaN, -1])(
    'shows a dash when there is nothing to show (%s)',
    (value) => {
      expect(formatDuration(value)).toBe('—');
    },
  );

  it.each([
    [0, 'Under 1 min'],
    [0.005, 'Under 1 min'],
    [0.1, '6 min'],
    [0.5, '30 min'],
    [0.99, '59 min'],
  ])('%s hours reads as minutes: %s', (hours, text) => {
    expect(formatDuration(hours)).toBe(text);
  });

  it.each([
    [1, '1 h'],
    [12.34, '12.3 h'],
    [36.9, '36.9 h'],
    [47.9, '47.9 h'],
  ])('%s hours reads as hours: %s', (hours, text) => {
    expect(formatDuration(hours)).toBe(text);
  });

  it.each([
    [48, '2 days'],
    [76.8, '3.2 days'],
    [240, '10 days'],
  ])('%s hours reads as days: %s', (hours, text) => {
    expect(formatDuration(hours)).toBe(text);
  });
});
