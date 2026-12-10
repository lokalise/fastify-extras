---
'@lokalise/fastify-extras': major
---

Remove the deprecated `bugsnagPlugin` and `BugsnagConfig`, and the `reportErrorToBugsnag`, `bugsnagErrorReporter`, `addFeatureFlag` and `ErrorReport` re-exports from `@lokalise/error-utils`, which is no longer a dependency. Report errors with `BugsnagErrorReporter` from `@lokalise/observability/bugsnag` instead: it starts its own Bugsnag client, takes `NodeConfig` from `@bugsnag/node`, and adds feature flags through an `onError` callback that calls `event.addFeatureFlag`. Import `ErrorReport` from `@lokalise/observability`.

The error handler no longer recognizes `@lokalise/node-core` errors. A node-core `PublicNonRecoverableError` used to respond with its own `httpStatusCode` and `{ message, code, errorCode, details }`; it is now handled like any other unknown error, a masked `500 INTERNAL_SERVER_ERROR` that is reported and logged. Throw `PublicError` from `@lokalise/errors` instead. Responses keep `errorCode` next to `code`.
