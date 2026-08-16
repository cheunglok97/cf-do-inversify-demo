import type { Container } from 'inversify';
import { createOrderContainer } from './container';
import { TYPES } from './types';
import { NotFoundError, UnauthorizedError } from './errors';
import type { IAuthService } from './services/auth.service';
import type { IOrderService, OrderItem } from './services/order.service';
import type { Env } from './env';

/**
 * Order Durable Object. Same THIN-handler discipline as CounterDO:
 * authenticate → parse → delegate to the service → serialize. Auth runs
 * before any domain call, so a rejected token never touches OrderService.
 */
export class OrderDO {
  private readonly container: Container;

  constructor(
    state: DurableObjectState,
    _env: Env,
    containerFactory: (storage: DurableObjectStorage) => Container = createOrderContainer,
  ) {
    this.container = containerFactory(state.storage);
  }

  async fetch(request: Request): Promise<Response> {
    const auth = this.container.get<IAuthService>(TYPES.AuthService);
    const orders = this.container.get<IOrderService>(TYPES.OrderService);
    const url = new URL(request.url);

    try {
      const principal = await auth.authenticate(request.headers.get('authorization'));

      if (request.method === 'POST' && url.pathname === '/orders') {
        const body = (await request.json()) as { items?: OrderItem[] };
        return json(await orders.createOrder(principal.subject, body.items ?? []), 201);
      }
      if (request.method === 'GET' && url.pathname === '/orders') {
        return json(await orders.listOrders());
      }
      const idMatch = url.pathname.match(/^\/orders\/([^/]+)$/);
      if (request.method === 'GET' && idMatch?.[1]) {
        return json(await orders.getOrder(idMatch[1]));
      }
      return json({ error: 'not found' }, 404);
    } catch (err) {
      return mapError(err);
    }
  }
}

function mapError(err: unknown): Response {
  if (err instanceof UnauthorizedError) {
    return json({ error: err.message }, 401);
  }
  if (err instanceof NotFoundError) {
    return json({ error: err.message }, 404);
  }
  if (err instanceof RangeError) {
    return json({ error: err.message }, 400);
  }
  throw err;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
