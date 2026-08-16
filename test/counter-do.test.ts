import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Container } from 'inversify';
import { TYPES } from '../src/types';
import { CounterDO, type Env } from '../src/counter-do';
import type { ICounterService } from '../src/services/counter.service';

/**
 * Unit tests for the DO handler layer. The ENTIRE service is mocked — these
 * tests prove the handlers are pure HTTP plumbing, testable without real
 * Durable Object storage or any Cloudflare runtime.
 */

function createMockCounterService(): ICounterService {
  return {
    get: vi.fn(async () => ({ value: 7 })),
    increment: vi.fn(async (by = 1) => ({ value: 7 + by })),
    reset: vi.fn(async () => ({ value: 0 })),
  };
}

// The DO only touches `state.storage` to seed the container factory; the
// test factory ignores it, so a bare stub suffices.
const fakeState = { storage: {} } as unknown as DurableObjectState;
const fakeEnv = {} as Env;

describe('CounterDO handlers (whole service mocked via container factory)', () => {
  let service: ICounterService;
  let durableObject: CounterDO;

  beforeEach(() => {
    service = createMockCounterService();
    durableObject = new CounterDO(fakeState, fakeEnv, () => {
      const container = new Container();
      container.bind<ICounterService>(TYPES.CounterService).toConstantValue(service);
      return container;
    });
  });

  it('GET /counter delegates to service.get and serializes the result', async () => {
    const res = await durableObject.fetch(new Request('https://do.local/counter'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json');
    await expect(res.json()).resolves.toEqual({ value: 7 });
    expect(service.get).toHaveBeenCalledOnce();
  });

  it('POST /counter/increment delegates with default amount', async () => {
    const res = await durableObject.fetch(
      new Request('https://do.local/counter/increment', { method: 'POST' }),
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ value: 8 });
    expect(service.increment).toHaveBeenCalledWith(undefined);
  });

  it('POST /counter/increment?by=5 parses the query param', async () => {
    const res = await durableObject.fetch(
      new Request('https://do.local/counter/increment?by=5', { method: 'POST' }),
    );
    await expect(res.json()).resolves.toEqual({ value: 12 });
    expect(service.increment).toHaveBeenCalledWith(5);
  });

  it('POST /counter/reset delegates to service.reset', async () => {
    const res = await durableObject.fetch(
      new Request('https://do.local/counter/reset', { method: 'POST' }),
    );
    await expect(res.json()).resolves.toEqual({ value: 0 });
    expect(service.reset).toHaveBeenCalledOnce();
  });

  it('maps service RangeError to HTTP 400', async () => {
    vi.mocked(service.increment).mockRejectedValueOnce(new RangeError('bad amount'));
    const res = await durableObject.fetch(
      new Request('https://do.local/counter/increment?by=-1', { method: 'POST' }),
    );
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: 'bad amount' });
  });

  it('returns 404 for unknown routes without touching the service', async () => {
    const res = await durableObject.fetch(new Request('https://do.local/nope'));
    expect(res.status).toBe(404);
    expect(service.get).not.toHaveBeenCalled();
    expect(service.increment).not.toHaveBeenCalled();
    expect(service.reset).not.toHaveBeenCalled();
  });
});
