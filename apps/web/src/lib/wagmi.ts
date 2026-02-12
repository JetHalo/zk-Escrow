import { createConfig, http } from 'wagmi';
import { injected } from 'wagmi/connectors';
import { base, baseSepolia } from 'wagmi/chains';

export const chains = [base, baseSepolia] as const;

// Prefer shared NEXT_PUBLIC RPC env names so browser/server can stay aligned.
const baseRpc =
  process.env.NEXT_PUBLIC_BASE_RPC_URL ||
  process.env.NEXT_PUBLIC_BASE_RPC_URL_BROWSER ||
  'https://mainnet.base.org';
const baseSepoliaRpc =
  process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL ||
  process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL_BROWSER ||
  'https://sepolia.base.org';

export const wagmiConfig = createConfig({
  ssr: true,
  chains,
  connectors: [injected()],
  transports: {
    [base.id]: baseRpc ? http(baseRpc) : http(),
    [baseSepolia.id]: baseSepoliaRpc ? http(baseSepoliaRpc) : http(),
  },
});
