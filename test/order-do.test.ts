import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Container } from 'inversify';
import { TYPES } from '../src/types';
import { OrderDO } from '../src/order-do';
import { NotFoundError, UnauthorizedError } from '../src/errors';
import type { Env } from '../src/env';
import type { IAuthService, Principal } from '../src/services/auth.service';
import type { IOrderService, Order, OrderItem } from '../src/services/order.service';

const principal: Principal = { subject: 'user-1', roles: ['user'] };
const order: Order = { id: 'o1', customer: 'user-1', items: [{ sku: 'widget', quantity: 2 }] };

function createMockAuth(): IAuthService {
  return { authenticate: vi.fn(async () => principal) };
}

function createMockOrderService(): IOrderService {
  return {
    createOrder: vi.fn(async (customer: string, items: OrderItem[]) => ({
      id: 'o2',
      customer,
      items,
    })),
    listOrders: vi.fn(async () => [order]),
    getOrder: vi.fn(async () => order),
  };
}

const fakeState = { storage: {} } as unknown as DurableObjectState;
const fakeEnv = {} as Env;

describe('OrderDO handlers (auth + service mocked via container factory)', () => {
  let auth: IAuthService;
  let orders: IOrderService;
  let durableObject: OrderDO;

  beforeEach(() => {
    auth = createMockAuth();
    orders = createMockOrderService();
    durableObject = new OrderDO(fakeState, fakeEnv, () => {
      const container = new Container();
      container.bind<IAuthService>(TYPES.AuthService).toConstantValue(auth);
      container.bind<IOrderService>(TYPES.OrderService).toConstantValue(orders);
      return container;
    });
  });

  it('POST /orders authenticates, then creates for the authenticated principal', async () => {
    const res = await durableObject.fetch(
      new Request('https://do.local/orders', {
        method: 'POST',
        headers: { authorization: 'Bearer demo-user-token' },
        body: JSON.stringify({ items: [{ sku: 'widget', quantity: 2 }] }),
      }),
    );
    expect(res.status).toBe(201);
    // The customer comes from the auth principal, not the request body.
    expect(orders.createOrder).toHaveBeenCalledWith('user-1', [{ sku: 'widget', quantity: 2 }]);
  });

  it('GET /orders delegates to listOrders', async () => {
    const res = await durableObject.fetch(new Request('https://do.local/orders'));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual([order]);
    expect(orders.listOrders).toHaveBeenCalledOnce();
  });

  it('GET /orders/:id delegates to getOrder', async () => {
    const res = await durableObject.fetch(new Request('https://do.local/orders/o1'));
    await expect(res.json()).resolves.toEqual(order);
    expect(orders.getOrder).toHaveBeenCalledWith('o1');
  });

  it('returns 401 when auth rejects, WITHOUT touching the order service', async () => {
    vi.mocked(auth.authenticate).mockRejectedValueOnce(new UnauthorizedError('unknown token'));
    const res = await durableObject.fetch(new Request('https://do.local/orders'));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: 'unknown token' });
    expect(orders.createOrder).not.toHaveBeenCalled();
    expect(orders.listOrders).not.toHaveBeenCalled();
    expect(orders.getOrder).not.toHaveBeenCalled();
  });

  it('maps NotFoundError to 404 and RangeError to 400', async () => {
    vi.mocked(orders.getOrder).mockRejectedValueOnce(new NotFoundError('order ghost not found'));
    const missing = await durableObject.fetch(new Request('https://do.local/orders/ghost'));
    expect(missing.status).toBe(404);

    vi.mocked(orders.createOrder).mockRejectedValueOnce(new RangeError('order must contain at least one item'));
    const invalid = await durableObject.fetch(
      new Request('https://do.local/orders', { method: 'POST', body: JSON.stringify({}) }),
    );
    expect(invalid.status).toBe(400);
  });

  it('returns 404 for unknown routes without touching the domain service', async () => {
    const res = await durableObject.fetch(new Request('https://do.local/nope'));
    expect(res.status).toBe(404);
    expect(orders.listOrders).not.toHaveBeenCalled();
  });
});
