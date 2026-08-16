import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Container } from 'inversify';
import { TYPES } from '../src/types';
import { OrderService, type IOrderService } from '../src/services/order.service';
import { NotFoundError } from '../src/errors';
import type { IStorageService } from '../src/services/storage.service';
import type { ILogger } from '../src/services/logger.service';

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

describe('OrderService (mocked dependencies via container)', () => {
  let container: Container;
  let storage: ReturnType<typeof createMockStorage>;
  let logger: ILogger;

  beforeEach(() => {
    storage = createMockStorage();
    logger = { info: vi.fn(), error: vi.fn() };
    container = new Container();
    container.bind<IStorageService>(TYPES.StorageService).toConstantValue(storage);
    container.bind<ILogger>(TYPES.Logger).toConstantValue(logger);
    container.bind<IOrderService>(TYPES.OrderService).to(OrderService);
  });

  it('creates an order, persists it, and maintains the index', async () => {
    const service = container.get<IOrderService>(TYPES.OrderService);
    const order = await service.createOrder('user-1', [{ sku: 'widget', quantity: 2 }]);
    expect(order).toMatchObject({ customer: 'user-1', items: [{ sku: 'widget', quantity: 2 }] });
    expect(storage.data.get(`order:${order.id}`)).toEqual(order);
    expect(storage.data.get('order:index')).toEqual([order.id]);
  });

  it('rejects an empty or invalid order without persisting', async () => {
    const service = container.get<IOrderService>(TYPES.OrderService);
    await expect(service.createOrder('user-1', [])).rejects.toThrow(RangeError);
    await expect(service.createOrder('user-1', [{ sku: '', quantity: 1 }])).rejects.toThrow(
      RangeError,
    );
    await expect(service.createOrder('user-1', [{ sku: 'w', quantity: 0 }])).rejects.toThrow(
      RangeError,
    );
    expect(storage.put).not.toHaveBeenCalled();
  });

  it('lists all created orders', async () => {
    const service = container.get<IOrderService>(TYPES.OrderService);
    const first = await service.createOrder('user-1', [{ sku: 'a', quantity: 1 }]);
    const second = await service.createOrder('user-1', [{ sku: 'b', quantity: 3 }]);
    await expect(service.listOrders()).resolves.toEqual([first, second]);
  });

  it('gets an order by id and throws NotFoundError for unknown ids', async () => {
    const service = container.get<IOrderService>(TYPES.OrderService);
    const order = await service.createOrder('user-1', [{ sku: 'a', quantity: 1 }]);
    await expect(service.getOrder(order.id)).resolves.toEqual(order);
    await expect(service.getOrder('ghost')).rejects.toThrow(NotFoundError);
  });
});
