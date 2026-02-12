import { describe, it, expect } from 'vitest';
import { buildKurierSubmitPayload } from '../../pages/api/submit-proof';

describe('buildKurierSubmitPayload', () => {
  it('builds aggregation payload with vk hash and proofOptions', () => {
    const payload = buildKurierSubmitPayload({
      proof: '0xproof',
      publicInputs: ['1', '2', '3', '4', '5', '6', '7'],
      vkHash:
        '0x0000000000000000000000000000000000000000000000000000000000001234',
      chainId: 84532,
    });

    expect(payload.vkRegistered).toBe(true);
    expect(payload.proofOptions).toEqual({ library: 'snarkjs', curve: 'bn254' });
    expect(payload.proofData.vk).toEqual('0x0000000000000000000000000000000000000000000000000000000000001234');
  });
});
