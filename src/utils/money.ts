export function formatMicros(micros: number | null | undefined): string {
  if (micros === null || micros === undefined || !Number.isSafeInteger(micros)) return '—';
  const sign = micros < 0 ? '-' : '';
  const abs = Math.abs(micros);
  return `${sign}$${Math.floor(abs / 1_000_000)}.${String(abs % 1_000_000).padStart(6, '0')}`;
}
