export type NormalizedKurierStatus = 'pending' | 'verified' | 'finalized';
export type KurierPollingConfig = {
  attempts: number;
  intervalMs: number;
};

export const normalizeKurierStatus = (raw?: string): NormalizedKurierStatus => {
  if (!raw) return 'pending';
  const value = raw.toLowerCase();
  if (value.includes('pending') || value.includes('queue') || value.includes('submit')) {
    return 'pending';
  }
  if (value.includes('final')) return 'finalized';
  if (value.includes('aggregat') || value.includes('verify') || value.includes('includ')) {
    return 'verified';
  }
  return 'pending';
};

export const getKurierPollingConfig = (
  env: Record<string, string | undefined> = process.env,
): KurierPollingConfig => {
  const attemptsRaw = Number(env.NEXT_PUBLIC_KURIER_POLL_ATTEMPTS ?? '150');
  const intervalRaw = Number(env.NEXT_PUBLIC_KURIER_POLL_INTERVAL_MS ?? '4000');
  const attempts = Number.isFinite(attemptsRaw) && attemptsRaw > 0 ? attemptsRaw : 150;
  const intervalMs = Number.isFinite(intervalRaw) && intervalRaw > 0 ? intervalRaw : 4000;
  return { attempts, intervalMs };
};
