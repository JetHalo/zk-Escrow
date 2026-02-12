import { describe, it, expect } from 'vitest';
import { extractAggregationFields } from '../../pages/api/proof-aggregation';

describe('extractAggregationFields', () => {
  it('maps Kurier aggregationDetails into contract inputs', () => {
    const response = {
      status: 'Aggregated',
      aggregationId: 16993,
      statement: '0x90de32b864c31222e3e212aafc4ab418fd50fd0a6615c86d4ba523fafc84b00a',
      aggregationDetails: {
        leaf: '0x90de32b864c31222e3e212aafc4ab418fd50fd0a6615c86d4ba523fafc84b00a',
        leafIndex: 0,
        numberOfLeaves: 1,
        merkleProof: [],
      },
    };

    const fields = extractAggregationFields(response, '1');

    expect(fields).toEqual({
      domainId: '1',
      aggregationId: '16993',
      leafCount: '1',
      index: '0',
      merklePath: [],
      leaf: '0x90de32b864c31222e3e212aafc4ab418fd50fd0a6615c86d4ba523fafc84b00a',
    });
  });

  it('supports finalized-style top-level aggregation fields', () => {
    const response = {
      status: 'Finalized',
      domainId: 2,
      aggregationId: 17020,
      leafCount: 1,
      index: 0,
      merklePath: [],
      leaf: '0x2fce63abd4d929c49962a9ebb03edda201d1b1913fb58eb65b9edf6ce1df2bf0',
    };

    const fields = extractAggregationFields(response, '2');

    expect(fields).toEqual({
      domainId: '2',
      aggregationId: '17020',
      leafCount: '1',
      index: '0',
      merklePath: [],
      leaf: '0x2fce63abd4d929c49962a9ebb03edda201d1b1913fb58eb65b9edf6ce1df2bf0',
    });
  });

  it('allows missing merklePath for leafCount=1', () => {
    const response = {
      status: 'Aggregated',
      domainId: 2,
      aggregationId: 17021,
      leafCount: 1,
      index: 0,
      statement: '0x1111111111111111111111111111111111111111111111111111111111111111',
    };

    const fields = extractAggregationFields(response, '2');

    expect(fields).toEqual({
      domainId: '2',
      aggregationId: '17021',
      leafCount: '1',
      index: '0',
      merklePath: [],
      leaf: '0x1111111111111111111111111111111111111111111111111111111111111111',
    });
  });
});
