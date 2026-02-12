import { describe, it, expect } from 'vitest';

import { resolveScanFromBlock } from './scan';

describe('resolveScanFromBlock', () => {
  it('prefers stored block when available', () => {
    const result = resolveScanFromBlock({
      storedBlock: 123n,
      latestBlock: 1000n,
      lookback: 500n,
    });
    expect(result).toBe(123n);
  });

  it('falls back to latest - lookback when no stored block', () => {
    const result = resolveScanFromBlock({
      latestBlock: 1000n,
      lookback: 500n,
    });
    expect(result).toBe(500n);
  });

  it('never returns negative values', () => {
    const result = resolveScanFromBlock({
      latestBlock: 100n,
      lookback: 500n,
    });
    expect(result).toBe(0n);
  });
});
