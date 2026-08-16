import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Container } from 'inversify';
import { TYPES } from '../src/types';
import { CounterService, type ICounterService } from '../src/services/counter.service';
import type { IStorageService } from '../src/services/storage.service';
import type { ILogger } from '../src/services/logger.service';

/**
 * Unit tests for the service layer. The real CounterService runs, but both of
 * its dependencies (storage, logger) are mocks bound into a test container.
 * No Cloudflare runtime, no Durable Object storage — pure logic under test.
 */

function createMockStorage(): IStorageService & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    get: vi.fn(async (key: string) => data.get(key)) as IStorageService['get'],
    put: vi.fn(async (key: string, value: unknown) => {
      data.set(key, value);
    }),
    delete: vi.fn(async (key: string) => data.delete(key)),
  };
}

function createMockLogger(): ILogger {
  return { info: vi.fn(), error: vi.fn() };
}

describe('CounterService (mocked dependencies via container)', () => {
  let container: Container;
  let storage: ReturnType<typeof createMockStorage>;
  let logger: ILogger;

  beforeEach(() => {
    storage = createMockStorage();
    logger = createMockLogger();

    // Test composition root: same tokens as production, mock implementations.
    container = new Container();
    container.bind<IStorageService>(TYPES.StorageService).toConstantValue(storage);
    container.bind<ILogger>(TYPES.Logger).toConstantValue(logger);
    container.bind<ICounterService>(TYPES.CounterService).to(CounterService);
  });

  it('resolves CounterService with mocks injected', () => {
    const service = container.get<ICounterService>(TYPES.CounterService);
    expect(service).toBeInstanceOf(CounterService);
  });

  it('returns 0 when storage is empty', async () => {
    const service = container.get<ICounterService>(TYPES.CounterService);
    await expect(service.get()).resolves.toEqual({ value: 0 });
    expect(storage.get).toHaveBeenCalledWith('counter:value');
  });

  it('increments and persists through the injected storage', async () => {
    const service = container.get<ICounterService>(TYPES.CounterService);
    await expect(service.increment()).resolves.toEqual({ value: 1 });
    await expect(service.increment(4)).resolves.toEqual({ value: 5 });
    expect(storage.data.get('counter:value')).toBe(5);
    expect(logger.info).toHaveBeenCalledWith('counter incremented', { from: 1, to: 5 });
  });

  it('rejects non-positive or non-integer increments', async () => {
    const service = container.get<ICounterService>(TYPES.CounterService);
    await expect(service.increment(0)).rejects.toThrow(RangeError);
    await expect(service.increment(-3)).rejects.toThrow(RangeError);
    await expect(service.increment(1.5)).rejects.toThrow(RangeError);
    expect(storage.put).not.toHaveBeenCalled();
  });

  it('resets to zero', async () => {
    storage.data.set('counter:value', 42);
    const service = container.get<ICounterService>(TYPES.CounterService);
    await expect(service.reset()).resolves.toEqual({ value: 0 });
    expect(storage.data.get('counter:value')).toBe(0);
  });

  it('supports rebinding a single dependency (mock substitution proof)', async () => {
    // Swap only the storage binding for one that always fails; CounterService
    // itself is untouched — the container wires the new dependency in.
    const failingStorage: IStorageService = {
      get: vi.fn(async () => {
        throw new Error('storage unavailable');
      }),
      put: vi.fn(),
      delete: vi.fn(async () => false),
    };
    container.rebind<IStorageService>(TYPES.StorageService).toConstantValue(failingStorage);

    const service = container.get<ICounterService>(TYPES.CounterService);
    await expect(service.get()).rejects.toThrow('storage unavailable');
  });
});
