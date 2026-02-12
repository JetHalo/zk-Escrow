declare module 'node:sqlite' {
  export class DatabaseSync {
    constructor(filename?: string);
    exec(sql: string): void;
    prepare(sql: string): {
      run(...args: unknown[]): void;
      get(...args: unknown[]): unknown;
      all(...args: unknown[]): unknown[];
    };
  }
}
