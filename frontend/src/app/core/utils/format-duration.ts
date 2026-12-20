/**
 * Reads a number of hours the way a person would say it: "12 min", "36.9 h", "3.2 days".
 * Returns an em dash when there is nothing to show (no completed jobs yet).
 */
export function formatDuration(hours: number | null | undefined): string {
  if (hours === null || hours === undefined || !Number.isFinite(hours) || hours < 0) return '—';

  const minutes = Math.round(hours * 60);
  if (minutes < 1) return 'Under 1 min';
  if (minutes < 60) return `${minutes} min`;
  if (hours < 48) return `${trim(hours)} h`;
  return `${trim(hours / 24)} days`;
}

/** One decimal, without a pointless ".0". */
function trim(value: number): string {
  return (Math.round(value * 10) / 10).toString();
}
