import {
  Deposited as DepositedEvent,
  Finalized as FinalizedEvent,
} from '../generated/ZKEscrowRelease/ZKEscrowRelease';
import { Deposit, Finalization } from '../generated/schema';

export function handleDeposited(event: DepositedEvent): void {
  const entity = new Deposit(
    event.transaction.hash.toHexString() + '-' + event.logIndex.toString(),
  );

  entity.escrow = event.address.toHexString().toLowerCase();
  entity.commitment = event.params.commitment.toHexString();
  entity.recipient = event.params.recipient.toHexString().toLowerCase();
  entity.amountWei = event.params.amount.toString();
  entity.blockNumber = event.block.number;
  entity.logIndex = event.logIndex;
  entity.txHash = event.transaction.hash.toHexString();
  entity.timestamp = event.block.timestamp;

  entity.save();
}

export function handleFinalized(event: FinalizedEvent): void {
  const entity = new Finalization(
    event.transaction.hash.toHexString() + '-' + event.logIndex.toString(),
  );

  entity.escrow = event.address.toHexString().toLowerCase();
  entity.nullifierHash = event.params.nullifierHash.toHexString();
  entity.recipient = event.params.recipient.toHexString().toLowerCase();
  entity.amountWei = event.params.amount.toString();
  entity.blockNumber = event.block.number;
  entity.logIndex = event.logIndex;
  entity.txHash = event.transaction.hash.toHexString();
  entity.timestamp = event.block.timestamp;

  entity.save();
}
