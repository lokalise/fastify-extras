---
'@lokalise/fastify-extras': major
---

Remove the deprecated `bugsnagPlugin` and `BugsnagConfig`, and the `reportErrorToBugsnag`, `bugsnagErrorReporter`, `addFeatureFlag` and `ErrorReport` re-exports from `@lokalise/error-utils`, which is no longer a dependency. Report errors with `BugsnagErrorReporter` from `@lokalise/observability/bugsnag` instead: it starts its own Bugsnag client, takes `NodeConfig` from `@bugsnag/node`, and adds feature flags through an `onError` callback that calls `event.addFeatureFlag`. Import `ErrorReport` from `@lokalise/observability`.
