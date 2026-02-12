import { describe, it, expect } from 'vitest';
import { getKurierPollingConfig, normalizeKurierStatus } from './kurier';

describe('normalizeKurierStatus', () => {
  it('treats aggregation pending as pending', () => {
    expect(normalizeKurierStatus('Aggregation Pending')).toBe('pending');
  });

  it('treats aggregated as aggregated', () => {
    expect(normalizeKurierStatus('Aggregated')).toBe('aggregated');
  });

  it('treats verified as verified', () => {
    expect(normalizeKurierStatus('Verified')).toBe('verified');
  });
});

describe('getKurierPollingConfig', () => {
  it('uses defaults when env is missing', () => {
    expect(getKurierPollingConfig({})).toEqual({ attempts: 150, intervalMs: 4000 });
  });

  it('reads env overrides', () => {
    expect(
      getKurierPollingConfig({
        NEXT_PUBLIC_KURIER_POLL_ATTEMPTS: '10',
        NEXT_PUBLIC_KURIER_POLL_INTERVAL_MS: '2000',
      }),
    ).toEqual({ attempts: 10, intervalMs: 2000 });
  });
});
