import 'reflect-metadata';
import { Container } from 'inversify';
import { TYPES } from './types';
import { DurableObjectStorageService, type IStorageService } from './services/storage.service';
import { ConsoleLogger, type ILogger } from './services/logger.service';
import { CounterService, type ICounterService } from './services/counter.service';
import { StaticTokenAuthService, type IAuthService } from './services/auth.service';
import { UserService, type IUserService } from './services/user.service';
import { OrderService, type IOrderService } from './services/order.service';

/**
 * Composition roots. Each Durable Object class has its own factory, built
 * once per DO instance and seeded with that instance's
 * `DurableObjectStorage`. Everything downstream of the DO resolves from the
 * container, so tests can build an alternative container (or rebind a single
 * token) and the rest of the graph is none the wiser.
 */

/** Infrastructure every DO needs: storage wrapper + logger. */
function bindInfrastructure(container: Container, storage: DurableObjectStorage): void {
  container
    .bind<IStorageService>(TYPES.StorageService)
    .toDynamicValue(() => new DurableObjectStorageService(storage));
  container.bind<ILogger>(TYPES.Logger).to(ConsoleLogger);
}

/**
 * The ONE shared service binding of Case 2. Both `createUserContainer` and
 * `createOrderContainer` call this, so UserDO and OrderDO authenticate with
 * the exact same binding definition. Change the implementation here (or
 * rebind the token in a test) and every DO sees the swap — no per-DO edits.
 */
export function bindSharedAuthService(container: Container): void {
  container.bind<IAuthService>(TYPES.AuthService).to(StaticTokenAuthService);
}

/** Case 1: CounterDO's composition root. */
export function createContainer(storage: DurableObjectStorage): Container {
  const container = new Container({ defaultScope: 'Singleton' });
  bindInfrastructure(container, storage);
  container.bind<ICounterService>(TYPES.CounterService).to(CounterService);
  return container;
}

/** Case 2: UserDO's composition root — its own services + the shared auth binding. */
export function createUserContainer(storage: DurableObjectStorage): Container {
  const container = new Container({ defaultScope: 'Singleton' });
  bindInfrastructure(container, storage);
  bindSharedAuthService(container);
  container.bind<IUserService>(TYPES.UserService).to(UserService);
  return container;
}

/** Case 2: OrderDO's composition root — its own services + the shared auth binding. */
export function createOrderContainer(storage: DurableObjectStorage): Container {
  const container = new Container({ defaultScope: 'Singleton' });
  bindInfrastructure(container, storage);
  bindSharedAuthService(container);
  container.bind<IOrderService>(TYPES.OrderService).to(OrderService);
  return container;
}
