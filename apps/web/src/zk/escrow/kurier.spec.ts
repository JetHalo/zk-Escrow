import { describe, it, expect } from 'vitest';
import { getKurierPollingConfig, normalizeKurierStatus } from './kurier';

describe('normalizeKurierStatus', () => {
  it('treats queued as pending', () => {
    expect(normalizeKurierStatus('queued')).toBe('pending');
  });

  it('treats included-in-block as verified', () => {
    expect(normalizeKurierStatus('IncludedInBlock')).toBe('verified');
  });

  it('treats finalized as finalized', () => {
    expect(normalizeKurierStatus('Finalized')).toBe('finalized');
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
