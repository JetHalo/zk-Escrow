import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import EscrowPage from '../../pages/escrow';

const connectMock = vi.fn();
const accountState = { address: '0x1111111111111111111111111111111111111111', isConnected: true };

vi.mock('wagmi', async () => {
  const actual = await vi.importActual<typeof import('wagmi')>('wagmi');
  return {
    ...actual,
    useAccount: () => accountState,
    useChainId: () => 84532,
    useConnect: () => ({
      connect: connectMock,
      connectors: [{}],
      isPending: false,
    }),
    useDisconnect: () => ({ disconnect: vi.fn() }),
    useSwitchChain: () => ({
      chains: [{ id: 84532, name: 'Base Sepolia' }],
      switchChain: vi.fn(),
      isPending: false,
    }),
    useReadContract: () => ({ data: undefined }),
    useWriteContract: () => ({ writeContractAsync: vi.fn() }),
    usePublicClient: () => ({ getBlockNumber: vi.fn().mockResolvedValue(1n) }),
  };
});

vi.mock('../../zk/escrow/prover', () => ({
  buildMerkleProof: vi.fn(),
  computeCommitment: vi.fn(),
  createCredential: vi.fn(),
  parseCredential: vi.fn(),
  proveEscrow: vi.fn(),
}));

vi.mock('../../zk/escrow/scan', () => ({
  resolveScanFromBlock: () => 0n,
}));

describe('EscrowPage withdraw gating', () => {
  it('does not attempt wallet connect when credential is empty', async () => {
    Object.defineProperty(window, 'localStorage', {
      value: {
        getItem: vi.fn(),
        setItem: vi.fn(),
        removeItem: vi.fn(),
      },
      configurable: true,
    });
    process.env.NEXT_PUBLIC_ESCROW_ADDRESS = '0x2222222222222222222222222222222222222222';

    render(<EscrowPage />);
    const withdrawTab = screen.getByRole('button', { name: '取款' });
    fireEvent.click(withdrawTab);

    const unlockButton = screen.getByRole('button', { name: '解锁' });
    fireEvent.click(unlockButton);

    expect(connectMock).not.toHaveBeenCalled();
    expect(await screen.findByText(/请先输入凭证/)).toBeTruthy();
  });
});
