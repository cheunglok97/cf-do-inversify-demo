import type { Container } from 'inversify';
import { createContainer } from './container';
import { TYPES } from './types';
import type { ICounterService } from './services/counter.service';

export type { Env } from './env';
import type { Env } from './env';

/**
 * Durable Object class. Every route branch is a THIN handler:
 * parse request -> resolve service from container -> serialize response.
 * No business logic lives here — that is the whole point of the demo.
 *
 * The container factory is a constructor seam: production uses the default
 * `createContainer`, tests pass a factory that returns a container with
 * mocked services.
 */
export class CounterDO {
  private readonly container: Container;

  constructor(
    state: DurableObjectState,
    _env: Env,
    containerFactory: (storage: DurableObjectStorage) => Container = createContainer,
  ) {
    this.container = containerFactory(state.storage);
  }

  async fetch(request: Request): Promise<Response> {
    const counter = this.container.get<ICounterService>(TYPES.CounterService);
    const url = new URL(request.url);

    try {
      if (request.method === 'GET' && url.pathname === '/counter') {
        return json(await counter.get());
      }
      if (request.method === 'POST' && url.pathname === '/counter/increment') {
        const by = url.searchParams.has('by') ? Number(url.searchParams.get('by')) : undefined;
        return json(await counter.increment(by));
      }
      if (request.method === 'POST' && url.pathname === '/counter/reset') {
        return json(await counter.reset());
      }
      return json({ error: 'not found' }, 404);
    } catch (err) {
      if (err instanceof RangeError) {
        return json({ error: err.message }, 400);
      }
      throw err;
    }
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
