import { describe, it, expect } from 'vitest';
import { buildKurierSubmitPayload } from '../../pages/api/submit-proof';

describe('buildKurierSubmitPayload', () => {
  it('builds direct payload with vk json and submissionMode=direct', () => {
    const payload = buildKurierSubmitPayload({
      proof: { pi_a: ['1', '2', '1'] },
      publicInputs: ['1', '2', '3', '4', '5', '6', '7'],
      vk: { vk_alpha_1: ['1', '2', '1'] },
      chainId: 84532,
    });

    expect(payload.submissionMode).toBe('direct');
    expect(payload.vkRegistered).toBe(false);
    expect(payload.proofOptions).toEqual({ curve: 'bn254', library: 'snarkjs' });
    expect(payload.proofData.proof).toEqual({ pi_a: ['1', '2', '1'] });
    expect(payload.proofData.publicSignals).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect(payload.proofData.vk).toEqual({ vk_alpha_1: ['1', '2', '1'] });
  });
});
