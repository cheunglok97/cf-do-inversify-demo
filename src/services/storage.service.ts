import { injectable } from 'inversify';

/**
 * Thin abstraction over Durable Object storage. Services depend on this
 * interface, never on `DurableObjectStorage` directly, so unit tests can
 * substitute an in-memory fake without any Cloudflare runtime.
 */
export interface IStorageService {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<boolean>;
}

/** Production implementation backed by the real DO storage API. */
@injectable()
export class DurableObjectStorageService implements IStorageService {
  constructor(private readonly storage: DurableObjectStorage) {}

  get<T>(key: string): Promise<T | undefined> {
    return this.storage.get<T>(key);
  }

  put<T>(key: string, value: T): Promise<void> {
    return this.storage.put(key, value);
  }

  delete(key: string): Promise<boolean> {
    return this.storage.delete(key);
  }
}
