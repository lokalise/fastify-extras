---
"@lokalise/fastify-extras": major
---

Drop `@lokalise/node-core`. Its utils come from `@lokalise/universal-ts-utils`, now a dependency, and the errors the package throws come from `@lokalise/errors`.

Breaking:
- `EmptyTokenError` and the `AuthFailedError` thrown by the JWT pre-handlers are `PublicError`s from `@lokalise/errors`, with the same codes and status 401. node-core's `instanceof` checks and `isPublicNonRecoverableError` no longer match them; use `PublicError.isInstance`. `EmptyTokenError` takes `{ message?, cause? }` and no longer takes `details`. Both classes are now exported from the package, with their definitions `emptyTokenErrorDefinition` and `authFailedErrorDefinition`, so services can reuse them and list them in their API contracts.
- The `UNHANDLED_REJECTION` error from `unhandledExceptionPlugin` is an `InternalError` from `@lokalise/errors`.
- `@lokalise/node-core` is no longer a peer dependency. The error handler still maps node-core's `InternalError` and `PublicNonRecoverableError` the same way, so services that still throw them keep their responses.
- Errors are logged under `err`, so the logger serializes them: the error handler logs `{ msg, err }`, `commonErrorObjectResolver` returns `{ err, 'x-request-id' }` and the startup healthcheck logs `{ err }`. Before, they logged an `error` field built with `pino.stdSerializers`, plus `code` and `details` for internal errors. Log queries on `error`, `code` or `details` need to read them from `err`.
