/**
 * Injection tokens. Every binding in the container is keyed by one of these
 * symbols, and every consumer requests dependencies by token — never by
 * concrete class. This is what makes swapping implementations (real vs mock)
 * a one-line rebind.
 */
export const TYPES = {
  StorageService: Symbol.for('IStorageService'),
  Logger: Symbol.for('ILogger'),
  CounterService: Symbol.for('ICounterService'),
  AuthService: Symbol.for('IAuthService'),
  UserService: Symbol.for('IUserService'),
  OrderService: Symbol.for('IOrderService'),
} as const;
