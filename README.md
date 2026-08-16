# Cloudflare Durable Objects + InversifyJS: an IoC pattern demo

This repo demonstrates how to structure a Cloudflare Worker + Durable Object codebase with
[InversifyJS](https://inversify.io/) so that **all business logic lives in injectable services**
and is unit-testable with plain mocks — no Cloudflare runtime, no real Durable Object storage.

The domain is deliberately tiny (a counter with get / increment / reset) so the architecture is
the star, not the feature set.

## Quick start

```sh
npm install
npm test          # vitest, 12 unit tests, fully offline
npm run typecheck # tsc --noEmit
npm run dev       # optional: wrangler dev --local (local only; never deploy this repo)
```

## Request flow

```
                 ┌────────────────────────────────────────────────────────┐
                 │                    Cloudflare edge                     │
                 │                                                        │
  HTTP request   │  ┌───────────┐        ┌────────────────────────────┐  │
 ───────────────►│  │  Worker    │ stub   │        CounterDO           │  │
                 │  │ src/index  ├───────►│  fetch(): THIN handlers    │  │
                 │  └───────────┘ .fetch  │  parse → resolve → respond │  │
                 │                        └─────────────┬──────────────┘  │
                 │                                      │ container.get   │
                 │                        ┌─────────────▼──────────────┐  │
                 │                        │     Inversify container    │  │
                 │                        │      src/container.ts      │  │
                 │                        └─────────────┬──────────────┘  │
                 │                                      │ injects         │
                 │                        ┌─────────────▼──────────────┐  │
                 │                        │       CounterService       │  │
                 │                        │    (all business logic)    │  │
                 │                        └──────┬──────────────┬──────┘  │
                 │                               │              │         │
                 │                   ┌───────────▼───┐   ┌──────▼──────┐  │
                 │                   │IStorageService│   │   ILogger   │  │
                 │                   │ wraps DO      │   │             │  │
                 │                   │ storage       │   │             │  │
                 │                   └───────────────┘   └─────────────┘  │
                 └────────────────────────────────────────────────────────┘
```

## Directory layout

```
src/
  index.ts                     Worker entry: routes requests to the DO stub
  counter-do.ts                Durable Object class — thin HTTP handlers only
  container.ts                 Composition root: builds the Inversify container
  types.ts                     Injection tokens (Symbols)
  services/
    counter.service.ts         ICounterService + CounterService (business logic)
    storage.service.ts         IStorageService + DurableObjectStorageService
    logger.service.ts          ILogger + ConsoleLogger
test/
  counter.service.test.ts      Service tested with mocked storage + logger
  counter-do.test.ts           DO handlers tested with the whole service mocked
```

## The three rules this codebase follows

### 1. Handlers are thin

`CounterDO.fetch` does exactly three things per route: parse the request, call one service
method resolved from the container, serialize the result. Error mapping (domain `RangeError` →
HTTP 400) is the only other responsibility. If you find yourself writing an `if` about counter
values inside the DO class, it belongs in a service.

```ts
if (request.method === 'GET' && url.pathname === '/counter') {
  return json(await counter.get());
}
```

### 2. Everything is bound by token, resolved by interface

`src/types.ts` defines one `Symbol` per service. Consumers declare dependencies with
`@inject(TYPES.X)` against an **interface**, never a concrete class:

```ts
@injectable()
export class CounterService implements ICounterService {
  constructor(
    @inject(TYPES.StorageService) private readonly storage: IStorageService,
    @inject(TYPES.Logger) private readonly logger: ILogger,
  ) {}
```

Because nothing references a concrete implementation, swapping one is a single rebind.

> Note: all `@inject` calls use explicit tokens, so the code does not rely on
> `emitDecoratorMetadata` at runtime. That matters because both esbuild (which vitest uses) and
> Cloudflare's bundler skip metadata emission. `tsconfig.json` still enables it for editor/tsc
> compatibility, but explicit tokens are the load-bearing mechanism.

### 3. Platform APIs are wrapped behind interfaces

`DurableObjectStorage` never leaks into business logic. `IStorageService` is the seam:

```ts
export interface IStorageService {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<boolean>;
}
```

Production binds `DurableObjectStorageService` (a thin wrapper over the real storage); tests
bind an in-memory fake. The `CounterService` cannot tell the difference — which is the point.

## How the container is composed

`createContainer(storage)` is the **composition root**. Each Durable Object instance builds one
container in its constructor, seeded with its own `DurableObjectStorage`:

```ts
export function createContainer(storage: DurableObjectStorage): Container {
  const container = new Container({ defaultScope: 'Singleton' });
  container.bind<IStorageService>(TYPES.StorageService)
    .toDynamicValue(() => new DurableObjectStorageService(storage));
  container.bind<ILogger>(TYPES.Logger).to(ConsoleLogger);
  container.bind<ICounterService>(TYPES.CounterService).to(CounterService);
  return container;
}
```

The DO takes the factory as a constructor parameter with a production default:

```ts
constructor(
  state: DurableObjectState,
  _env: Env,
  containerFactory: (storage: DurableObjectStorage) => Container = createContainer,
) {
  this.container = containerFactory(state.storage);
}
```

Cloudflare's runtime calls the two-argument constructor, so production behavior is unchanged —
but tests get a seam to inject an entirely different container.

## How the tests swap in mocks

**Service layer** (`test/counter.service.test.ts`): a test container binds the *same tokens* to
mock implementations, then binds the real `CounterService`. Inversify wires the mocks in:

```ts
container.bind<IStorageService>(TYPES.StorageService).toConstantValue(mockStorage);
container.bind<ILogger>(TYPES.Logger).toConstantValue(mockLogger);
container.bind<ICounterService>(TYPES.CounterService).to(CounterService);
```

One test goes further and proves single-dependency substitution with `container.rebind(...)`:
only the storage binding is replaced (with one that throws), and the untouched service picks up
the new dependency on the next resolve.

**Handler layer** (`test/counter-do.test.ts`): the DO is constructed with a test container
factory that binds a fully mocked `ICounterService`. The tests then assert pure HTTP concerns:
routing, query-param parsing, status codes, JSON serialization, error mapping — with zero real
storage and zero Cloudflare machinery:

```ts
durableObject = new CounterDO(fakeState, fakeEnv, () => {
  const container = new Container();
  container.bind<ICounterService>(TYPES.CounterService).toConstantValue(mockService);
  return container;
});
```

## Copying this pattern

For a new domain (say, todos):

1. Define `ITodoService` + injection token in `types.ts`.
2. Implement `TodoService` with `@injectable()`, depending only on injected interfaces.
3. Bind it in `createContainer`.
4. Add thin route branches to the DO's `fetch` that resolve and delegate.
5. Test the service with mocked dependencies, and the DO with the service mocked.

## Constraints

- **Local only.** `wrangler.toml` intentionally has no `account_id` or routes. Never deploy.
- Tests are fully offline; `@cloudflare/workers-types` supplies ambient types, nothing more.
