import { inject, injectable } from 'inversify';
import { TYPES } from '../types';
import { NotFoundError } from '../errors';
import type { IStorageService } from './storage.service';
import type { ILogger } from './logger.service';

export interface OrderItem {
  sku: string;
  quantity: number;
}

export interface Order {
  id: string;
  customer: string;
  items: OrderItem[];
}

/**
 * Order domain logic. Orders are stored one key per order plus an index key
 * (`order:index`) listing all ids, since the storage seam is a plain
 * key-value interface.
 */
export interface IOrderService {
  createOrder(customer: string, items: OrderItem[]): Promise<Order>;
  listOrders(): Promise<Order[]>;
  getOrder(id: string): Promise<Order>;
}

const INDEX_KEY = 'order:index';
const orderKey = (id: string) => `order:${id}`;

@injectable()
export class OrderService implements IOrderService {
  constructor(
    @inject(TYPES.StorageService) private readonly storage: IStorageService,
    @inject(TYPES.Logger) private readonly logger: ILogger,
  ) {}

  async createOrder(customer: string, items: OrderItem[]): Promise<Order> {
    if (items.length === 0) {
      throw new RangeError('order must contain at least one item');
    }
    for (const item of items) {
      if (!item.sku.trim()) {
        throw new RangeError('item sku must be non-empty');
      }
      if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
        throw new RangeError(`item quantity must be a positive integer, got ${item.quantity}`);
      }
    }
    const order: Order = { id: crypto.randomUUID(), customer, items };
    const index = (await this.storage.get<string[]>(INDEX_KEY)) ?? [];
    await this.storage.put(orderKey(order.id), order);
    await this.storage.put(INDEX_KEY, [...index, order.id]);
    this.logger.info('order created', { id: order.id, customer });
    return order;
  }

  async listOrders(): Promise<Order[]> {
    const index = (await this.storage.get<string[]>(INDEX_KEY)) ?? [];
    const orders = await Promise.all(index.map((id) => this.storage.get<Order>(orderKey(id))));
    return orders.filter((order): order is Order => order !== undefined);
  }

  async getOrder(id: string): Promise<Order> {
    const order = await this.storage.get<Order>(orderKey(id));
    if (!order) {
      throw new NotFoundError(`order ${id} not found`);
    }
    return order;
  }
}
