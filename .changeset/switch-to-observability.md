---
'@lokalise/fastify-extras': major
---

Take `CommonLogger`, `ErrorReporter`, `ErrorReport` and `TransactionObservabilityManager` from `@lokalise/observability` instead of `@lokalise/node-core`. `@lokalise/observability` `^1.0.0` is a new peer dependency, and the `pino` peer range is raised to `>=9.14.0` to match it.

`CommonLogger` from `@lokalise/observability` has no `isLevelEnabled` method and no `msgPrefix`, so the loggers this package exposes are narrower: `reqContext.logger` (`BaseRequestContext['logger']`) and the logger of `CommonFastifyInstance`. Code that calls `logger.isLevelEnabled(level)` on them should call `isLevelEnabled(logger, level)` from `@lokalise/observability` instead, and code that passes them where node-core's `CommonLogger` is expected has to switch that parameter to the `@lokalise/observability` type.

`createStaticTokenAuthPreHandler`, `createErrorHandler`, `unhandledExceptionPlugin` and the transaction manager plugins accept the new types, which node-core's logger, error reporter and transaction managers still satisfy.

The minimum Node.js version is raised to `>=24.13.1`, the version `@lokalise/observability` requires.
