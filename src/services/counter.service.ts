import { inject, injectable } from 'inversify';
import { TYPES } from '../types';
import type { IStorageService } from './storage.service';
import type { ILogger } from './logger.service';

export interface CounterState {
  value: number;
}

/**
 * All counter business logic lives here. The DO handler only parses HTTP and
 * delegates to this service; the service only talks to injected abstractions.
 */
export interface ICounterService {
  get(): Promise<CounterState>;
  increment(by?: number): Promise<CounterState>;
  reset(): Promise<CounterState>;
}

const COUNTER_KEY = 'counter:value';

@injectable()
export class CounterService implements ICounterService {
  constructor(
    @inject(TYPES.StorageService) private readonly storage: IStorageService,
    @inject(TYPES.Logger) private readonly logger: ILogger,
  ) {}

  async get(): Promise<CounterState> {
    const value = (await this.storage.get<number>(COUNTER_KEY)) ?? 0;
    return { value };
  }

  async increment(by = 1): Promise<CounterState> {
    if (!Number.isInteger(by) || by <= 0) {
      throw new RangeError(`increment amount must be a positive integer, got ${by}`);
    }
    const current = (await this.storage.get<number>(COUNTER_KEY)) ?? 0;
    const value = current + by;
    await this.storage.put(COUNTER_KEY, value);
    this.logger.info('counter incremented', { from: current, to: value });
    return { value };
  }

  async reset(): Promise<CounterState> {
    await this.storage.put(COUNTER_KEY, 0);
    this.logger.info('counter reset');
    return { value: 0 };
  }
}
