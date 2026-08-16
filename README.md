# Cloudflare Durable Objects + InversifyJS: an IoC pattern demo

This repo demonstrates how to structure a Cloudflare Worker + Durable Object codebase with
[InversifyJS](https://inversify.io/) so that **all business logic lives in injectable services**
and is unit-testable with plain mocks — no Cloudflare runtime, no real Durable Object storage.

Two cases build on the same pattern:

- **Case 1 — Counter**: one DO, one service. The minimal shape of the pattern.
- **Case 2 — Users & Orders**: two DOs (`UserDO`, `OrderDO`), each with its own domain
  service, both reusing **one shared `AuthService` binding**. Shows how the pattern scales to
  multiple DOs sharing cross-cutting services.

The domains are deliberately tiny so the architecture is the star, not the feature set.

## Quick start

```sh
npm install
npm test          # vitest, 41 unit tests, fully offline
npm run typecheck # tsc --noEmit
npm run dev       # optional: wrangler dev --local (local only; never deploy this repo)
```

## Request flow (Case 1: counter)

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

## Case 2: multiple DOs sharing services

Case 2 adds two more Durable Objects that follow the exact same discipline, plus one
cross-cutting service they both reuse:

```
                          ┌─────────────────────────┐
   /users/*   ──────────► │         UserDO          │──► UserService ───┐
                          │  auth → parse → delegate│        │          │
                          └───────────┬─────────────┘        │          │
                                      │                      ▼          ▼
                                      ▼               IStorageService  ILogger
                          ┌─────────────────────────┐        ▲          ▲
   /orders/*  ──────────► │         OrderDO         │        │          │
                          │  auth → parse → delegate│──► OrderService ──┘
                          └───────────┬─────────────┘
                                      │
                                      ▼
                          ┌─────────────────────────┐
                          │      IAuthService       │   ONE binding, declared once in
                          │ (StaticTokenAuthService)│   bindSharedAuthService(), reused
                          └─────────────────────────┘   by BOTH composition roots
```

Every `UserDO`/`OrderDO` route runs `auth.authenticate(...)` **before** any domain call, so a
rejected token never reaches `UserService`/`OrderService`. The handlers stay thin: the only
extra responsibility over Case 1 is a shared error-mapping table
(`UnauthorizedError` → 401, `NotFoundError` → 404, `RangeError` → 400, see `src/errors.ts`).

### The shared-binding showcase

Each DO builds its own container, but the auth binding is declared exactly once:

```ts
export function bindSharedAuthService(container: Container): void {
  container.bind<IAuthService>(TYPES.AuthService).to(StaticTokenAuthService);
}

export function createUserContainer(storage: DurableObjectStorage): Container {
  // ...infrastructure...
  bindSharedAuthService(container);          // ← same call
  container.bind<IUserService>(TYPES.UserService).to(UserService);
  return container;
}

export function createOrderContainer(storage: DurableObjectStorage): Container {
  // ...infrastructure...
  bindSharedAuthService(container);          // ← same call
  container.bind<IOrderService>(TYPES.OrderService).to(OrderService);
  return container;
}
```

Swap `StaticTokenAuthService` for a real implementation (JWT, HMAC, upstream call) in that one
function and both DOs pick it up. `test/shared-auth.test.ts` proves the flip side: bind a mock
to `TYPES.AuthService` once and both `UserDO` and `OrderDO` see it — each returns 401 from the
same denying mock without either domain service being touched.

(Note on scope: each Durable Object instance is an isolated runtime, so what is shared is the
*binding definition*, not a live singleton across DOs — exactly what you want, since DOs cannot
share memory anyway.)

### Case 2 routes

All routes require `Authorization: Bearer <token>`; the demo tokens are `demo-user-token` and
`demo-admin-token` (static map in `auth.service.ts`).

| Route                | DO        | Delegates to                                       |
| -------------------- | --------- | -------------------------------------------------- |
| `POST /users`        | `UserDO`  | `UserService.createProfile(name, email)`           |
| `GET /users/:id`     | `UserDO`  | `UserService.getProfile(id)`                       |
| `PUT /users/:id`     | `UserDO`  | `UserService.updateProfile(id, patch)`             |
| `POST /orders`       | `OrderDO` | `OrderService.createOrder(principal.subject, items)` |
| `GET /orders`        | `OrderDO` | `OrderService.listOrders()`                        |
| `GET /orders/:id`    | `OrderDO` | `OrderService.getOrder(id)`                        |

The Worker entry (`src/index.ts`) routes by path prefix: `/users/*` → `UserDO`,
`/orders/*` → `OrderDO`, everything else → `CounterDO` (Case 1 unchanged).

## Directory layout

```
src/
  index.ts                     Worker entry: prefix-routes to CounterDO / UserDO / OrderDO
  env.ts                       Worker bindings (Env) shared by entry + DOs
  errors.ts                    Domain errors (UnauthorizedError, NotFoundError)
  counter-do.ts                Case 1 Durable Object — thin HTTP handlers only
  user-do.ts                   Case 2 Durable Object — auth check, then delegate
  order-do.ts                  Case 2 Durable Object — auth check, then delegate
  container.ts                 Composition roots (one factory per DO) + shared auth binding
  types.ts                     Injection tokens (Symbols)
  services/
    counter.service.ts         ICounterService + CounterService (business logic)
    auth.service.ts            IAuthService + StaticTokenAuthService (SHARED by both Case 2 DOs)
    user.service.ts            IUserService + UserService
    order.service.ts           IOrderService + OrderService
    storage.service.ts         IStorageService + DurableObjectStorageService
    logger.service.ts          ILogger + ConsoleLogger
test/
  counter.service.test.ts      Service tested with mocked storage + logger
  counter-do.test.ts           DO handlers tested with the whole service mocked
  auth.service.test.ts         Auth service tested with mocked logger
  user.service.test.ts         User service tested with mocked storage + logger
  order.service.test.ts        Order service tested with mocked storage + logger
  user-do.test.ts              UserDO handlers with auth + service mocked (incl. 401 path)
  order-do.test.ts             OrderDO handlers with auth + service mocked (incl. 401 path)
  shared-auth.test.ts          One mock auth binding substituted → BOTH DOs see it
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
