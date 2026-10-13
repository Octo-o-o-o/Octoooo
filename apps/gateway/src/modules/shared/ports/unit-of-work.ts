export interface UnitOfWork {
  run<T>(operation: () => T): T;
  afterCommit(effect: () => void): void;
}
