import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  useAccount,
  useChainId,
  useConnect,
  useDisconnect,
  useSwitchChain,
  useWriteContract,
  usePublicClient,
} from 'wagmi';
import { isAddress, parseEther } from 'viem';
import type { ProofStatus } from '../zk/escrow/schemas';
import ProofStatusPanel, { ConsumptionStage } from '../components/ProofStatus';
import {
  computeCommitment,
  createCredential,
  parseCredential,
  proveEscrow,
} from '../zk/escrow/prover';
import { getKurierPollingConfig } from '../zk/escrow/kurier';

const EscrowPage = () => {
  const [activeTab, setActiveTab] = useState<'deposit' | 'withdraw'>('deposit');
  const [proofStatus, setProofStatus] = useState<ProofStatus | 'idle'>('idle');
  const [consumptionStage, setConsumptionStage] = useState<ConsumptionStage | 'idle'>('idle');
  const [error, setError] = useState<string | undefined>(undefined);
  const [amount, setAmount] = useState('0.1');
  const [recipient, setRecipient] = useState('');
  const [credential, setCredential] = useState('');
  const [depositNotice, setDepositNotice] = useState<string | undefined>(undefined);
  const [withdrawCredential, setWithdrawCredential] = useState('');
  const [depositing, setDepositing] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [locale, setLocale] = useState<'zh' | 'en'>('zh');
  const [indexerMeta, setIndexerMeta] = useState<{
    commitmentCount: number;
    releasedCount: number;
    lastScannedBlock: string;
    latestBlock: string;
    lag: number;
    synced: boolean;
    updatedAt: string;
  } | null>(null);
  const unlockRunRef = useRef(0);

  const { address, isConnected } = useAccount();
  const { connect, connectors, isPending: connectPending } = useConnect();
  const { disconnect } = useDisconnect();
  const { chains, switchChain, isPending: switchPending } = useSwitchChain();
  const activeChainId = useChainId();
  const primaryConnector = connectors?.[0];
  const publicClient = usePublicClient();
  const { writeContractAsync } = useWriteContract();

  const escrowAddress = process.env.NEXT_PUBLIC_ESCROW_ADDRESS as
    | `0x${string}`
    | undefined;
  const domainId = BigInt(process.env.NEXT_PUBLIC_DOMAIN ?? '1');
  const appId = BigInt(process.env.NEXT_PUBLIC_APP_ID ?? '1');

  const escrowAbi = [
    {
      type: 'function',
      name: 'deposit',
      inputs: [
        { name: 'commitment', type: 'bytes32' },
        { name: 'recipient', type: 'address' },
      ],
      outputs: [],
      stateMutability: 'payable',
    },
    {
      type: 'function',
      name: 'finalize',
      inputs: [
        { name: 'publicInputs', type: 'uint256[7]' },
        { name: 'deadline', type: 'uint256' },
        { name: 'authorization', type: 'bytes' },
      ],
      outputs: [],
      stateMutability: 'nonpayable',
    },
    {
      type: 'function',
      name: 'getLastRoot',
      inputs: [],
      outputs: [{ name: '', type: 'bytes32' }],
      stateMutability: 'view',
    },
    {
      type: 'function',
      name: 'nextIndex',
      inputs: [],
      outputs: [{ name: '', type: 'uint32' }],
      stateMutability: 'view',
    },
    {
      type: 'function',
      name: 'isKnownRoot',
      inputs: [{ name: 'root', type: 'bytes32' }],
      outputs: [{ name: '', type: 'bool' }],
      stateMutability: 'view',
    },
  ] as const;

  const updatedAt = useMemo(
    () => (proofStatus !== 'idle' ? new Date().toISOString() : undefined),
    [proofStatus],
  );

  useEffect(() => {
    if (isConnected && address && !recipient) {
      setRecipient(address);
    }
  }, [isConnected, address, recipient]);

  useEffect(() => {
    let active = true;
    const pollMsRaw = Number(process.env.NEXT_PUBLIC_INDEXER_POLL_INTERVAL_MS || '10000');
    const pollMs = Number.isFinite(pollMsRaw) && pollMsRaw > 0 ? Math.floor(pollMsRaw) : 10_000;
    const refresh = async () => {
      try {
        const response = await fetch('/api/commitments?statusOnly=1');
        const data = await response.json();
        if (!active || !response.ok) return;
        setIndexerMeta({
          commitmentCount: Number(data.commitmentCount || 0),
          releasedCount: Number(data.releasedCount || 0),
          lastScannedBlock: String(data.lastScannedBlock || '0'),
          latestBlock: String(data.latestBlock || '0'),
          lag: Number(data.lag || 0),
          synced: Boolean(data.synced),
          updatedAt: String(data.updatedAt || ''),
        });
      } catch {
        // keep old state if polling fails temporarily
      }
    };
    void refresh();
    const timer = setInterval(() => {
      void refresh();
    }, pollMs);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const shortAddress =
    address ? `${address.slice(0, 7)}…${address.slice(-4)}` : '';
  const availableChains = chains?.length
    ? chains
    : [
        { id: 8453, name: 'Base' },
        { id: 84532, name: 'Base Sepolia' },
      ];

  const copy = {
    zh: {
      nav: {
        network: '网络',
        connect: '连接钱包',
        disconnect: shortAddress,
        locale: '中文',
        clearCache: '重新扫描',
      },
      hero: {
        title: 'ZK Escrow Release',
        subtitle:
          '不是 Mixer，不提供匿名提款。Proof 仅用于授权解锁，收款地址在 deposit 阶段锁定。',
        note:
          '本教程因锁定取款地址与 deposit 地址为同一地址，因此不是 Mixer，但工作原理与 Mixer 相同，仅用于教学展示。',
        badges: ['Authorization‑only', 'Recipient locked at deposit', 'Browser proving'],
      },
      tabs: {
        deposit: '存款',
        withdraw: '取款',
      },
      deposit: {
        amountLabel: '存款金额 (ETH)',
        recipientLabel: '收款地址 (绑定)',
        credentialLabel: '凭证 / Hash',
        credentialPlaceholder: '存款成功后自动生成',
        credentialHint: '存款时生成的凭证用于取款证明，请离线保存。',
        copy: '复制',
        depositAction: '存款并锁定地址',
        connectAction: '连接钱包',
        missingRecipient: '请先填写收款地址。',
        generated: '已生成凭证，请复制保存。',
        copied: '凭证已复制。',
      },
      withdraw: {
        credentialLabel: '凭证 / Hash',
        credentialPlaceholder: '输入存款时生成的凭证',
        credentialRequired: '请先输入凭证。',
        unlock: '解锁',
        hint: '流程接入后端与链上后可解锁这些操作。',
      },
      stats: {
        title: '统计数据',
        hint: '链上数据接入后展示。',
        totalDeposits: '合约累计存款',
        released: '已释放笔数',
        syncStatus: '索引同步',
        synced: '已同步',
        syncing: '同步中',
        indexHeight: '索引高度',
        lag: '延迟区块',
        updatedAt: '更新时间',
      },
      proof: {
        title: 'Proof 状态',
        status: {
          idle: '未提交',
          pending: '待验证',
          verified: '已验证',
          finalized: '已完成',
        },
        consumption: {
          idle: '未就绪',
          proof_ready: '可执行',
          action_submitting: '执行中',
          action_done: '已完成',
        },
        updatedAtLabel: '更新时间',
        statusLabel: '状态',
        consumptionLabel: '消费阶段',
        waitingHint: '等待提交证明后更新。',
        errorLabel: '错误',
      },
    },
    en: {
      nav: {
        network: 'Network',
        connect: 'Connect Wallet',
        disconnect: shortAddress,
        locale: 'EN',
        clearCache: 'Rescan',
      },
      hero: {
        title: 'ZK Escrow Release',
        subtitle:
          'Not a mixer. Proof only authorizes release. Recipient is locked at deposit.',
        note:
          'This tutorial locks the withdraw address to the deposit address, so it is not a mixer. The mechanism mirrors a mixer and is for education only.',
        badges: ['Authorization‑only', 'Recipient locked at deposit', 'Browser proving'],
      },
      tabs: {
        deposit: 'Deposit',
        withdraw: 'Withdraw',
      },
      deposit: {
        amountLabel: 'Deposit Amount (ETH)',
        recipientLabel: 'Recipient (locked)',
        credentialLabel: 'Credential / Hash',
        credentialPlaceholder: 'Auto-generated after deposit',
        credentialHint: 'Save this credential for withdrawal proof.',
        copy: 'Copy',
        depositAction: 'Deposit & Lock',
        connectAction: 'Connect Wallet',
        missingRecipient: 'Please enter a recipient address.',
        generated: 'Credential generated. Please copy it.',
        copied: 'Credential copied.',
      },
      withdraw: {
        credentialLabel: 'Credential / Hash',
        credentialPlaceholder: 'Paste the deposit credential',
        credentialRequired: 'Enter credential before unlock.',
        unlock: 'Unlock',
        hint: 'Actions will activate after backend and chain wiring.',
      },
      stats: {
        title: 'Stats',
        hint: 'Displayed after on-chain data is wired.',
        totalDeposits: 'Total Deposits',
        released: 'Total Released',
        syncStatus: 'Indexer Sync',
        synced: 'Synced',
        syncing: 'Syncing',
        indexHeight: 'Indexed Height',
        lag: 'Lag Blocks',
        updatedAt: 'Updated At',
      },
      proof: {
        title: 'Proof Status',
        status: {
          idle: 'Idle',
          pending: 'Pending',
          verified: 'Verified',
          finalized: 'Finalized',
        },
        consumption: {
          idle: 'Not ready',
          proof_ready: 'Ready',
          action_submitting: 'Submitting',
          action_done: 'Done',
        },
        updatedAtLabel: 'Updated',
        statusLabel: 'Status',
        consumptionLabel: 'Consumption',
        waitingHint: 'Waiting for proof submission.',
        errorLabel: 'Error',
      },
    },
  } as const;

  const t = copy[locale];

  const handleClearCache = () => {
    void (async () => {
      await fetch('/api/commitments?reset=1');
      const statusResp = await fetch('/api/commitments?statusOnly=1');
      const statusData = await statusResp.json();
      if (statusResp.ok) {
        setIndexerMeta({
          commitmentCount: Number(statusData.commitmentCount || 0),
          releasedCount: Number(statusData.releasedCount || 0),
          lastScannedBlock: String(statusData.lastScannedBlock || '0'),
          latestBlock: String(statusData.latestBlock || '0'),
          lag: Number(statusData.lag || 0),
          synced: Boolean(statusData.synced),
          updatedAt: String(statusData.updatedAt || ''),
        });
      }
    })();
    setError(undefined);
    setProofStatus('idle');
    setConsumptionStage('idle');
  };

  const toHex32 = (value: bigint) =>
    (`0x${value.toString(16).padStart(64, '0')}` as `0x${string}`);
  const FIELD_SIZE =
    BigInt('21888242871839275222246405745257275088548364400416034343698204186575808495617');

  const fetchCommitments = async () => {
    const response = await fetch('/api/commitments');
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || 'commitment sync failed');
    }
    setIndexerMeta({
      commitmentCount: Number(data.commitmentCount || 0),
      releasedCount: Number(data.releasedCount || 0),
      lastScannedBlock: String(data.lastScannedBlock || '0'),
      latestBlock: String(data.latestBlock || '0'),
      lag: Number(data.lag || 0),
      synced: Boolean(data.synced),
      updatedAt: String(data.updatedAt || ''),
    });
    if (!Array.isArray(data.commitments)) {
      throw new Error('Invalid commitments payload');
    }
    return (data.commitments as string[]).map((value) => BigInt(value));
  };

  const generateCredential = () => {
    if (typeof window === 'undefined' || !window.crypto) {
      return createCredential();
    }
    return createCredential();
  };

  const handleDeposit = () => {
    void (async () => {
      const isRpcTransportError = (message: string) =>
        /cors|failed to fetch|429|too many requests|timeout/i.test(message);
      try {
        setError(undefined);
        setDepositNotice(undefined);
        if (!isConnected) {
          if (primaryConnector) {
            connect({ connector: primaryConnector });
          }
          return;
        }
        if (!escrowAddress) {
          setError('Missing NEXT_PUBLIC_ESCROW_ADDRESS');
          return;
        }
        if (!recipient || !isAddress(recipient)) {
          setDepositNotice(t.deposit.missingRecipient);
          return;
        }
        setDepositing(true);
        const generated = generateCredential();
        const { commitment } = await computeCommitment(
          generated.nullifier,
          generated.secret,
        );
        if (commitment >= FIELD_SIZE) {
          throw new Error('Commitment outside field');
        }
        const commitmentHex = toHex32(commitment);
        if (publicClient) {
          try {
            await publicClient.simulateContract({
              address: escrowAddress,
              abi: escrowAbi,
              functionName: 'deposit',
              args: [commitmentHex, recipient],
              value: parseEther(amount || '0'),
              account: address,
            });
          } catch (err) {
            const message =
              (err as { shortMessage?: string })?.shortMessage ||
              (err instanceof Error ? err.message : 'Deposit simulation failed');
            if (!isRpcTransportError(message)) {
              throw new Error(message);
            }
            console.warn('[deposit] simulation skipped due rpc transport issue:', message);
          }
        }
        const txHash = await writeContractAsync({
          address: escrowAddress,
          abi: escrowAbi,
          functionName: 'deposit',
          args: [commitmentHex, recipient],
          value: parseEther(amount || '0'),
        });
        setCredential(generated.credential);
        setDepositNotice(t.deposit.generated);
        try {
          const receipt = await publicClient?.waitForTransactionReceipt({ hash: txHash });
          if (receipt?.blockNumber && receipt.blockNumber > BigInt(0)) {
            await fetch('/api/commitments?reset=1');
          }
        } catch (err) {
          const message =
            (err as { shortMessage?: string })?.shortMessage ||
            (err instanceof Error ? err.message : 'waitForTransactionReceipt failed');
          // Tx is already sent once writeContractAsync resolves; do not lose credential on receipt polling errors.
          console.warn('[deposit] receipt polling failed:', message);
        }

      } catch (err) {
        const message = err instanceof Error ? err.message : 'Deposit failed';
        setError(message);
      } finally {
        setDepositing(false);
      }
    })();
  };

  const handleCopyCredential = async () => {
    if (!credential || typeof navigator === 'undefined') return;
    await navigator.clipboard.writeText(credential);
    setDepositNotice(t.deposit.copied);
  };

  const handleUnlock = () => {
    void (async () => {
      const runId = ++unlockRunRef.current;
      const ensureRunActive = () => {
        if (unlockRunRef.current !== runId) {
          throw new Error('Unlock flow superseded by a newer request');
        }
      };
      try {
        ensureRunActive();
        setError(undefined);
        setProofStatus('idle');
        setConsumptionStage('idle');
        if (!escrowAddress) {
          setError('Missing NEXT_PUBLIC_ESCROW_ADDRESS');
          return;
        }
        if (!withdrawCredential.trim()) {
          setError(t.withdraw.credentialRequired);
          return;
        }
        if (!isConnected) {
          if (primaryConnector) {
            connect({ connector: primaryConnector });
          }
          return;
        }
        setUnlocking(true);
        const commitments = await fetchCommitments();
        ensureRunActive();
        if (publicClient) {
          const totalLeaves = await publicClient.readContract({
            address: escrowAddress,
            abi: escrowAbi,
            functionName: 'nextIndex',
          });
          if (commitments.length < Number(totalLeaves)) {
            throw new Error(
              `Local scan missing deposits (found ${commitments.length} of ${totalLeaves}). Update NEXT_PUBLIC_DEPLOY_BLOCK and rescan.`,
            );
          }
        }
        const parsed = parseCredential(withdrawCredential);
        const { commitment } = await computeCommitment(
          parsed.nullifier,
          parsed.secret,
        );
        const leafIndex = commitments.findIndex((c) => c === commitment);
        if (leafIndex < 0) {
          throw new Error('Commitment not found on chain');
        }

        const timestamp = BigInt(Math.floor(Date.now() / 1000));
        const bundle = await proveEscrow({
          credential: withdrawCredential,
          leaves: commitments,
          leafIndex,
          domain: domainId,
          appId,
          chainId: BigInt(activeChainId),
          timestamp,
        });
        ensureRunActive();
        if (publicClient) {
          const proofRoot = `0x${BigInt(bundle.publicInputs[0]).toString(16).padStart(64, '0')}` as `0x${string}`;
          const known = await publicClient.readContract({
            address: escrowAddress,
            abi: escrowAbi,
            functionName: 'isKnownRoot',
            args: [proofRoot],
          });
          if (!known) {
            const lastRoot = await publicClient.readContract({
              address: escrowAddress,
              abi: escrowAbi,
              functionName: 'getLastRoot',
            });
            throw new Error(
              `Local tree root mismatch. local=${proofRoot} chain=${lastRoot}. Clear cache and rescan.`,
            );
          }
        }

        const proofChainId = Number(bundle.publicInputs[5]);
        if (!Number.isFinite(proofChainId)) {
          throw new Error('Invalid chainId in proof');
        }
        if (proofChainId !== activeChainId) {
          throw new Error(
            `chainId mismatch (wallet=${activeChainId}, proof=${proofChainId})`,
          );
        }

        const submitRes = await fetch('/api/submit-proof', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            proofId: `proof_${Date.now()}`,
            proof: bundle.proof,
            publicInputs: bundle.publicInputs,
            appId: appId.toString(),
            domain: domainId.toString(),
            userAddr: address,
            chainId: proofChainId,
            timestamp: Number(timestamp),
            antiReplay: {
              nullifier: bundle.nullifierHash.toString(),
            },
          }),
        });
        const submitData = await submitRes.json();
        if (!submitRes.ok) {
          const details =
            typeof submitData === 'object' && submitData !== null
              ? JSON.stringify(submitData)
              : String(submitData);
          throw new Error(
            `submit-proof failed: ${submitData.error || 'unknown'} | details=${details}`,
          );
        }
        ensureRunActive();
        setProofStatus('pending');
        let status: ProofStatus = 'pending';
        let rawStatus = 'unknown';
        let attempts = 0;
        const { attempts: maxAttempts, intervalMs } = getKurierPollingConfig();
        while (attempts < maxAttempts) {
          await new Promise((r) => setTimeout(r, intervalMs));
          const statusRes = await fetch(
            `/api/proof-status?proofId=${submitData.proofId}`,
          );
          const statusData = await statusRes.json();
          if (!statusRes.ok) {
            throw new Error(statusData.error || 'proof-status failed');
          }
          ensureRunActive();
          const nextStatusRaw = String(statusData.status || '').toLowerCase();
          const nextStatus: ProofStatus =
            nextStatusRaw === 'pending' ||
            nextStatusRaw === 'verified' ||
            nextStatusRaw === 'finalized'
              ? (nextStatusRaw as ProofStatus)
              : 'pending';
          status = nextStatus;
          rawStatus = String(statusData.rawStatus ?? '').toLowerCase();
          setProofStatus(nextStatus);
          attempts += 1;
          if (status === 'finalized') {
            break;
          }
        }
        if (status !== 'finalized') {
          throw new Error(`Proof not finalized yet (rawStatus=${rawStatus || 'unknown'})`);
        }

        setConsumptionStage('proof_ready');
        ensureRunActive();
        const publicInputs = bundle.publicInputs.map((v) => BigInt(v));
        if (publicInputs.length !== 7) {
          throw new Error(`publicInputs length mismatch (expected=7, got=${publicInputs.length})`);
        }
        const publicInputsTuple = publicInputs as [
          bigint,
          bigint,
          bigint,
          bigint,
          bigint,
          bigint,
          bigint,
        ];
        const authRes = await fetch('/api/authorize-finalize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            proofId: submitData.proofId,
            publicInputs: bundle.publicInputs,
            userAddr: address,
          }),
        });
        const authData = await authRes.json();
        if (!authRes.ok) {
          throw new Error(authData.error || 'authorize-finalize failed');
        }
        const signature = String(authData.signature || '');
        const deadline = BigInt(authData.deadline);
        if (!signature || signature === '0x') {
          throw new Error('Missing finalize authorization signature');
        }
        if (publicClient) {
          try {
            await publicClient.simulateContract({
              address: escrowAddress,
              abi: escrowAbi,
              functionName: 'finalize',
              args: [
                publicInputsTuple,
                deadline,
                signature as `0x${string}`,
              ],
              account: address,
            });
          } catch (err) {
            const message =
              (err as { shortMessage?: string })?.shortMessage ||
              (err instanceof Error ? err.message : 'Finalize simulation failed');
            throw new Error(message);
          }
        }
        setConsumptionStage('action_submitting');
        ensureRunActive();
        const txHash = await writeContractAsync({
          address: escrowAddress,
          abi: escrowAbi,
          functionName: 'finalize',
          args: [
            publicInputsTuple,
            deadline,
            signature as `0x${string}`,
          ],
        });
        await publicClient?.waitForTransactionReceipt({ hash: txHash });
        setConsumptionStage('action_done');
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unlock failed';
        setError(message);
      } finally {
        setUnlocking(false);
      }
    })();
  };

  return (
    <main className="app-shell">
      <div className="container">
        <nav className="nav">
          <div className="nav-left">
            <div className="logo">
              <span className="logo-mark" />
              <span>ZK Escrow Lab</span>
            </div>
            <div className="nav-links" />
          </div>

          <div className="nav-actions">
            <div className="pill">
              <span style={{ fontSize: 12 }}>{t.nav.network}</span>
              <select
                className="select compact"
                value={activeChainId}
                onChange={(e) => switchChain({ chainId: Number(e.target.value) })}
                disabled={switchPending || !isConnected}
              >
                {availableChains.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <button
              className="btn btn-ghost"
              type="button"
              onClick={() => setLocale(locale === 'zh' ? 'en' : 'zh')}
            >
              {locale === 'zh' ? 'EN' : '中文'}
            </button>

            <button className="btn btn-ghost" type="button" onClick={handleClearCache}>
              {t.nav.clearCache}
            </button>

            {isConnected ? (
              <button className="btn btn-ghost" onClick={() => disconnect()}>
                {t.nav.disconnect}
              </button>
            ) : (
              <button
                className="btn btn-ghost"
                onClick={() => primaryConnector && connect({ connector: primaryConnector })}
                disabled={connectPending || !primaryConnector}
              >
                {t.nav.connect}
              </button>
            )}
          </div>
        </nav>

        <header className="hero reveal">
          <h1>{t.hero.title}</h1>
          <p>{t.hero.subtitle}</p>
          <p style={{ marginTop: 8, color: 'var(--fg-2)' }}>{t.hero.note}</p>
          <div className="hero-badges">
            {t.hero.badges.map((badge) => (
              <span key={badge} className="badge">
                {badge}
              </span>
            ))}
          </div>
        </header>

        <section className="main-grid">
          <div className="panel reveal">
            <div className="tabs">
                <button
                  type="button"
                  className="tab"
                  data-active={activeTab === 'deposit'}
                  onClick={() => setActiveTab('deposit')}
                >
                  {t.tabs.deposit}
                </button>
                <button
                  type="button"
                  className="tab"
                  data-active={activeTab === 'withdraw'}
                  onClick={() => setActiveTab('withdraw')}
                >
                  {t.tabs.withdraw}
                </button>
              </div>

              <div className="panel-body">
                {activeTab === 'deposit' ? (
                  <div>
                    <div className="form-grid">
                      <div>
                        <div className="label">{t.deposit.amountLabel}</div>
                        <input
                          className="input"
                          type="number"
                          placeholder="0.1"
                          value={amount}
                          onChange={(e) => setAmount(e.target.value)}
                        />
                      </div>
                      <div>
                        <div className="label">{t.deposit.recipientLabel}</div>
                        <input
                          className="input"
                          placeholder="0x..."
                          value={recipient}
                          onChange={(e) => setRecipient(e.target.value)}
                        />
                      </div>
                      <div>
                        <div className="label">{t.deposit.credentialLabel}</div>
                        <div className="input-row">
                          <input
                            className="input"
                            placeholder={t.deposit.credentialPlaceholder}
                            value={credential}
                            readOnly
                          />
                          <button
                            className="btn btn-ghost"
                            type="button"
                            onClick={handleCopyCredential}
                            disabled={!credential}
                          >
                            {t.deposit.copy}
                          </button>
                        </div>
                        <div className="hint">{t.deposit.credentialHint}</div>
                      </div>
                    </div>

                  <div className="action-row">
                    <button
                      className="btn btn-primary"
                      onClick={handleDeposit}
                      disabled={depositing || (isConnected && !recipient)}
                    >
                      {isConnected ? t.deposit.depositAction : t.deposit.connectAction}
                    </button>
                    {depositNotice && <div className="hint">{depositNotice}</div>}
                  </div>
                </div>
              ) : (
                <div>
                  <div className="form-grid">
                    <div>
                      <div className="label">{t.withdraw.credentialLabel}</div>
                      <input
                        className="input"
                        placeholder={t.withdraw.credentialPlaceholder}
                        value={withdrawCredential}
                        onChange={(e) => setWithdrawCredential(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="action-row">
                    <button
                      className="btn btn-primary"
                      disabled={!isConnected || unlocking}
                      onClick={handleUnlock}
                    >
                      {unlocking ? `${t.withdraw.unlock}...` : t.withdraw.unlock}
                    </button>
                  </div>
                    <div className="hint" style={{ marginTop: 10 }}>
                      {t.withdraw.hint}
                    </div>
                  </div>
                )}
              </div>
            </div>

          <aside className="stack">
            <section className="panel reveal" style={{ padding: 18 }}>
              <h3 style={{ marginTop: 0 }}>{t.stats.title}</h3>
              <div className="hint">{t.stats.hint}</div>
              <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
                <div className="pill" style={{ justifyContent: 'space-between' }}>
                  <span>{t.stats.totalDeposits}</span>
                  <span>{indexerMeta ? indexerMeta.commitmentCount : '—'}</span>
                </div>
                <div className="pill" style={{ justifyContent: 'space-between' }}>
                  <span>{t.stats.released}</span>
                  <span>{indexerMeta ? indexerMeta.releasedCount : '—'}</span>
                </div>
                <div className="pill" style={{ justifyContent: 'space-between' }}>
                  <span>{t.stats.syncStatus}</span>
                  <span>
                    {indexerMeta
                      ? indexerMeta.synced
                        ? t.stats.synced
                        : t.stats.syncing
                      : '—'}
                  </span>
                </div>
                <div className="pill" style={{ justifyContent: 'space-between' }}>
                  <span>{t.stats.indexHeight}</span>
                  <span>
                    {indexerMeta
                      ? `${indexerMeta.lastScannedBlock}/${indexerMeta.latestBlock}`
                      : '—'}
                  </span>
                </div>
                <div className="pill" style={{ justifyContent: 'space-between' }}>
                  <span>{t.stats.lag}</span>
                  <span>{indexerMeta ? indexerMeta.lag : '—'}</span>
                </div>
                <div className="pill" style={{ justifyContent: 'space-between' }}>
                  <span>{t.stats.updatedAt}</span>
                  <span>
                    {indexerMeta?.updatedAt
                      ? new Date(indexerMeta.updatedAt).toLocaleTimeString()
                      : '—'}
                  </span>
                </div>
              </div>
            </section>

            <ProofStatusPanel
              status={proofStatus}
              consumptionStage={consumptionStage}
              updatedAt={updatedAt}
              error={error}
              labels={t.proof}
            />
          </aside>
        </section>
      </div>
    </main>
  );
};

export default EscrowPage;
