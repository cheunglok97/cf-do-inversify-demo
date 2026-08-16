import 'reflect-metadata';
import { Container } from 'inversify';
import { TYPES } from './types';
import { DurableObjectStorageService, type IStorageService } from './services/storage.service';
import { ConsoleLogger, type ILogger } from './services/logger.service';
import { CounterService, type ICounterService } from './services/counter.service';

/**
 * Composition root. Built once per Durable Object instance, seeded with that
 * instance's `DurableObjectStorage`. Everything downstream of the DO resolves
 * from here, so tests can build an alternative container (or rebind a single
 * token) and the rest of the graph is none the wiser.
 */
export function createContainer(storage: DurableObjectStorage): Container {
  const container = new Container({ defaultScope: 'Singleton' });

  container
    .bind<IStorageService>(TYPES.StorageService)
    .toDynamicValue(() => new DurableObjectStorageService(storage));
  container.bind<ILogger>(TYPES.Logger).to(ConsoleLogger);
  container.bind<ICounterService>(TYPES.CounterService).to(CounterService);

  return container;
}
