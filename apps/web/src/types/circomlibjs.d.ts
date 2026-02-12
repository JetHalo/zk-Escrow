declare module 'circomlibjs' {
  export type CircomField = {
    toObject(value: unknown): bigint;
  };

  export type PedersenHash = {
    hash(input: Uint8Array): unknown;
  };

  export type Babyjub = {
    unpackPoint(point: unknown): [unknown, ...unknown[]];
    F: CircomField;
  };

  export type MimcSponge = {
    multiHash(inputs: bigint[]): unknown;
    F: CircomField;
  };

  export function buildPedersenHash(): Promise<PedersenHash>;
  export function buildBabyjub(): Promise<Babyjub>;
  export function buildMimcSponge(): Promise<MimcSponge>;
}
