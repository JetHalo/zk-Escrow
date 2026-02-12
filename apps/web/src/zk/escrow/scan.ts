type ResolveScanOptions = {
  storedBlock?: bigint;
  latestBlock: bigint;
  lookback?: bigint;
};

export const resolveScanFromBlock = ({
  storedBlock,
  latestBlock,
  lookback = 5000n,
}: ResolveScanOptions): bigint => {
  if (storedBlock && storedBlock > 0n) {
    return storedBlock;
  }
  if (latestBlock <= lookback) {
    return 0n;
  }
  return latestBlock - lookback;
};
