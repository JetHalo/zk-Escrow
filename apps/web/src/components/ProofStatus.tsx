import React from 'react';
import type { ProofStatus } from '../zk/escrow/schemas';

export type ConsumptionStage =
  | 'aggregated_ready'
  | 'action_submitting'
  | 'action_done';

export type ProofStatusProps = {
  status: ProofStatus | 'idle';
  consumptionStage: ConsumptionStage | 'idle';
  updatedAt?: string;
  error?: string;
  labels?: {
    title: string;
    status: Record<ProofStatus | 'idle', string>;
    consumption: Record<ConsumptionStage | 'idle', string>;
    updatedAtLabel: string;
    statusLabel: string;
    consumptionLabel: string;
    waitingHint: string;
    errorLabel: string;
  };
};

const defaultStatusLabel: Record<ProofStatus | 'idle', string> = {
  idle: '未提交',
  pending: '待验证',
  verified: '已验证',
  aggregated: '已聚合',
};

const defaultConsumptionLabel: Record<ConsumptionStage | 'idle', string> = {
  idle: '未就绪',
  aggregated_ready: '可执行',
  action_submitting: '执行中',
  action_done: '已完成',
};

const defaultLabels = {
  title: 'Proof 状态',
  status: defaultStatusLabel,
  consumption: defaultConsumptionLabel,
  updatedAtLabel: '更新时间',
  statusLabel: '状态',
  consumptionLabel: '消费阶段',
  waitingHint: '等待提交证明后更新。',
  errorLabel: '错误',
};

const statusClass = (status: ProofStatus | 'idle') => {
  switch (status) {
    case 'pending':
      return 'status-pending';
    case 'verified':
      return 'status-verified';
    case 'aggregated':
      return 'status-aggregated';
    default:
      return 'status-idle';
  }
};

export default function ProofStatusPanel({
  status,
  consumptionStage,
  updatedAt,
  error,
  labels,
}: ProofStatusProps) {
  const resolvedLabels = labels ?? defaultLabels;
  return (
    <section className="panel reveal" style={{ padding: 18 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          marginBottom: 12,
        }}
      >
        <h3 style={{ margin: 0 }}>{resolvedLabels.title}</h3>
        <span className={`status-pill ${statusClass(status)}`}>
          {resolvedLabels.status[status]}
        </span>
      </div>

      <div style={{ display: 'grid', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="status-dot" />
          <span className="label">{resolvedLabels.statusLabel}</span>
          <span className={statusClass(status)}>
            {resolvedLabels.status[status]}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="status-dot" />
          <span className="label">{resolvedLabels.consumptionLabel}</span>
          <span>{resolvedLabels.consumption[consumptionStage]}</span>
        </div>
        {updatedAt && (
          <div className="hint">
            {resolvedLabels.updatedAtLabel}：{updatedAt}
          </div>
        )}
        {status === 'idle' && (
          <div className="hint">{resolvedLabels.waitingHint}</div>
        )}
      </div>

      {error && (
        <div style={{ marginTop: 12, color: '#f87171' }}>
          {resolvedLabels.errorLabel}：{error}
        </div>
      )}
    </section>
  );
}
