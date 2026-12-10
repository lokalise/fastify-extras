# @lokalise/fastify-extras

## 39.0.0

### Major Changes

- 41ffdfd: Remove the deprecated `bugsnagPlugin` and `BugsnagConfig`, and the `reportErrorToBugsnag`, `bugsnagErrorReporter`, `addFeatureFlag` and `ErrorReport` re-exports from `@lokalise/error-utils`, which is no longer a dependency. Report errors with `BugsnagErrorReporter` from `@lokalise/observability/bugsnag` instead: it starts its own Bugsnag client, takes `NodeConfig` from `@bugsnag/node`, and adds feature flags through an `onError` callback that calls `event.addFeatureFlag`. Import `ErrorReport` from `@lokalise/observability`.
  
  The error handler no longer recognizes `@lokalise/node-core` errors. A node-core `PublicNonRecoverableError` used to respond with its own `httpStatusCode` and `{ message, code, errorCode, details }`; it is now handled like any other unknown error, a masked `500 INTERNAL_SERVER_ERROR` that is reported and logged. Throw `PublicError` from `@lokalise/errors` instead. Responses keep `errorCode` next to `code`.

## 38.0.0

### Major Changes

- ad78da0: Drop `@lokalise/node-core`. Its utils come from `@lokalise/universal-ts-utils`, now a dependency, and the errors the package throws come from `@lokalise/errors`.
  
  Breaking:
  - `EmptyTokenError` and the `AuthFailedError` thrown by the JWT pre-handlers are `PublicError`s from `@lokalise/errors`, with the same codes and status 401. node-core's `instanceof` checks and `isPublicNonRecoverableError` no longer match them; use `PublicError.isInstance`. `EmptyTokenError` takes `{ message?, cause? }` and no longer takes `details`. Both classes are now exported from the package, with their definitions `emptyTokenErrorDefinition` and `authFailedErrorDefinition`, so services can reuse them and list them in their API contracts.
  - The `UNHANDLED_REJECTION` error from `unhandledExceptionPlugin` is an `InternalError` from `@lokalise/errors`.
  - `@lokalise/node-core` is no longer a peer dependency. The error handler still maps node-core's `InternalError` and `PublicNonRecoverableError` the same way, so services that still throw them keep their responses.
  - Errors are logged under `err`, so the logger serializes them: the error handler logs `{ msg, err }`, `commonErrorObjectResolver` returns `{ err, 'x-request-id' }` and the startup healthcheck logs `{ err }`. Before, they logged an `error` field built with `pino.stdSerializers`, plus `code` and `details` for internal errors. Log queries on `error`, `code` or `details` need to read them from `err`.

## 37.1.0

### Minor Changes

- fcc35f3: `metricsPlugin` takes a `CommonLogger` from `@lokalise/observability` as its `logger`, so the logger from `resolveLogger` fits. A pino logger still does.

## 37.0.0

### Major Changes

- e5aa068: Take `CommonLogger`, `ErrorReporter`, `ErrorReport` and `TransactionObservabilityManager` from `@lokalise/observability` instead of `@lokalise/node-core`. `@lokalise/observability` `^1.0.0` is a new peer dependency, and the `pino` peer range is raised to `>=9.14.0` to match it.
  
  `CommonLogger` from `@lokalise/observability` has no `isLevelEnabled` method and no `msgPrefix`, so the loggers this package exposes are narrower: `reqContext.logger` (`BaseRequestContext['logger']`) and the logger of `CommonFastifyInstance`. Code that calls `logger.isLevelEnabled(level)` on them should call `isLevelEnabled(logger, level)` from `@lokalise/observability` instead, and code that passes them where node-core's `CommonLogger` is expected has to switch that parameter to the `@lokalise/observability` type.
  
  `createStaticTokenAuthPreHandler`, `createErrorHandler`, `unhandledExceptionPlugin` and the transaction manager plugins accept the new types, which node-core's logger, error reporter and transaction managers still satisfy.
  
  The minimum Node.js version is raised to `>=24.13.1`, the version `@lokalise/observability` requires.

## 36.1.0

### Minor Changes

- f153bea: Deprecate `bugsnagPlugin`, `BugsnagConfig`, the re-exported Bugsnag helpers from `@lokalise/error-utils`, `DatadogTransactionManager` and `OpenTelemetryTransactionManager` in favour of `@lokalise/observability`

## 36.0.3

### Patch Changes

- 1af2d37: `bullMqMetricsPlugin` options, `ObservableQueue` and the queue discoverers take ioredis `RedisOptions` instead of the deprecated `RedisConfig` from `@lokalise/node-core`, so a TLS connection can be configured with `tls`. `getFastifyAppLoggingConfig` types its log level as `string` instead of node-core's deprecated `AppConfig['logLevel']`, which was also `string`.
  
  `useTls` was never read: the options were passed to ioredis as is, so it did not turn TLS on. Drop `useTls`, and set `tls` (for example `tls: {}`) to connect over TLS. `createRedisConfigSchema()` from `@lokalise/config` builds these options from env vars and sets `tls: {}` when `REDIS_USE_TLS` is true, so switching to it turns TLS on for connections that had `useTls: true`.

## 36.0.2

### Patch Changes

- 03f0b34: Fix errors reported via `reportErrorToBugsnag` / `bugsnagErrorReporter` being silently dropped. `bugsnagPlugin` now
  starts Bugsnag through `@lokalise/error-utils`, so the started client and the reporting client are the same one.

## 36.0.1

### Patch Changes

- 0225b7d: splitIOFeatureManagerPlugin: remove the SIGTERM listener the Split SDK registers internally for its own cleanup. The plugin already handles cleanup by destroying the client from its onClose hook, and the SDK listener could terminate the process before the application's graceful shutdown finished.

## 36.0.0

### Major Changes

- b1aa04b: apiVisibilityPlugin:
  
  - Add an `internalAudienceValues` option (a string or an array, default `['internal']`) to customize which audience header values identify an internal caller.
  - Rename the `sourceHeader` option to `audienceHeader`. The deprecated `sourceHeader` alias has been removed.
  - Remove the exported `FieldVisibility` type; use the equivalent type from `@lokalise/api-contracts`.

## 35.0.1

### Patch Changes

- 21f3232: apiVisibilityPlugin: fall back to default JSON serialization for a public caller when a response status has no encoder (e.g. an error-handler 500 body), instead of throwing a `ResponseSerializationError`. Statuses the route declares are still encoded through the derived public schema, so internal fields are stripped as before.

## 35.0.0

### Major Changes

- 641dd05: Field-level and route-level API visibility, driven by a single `visibility` marker that is the source of truth for both the OpenAPI document and live traffic.
  
  - New Zod metadata augmentation typing the `visibility` key (`'public' | 'internal'`) on `GlobalMeta`, so the marker is type-checked instead of silently ignored.
  - OpenAPI documents become audience-aware: fields marked `.meta({ visibility: 'internal' })` are hidden from the public document and kept in the internal one, and the `visibility` marker itself is scrubbed from both.
  - New `apiVisibilityPlugin`, the runtime counterpart. For a public caller (audience read from a gateway-stamped header, fail-closed) it:
    - strips response fields marked `visibility: 'internal'`, encoding against a derived public schema so internal-only fields, even required ones, never leak;
    - gates routes marked `internal` with a `404`. A route's audience comes from its `@lokalise/fastify-api-contracts` contract (`config.apiContract`) or a direct `config.visibility` marker; resolution is fail-closed, so an unmarked or invalid route is treated as internal and never accidentally exposed;
    - registers `fastify-type-provider-zod`'s validator and serializer compilers so the host app does not have to.
  - The plugin throws at boot if it is registered after any route in its scope (those routes would bypass its hooks and could leak).
  
  BREAKING:
  
  - Raises the `@lokalise/api-contracts` peer dependency floor from `>=5.0.0` to `>=8.0.0` (the `RouteVisibility` type these features build on landed in 7.2.0, and `@lokalise/fastify-api-contracts` requires `>=8.0.0`).
  - Adds `@lokalise/fastify-api-contracts` (`>=7.0.0`) as a peer dependency; `apiVisibilityPlugin` reads route visibility from the `config.apiContract` it attaches.
  
  Consumers on api-contracts 5.x-7.x must upgrade.

## 34.1.0

### Minor Changes

- 1413838: `apiDocumentationPlugin`: prune top-level `tags` no operation of the document references, on by default via the new `pruneUnreferencedTags` option. Services that register a shared tag catalogue on every document no longer advertise tags for operations they do not serve (and, in the internal-vs-public split, tags only their hidden operations use). Set `pruneUnreferencedTags: false` to keep the whole catalogue; `pruneUnreferencedTags(document)` is also exported for hand-assembled documents.

## 34.0.1

### Patch Changes

- 2a32d93: Migrate release automation to Changesets.

## Releases up to v33.0.0

The entries below were generated by [`auto-changelog`](https://github.com/CookPete/auto-changelog) before this package moved to [Changesets](https://github.com/changesets/changesets). Dates are displayed in UTC.

#### [v34.0.0](https://github.com/lokalise/fastify-extras/compare/v33.0.0...v34.0.0)

- chore: bump @lokalise/error-utils to v4, require Node &gt;=24 [`#473`](https://github.com/lokalise/fastify-extras/pull/473)

### [v33.0.0](https://github.com/lokalise/fastify-extras/compare/v32.0.0...v33.0.0)

> 3 September 2026

- chore: migrate from prom-client to @prometheus-io/client [`#472`](https://github.com/lokalise/fastify-extras/pull/472)

### [v32.0.0](https://github.com/lokalise/fastify-extras/compare/v31.6.0...v32.0.0)

> 2 September 2026

- feat(errors): native @lokalise/errors support in createErrorHandler [`#471`](https://github.com/lokalise/fastify-extras/pull/471)
- Bump @scalar/fastify-api-reference from 1.66.1 to 1.67.0 [`#470`](https://github.com/lokalise/fastify-extras/pull/470)
- Bump dd-trace from 6.11.0 to 6.12.0 [`#469`](https://github.com/lokalise/fastify-extras/pull/469)
- Bump @amplitude/analytics-node from 1.5.70 to 1.5.71 [`#468`](https://github.com/lokalise/fastify-extras/pull/468)
- Bump bullmq from 6.2.0 to 6.3.1 [`#467`](https://github.com/lokalise/fastify-extras/pull/467)

#### [v31.6.0](https://github.com/lokalise/fastify-extras/compare/v31.5.1...v31.6.0)

> 27 August 2026

- feat(openapi): serve public and internal API references from one route table [`#465`](https://github.com/lokalise/fastify-extras/pull/465)

#### [v31.5.1](https://github.com/lokalise/fastify-extras/compare/v31.5.0...v31.5.1)

> 24 August 2026

- Await per-queue metric collection in bullMqMetricsPlugin [`#464`](https://github.com/lokalise/fastify-extras/pull/464)

#### [v31.5.0](https://github.com/lokalise/fastify-extras/compare/v31.4.0...v31.5.0)

> 24 August 2026

- Support bullmq 6 and ioredis 6 [`#463`](https://github.com/lokalise/fastify-extras/pull/463)
- Bump fastify from 5.12.0 to 5.12.1 [`#462`](https://github.com/lokalise/fastify-extras/pull/462)
- Bump @lokalise/node-core from 14.8.1 to 14.9.1 [`#461`](https://github.com/lokalise/fastify-extras/pull/461)
- Bump @lokalise/background-jobs-common from 14.4.2 to 15.1.0 [`#460`](https://github.com/lokalise/fastify-extras/pull/460)
- Bump dd-trace from 6.10.0 to 6.11.0 [`#459`](https://github.com/lokalise/fastify-extras/pull/459)

#### [v31.4.0](https://github.com/lokalise/fastify-extras/compare/v31.3.0...v31.4.0)

> 20 August 2026

- fix: start OTel background transactions as root spans [`#456`](https://github.com/lokalise/fastify-extras/pull/456)

#### [v31.3.0](https://github.com/lokalise/fastify-extras/compare/v31.2.0...v31.3.0)

> 19 August 2026

- feat: support response headers in createErrorHandler and export default resolver [`#455`](https://github.com/lokalise/fastify-extras/pull/455)
- Bump @amplitude/analytics-node from 1.5.69 to 1.5.70 [`#454`](https://github.com/lokalise/fastify-extras/pull/454)
- Bump fastify from 5.11.3 to 5.12.0 [`#453`](https://github.com/lokalise/fastify-extras/pull/453)

#### [v31.2.0](https://github.com/lokalise/fastify-extras/compare/v31.1.0...v31.2.0)

> 14 August 2026

- feat: handle errors on live SSE streams in createErrorHandler [`#450`](https://github.com/lokalise/fastify-extras/pull/450)

#### [v31.1.0](https://github.com/lokalise/fastify-extras/compare/v31.0.1...v31.1.0)

> 13 August 2026

- chore: migrate deprecated disableRequestLogging to logController [`#449`](https://github.com/lokalise/fastify-extras/pull/449)
- Bump @amplitude/analytics-node from 1.5.68 to 1.5.69 [`#447`](https://github.com/lokalise/fastify-extras/pull/447)
- Bump dd-trace from 6.6.0 to 6.8.0 [`#445`](https://github.com/lokalise/fastify-extras/pull/445)
- Bump actions/setup-node from 6 to 7 [`#444`](https://github.com/lokalise/fastify-extras/pull/444)
- Bump pnpm/action-setup from 4 to 6 [`#443`](https://github.com/lokalise/fastify-extras/pull/443)
- Bump dd-trace from 6.4.0 to 6.6.0 [`#442`](https://github.com/lokalise/fastify-extras/pull/442)
- Bump bullmq from 5.80.9 to 5.81.2 [`#441`](https://github.com/lokalise/fastify-extras/pull/441)
- Bump @amplitude/analytics-node from 1.5.66 to 1.5.68 [`#440`](https://github.com/lokalise/fastify-extras/pull/440)
- Bump @lokalise/backend-http-client from 10.1.0 to 12.0.0 [`#438`](https://github.com/lokalise/fastify-extras/pull/438)
- Bump dd-trace from 6.2.0 to 6.4.0 [`#436`](https://github.com/lokalise/fastify-extras/pull/436)
- Bump bullmq from 5.80.2 to 5.80.9 [`#435`](https://github.com/lokalise/fastify-extras/pull/435)
- Bump @amplitude/analytics-node from 1.5.63 to 1.5.66 [`#434`](https://github.com/lokalise/fastify-extras/pull/434)
- Bump @bugsnag/node from 8.9.0 to 8.10.0 [`#429`](https://github.com/lokalise/fastify-extras/pull/429)
- Bump @lokalise/background-jobs-common from 14.4.1 to 14.4.2 [`#430`](https://github.com/lokalise/fastify-extras/pull/430)
- Bump @amplitude/analytics-node from 1.5.62 to 1.5.63 [`#432`](https://github.com/lokalise/fastify-extras/pull/432)
- Bump bullmq from 5.79.2 to 5.80.2 [`#428`](https://github.com/lokalise/fastify-extras/pull/428)
- Bump dd-trace from 6.0.0 to 6.2.0 [`#427`](https://github.com/lokalise/fastify-extras/pull/427)
- Bump @bugsnag/js from 8.9.0 to 8.10.0 [`#426`](https://github.com/lokalise/fastify-extras/pull/426)
- Bump dd-trace from 5.111.0 to 6.0.0 [`#425`](https://github.com/lokalise/fastify-extras/pull/425)
- Bump fastify from 5.9.0 to 5.10.0 [`#423`](https://github.com/lokalise/fastify-extras/pull/423)
- Bump fastify-plugin from 5.1.0 to 6.0.0 [`#414`](https://github.com/lokalise/fastify-extras/pull/414)

#### [v31.0.1](https://github.com/lokalise/fastify-extras/compare/v31.0.0...v31.0.1)

> 3 July 2026

- Migrate to pnpm, Vitest 4, and latest toad-cache [`#420`](https://github.com/lokalise/fastify-extras/pull/420)
- Bump actions/checkout from 6 to 7 [`#419`](https://github.com/lokalise/fastify-extras/pull/419)
- Bump fastify-type-provider-zod from 6.1.0 to 7.0.0 [`#416`](https://github.com/lokalise/fastify-extras/pull/416)

### [v31.0.0](https://github.com/lokalise/fastify-extras/compare/v30.7.2...v31.0.0)

> 14 May 2026

- Remove newrelic [`#404`](https://github.com/lokalise/fastify-extras/pull/404)
- Bump newrelic from 13.18.0 to 13.19.1 [`#392`](https://github.com/lokalise/fastify-extras/pull/392)

#### [v30.7.2](https://github.com/lokalise/fastify-extras/compare/v30.7.1...v30.7.2)

> 15 April 2026

- feat: add handling for fastify errors [`#391`](https://github.com/lokalise/fastify-extras/pull/391)

#### [v30.7.1](https://github.com/lokalise/fastify-extras/compare/v30.7.0...v30.7.1)

> 7 April 2026

- Handle errors gracefully [`#387`](https://github.com/lokalise/fastify-extras/pull/387)
- Bump fastify-metrics from 12.1.0 to 13.2.0 [`#386`](https://github.com/lokalise/fastify-extras/pull/386)
- Bump newrelic from 13.17.0 to 13.18.0 [`#384`](https://github.com/lokalise/fastify-extras/pull/384)
- Bump newrelic from 13.16.0 to 13.17.0 [`#379`](https://github.com/lokalise/fastify-extras/pull/379)
- Bump newrelic from 13.13.0 to 13.16.0 [`#374`](https://github.com/lokalise/fastify-extras/pull/374)
- Bump newrelic from 13.12.0 to 13.13.0 [`#371`](https://github.com/lokalise/fastify-extras/pull/371)

#### [v30.7.0](https://github.com/lokalise/fastify-extras/compare/v30.6.0...v30.7.0)

> 11 February 2026

- Datadog plugin [`#368`](https://github.com/lokalise/fastify-extras/pull/368)
- Bump newrelic from 13.11.0 to 13.12.0 [`#367`](https://github.com/lokalise/fastify-extras/pull/367)
- Bump newrelic from 13.10.0 to 13.11.0 [`#364`](https://github.com/lokalise/fastify-extras/pull/364)

#### [v30.6.0](https://github.com/lokalise/fastify-extras/compare/v30.5.0...v30.6.0)

> 31 January 2026

- Adding FakeAmplitude utility [`#363`](https://github.com/lokalise/fastify-extras/pull/363)

#### [v30.5.0](https://github.com/lokalise/fastify-extras/compare/v30.4.0...v30.5.0)

> 28 January 2026

- Standard request logging configuration [`#362`](https://github.com/lokalise/fastify-extras/pull/362)
- Bump newrelic from 13.9.2 to 13.10.0 [`#359`](https://github.com/lokalise/fastify-extras/pull/359)

#### [v30.4.0](https://github.com/lokalise/fastify-extras/compare/v30.2.1...v30.4.0)

> 22 January 2026

- Triggering release [`#357`](https://github.com/lokalise/fastify-extras/pull/357)
- Trying to fix release [`#356`](https://github.com/lokalise/fastify-extras/pull/356)
- feat: req context logger api props [`#355`](https://github.com/lokalise/fastify-extras/pull/355)
- Add OpenTelemetry observability manager [`#353`](https://github.com/lokalise/fastify-extras/pull/353)
- Bump newrelic from 13.9.0 to 13.9.2 [`#352`](https://github.com/lokalise/fastify-extras/pull/352)
- Bump newrelic from 13.8.1 to 13.9.0 [`#351`](https://github.com/lokalise/fastify-extras/pull/351)
- Bump actions/checkout from 5 to 6 [`#347`](https://github.com/lokalise/fastify-extras/pull/347)
- Bump newrelic from 13.8.0 to 13.8.1 [`#343`](https://github.com/lokalise/fastify-extras/pull/343)
- Bump newrelic from 13.6.6 to 13.8.0 [`#342`](https://github.com/lokalise/fastify-extras/pull/342)
- Bump @lokalise/backend-http-client from 9.0.0 to 10.0.0 [`#331`](https://github.com/lokalise/fastify-extras/pull/331)
- Bump newrelic from 13.6.4 to 13.6.6 [`#335`](https://github.com/lokalise/fastify-extras/pull/335)
- Bump newrelic from 13.5.0 to 13.6.4 [`#329`](https://github.com/lokalise/fastify-extras/pull/329)
- Bump @lokalise/backend-http-client from 7.3.1 to 9.0.0 [`#319`](https://github.com/lokalise/fastify-extras/pull/319)
- Bump actions/setup-node from 5 to 6 [`#318`](https://github.com/lokalise/fastify-extras/pull/318)
- Bump newrelic from 13.4.0 to 13.5.0 [`#314`](https://github.com/lokalise/fastify-extras/pull/314)
- Prepare to release 30.3.0 [`4f5bc42`](https://github.com/lokalise/fastify-extras/commit/4f5bc428180c8193c4f2248a960e0bcb5474a4ee)

#### [v30.2.1](https://github.com/lokalise/fastify-extras/compare/v30.2.0...v30.2.1)

> 7 October 2025

- Support pino 10 [`#312`](https://github.com/lokalise/fastify-extras/pull/312)
- Bump newrelic from 13.3.3 to 13.4.0 [`#309`](https://github.com/lokalise/fastify-extras/pull/309)
- Bump actions/checkout from 4 to 5 [`#307`](https://github.com/lokalise/fastify-extras/pull/307)
- Bump actions/setup-node from 4 to 5 [`#308`](https://github.com/lokalise/fastify-extras/pull/308)
- Bump newrelic from 13.3.2 to 13.3.3 [`#306`](https://github.com/lokalise/fastify-extras/pull/306)

#### [v30.2.0](https://github.com/lokalise/fastify-extras/compare/v30.1.0...v30.2.0)

> 18 September 2025

- Implement startup healthchecking [`#305`](https://github.com/lokalise/fastify-extras/pull/305)

#### [v30.1.0](https://github.com/lokalise/fastify-extras/compare/v30.0.0...v30.1.0)

> 17 September 2025

- Add sync healthcheck plugin [`#304`](https://github.com/lokalise/fastify-extras/pull/304)
- Bump newrelic from 13.2.1 to 13.3.2 [`#302`](https://github.com/lokalise/fastify-extras/pull/302)
- Bump @lokalise/tsconfig from 2.0.0 to 3.0.0 [`#300`](https://github.com/lokalise/fastify-extras/pull/300)

### [v30.0.0](https://github.com/lokalise/fastify-extras/compare/v29.0.1...v30.0.0)

> 1 September 2025

- Update dependencies [`#299`](https://github.com/lokalise/fastify-extras/pull/299)

#### [v29.0.1](https://github.com/lokalise/fastify-extras/compare/v29.0.0...v29.0.1)

> 28 August 2025

- Bugfix: bullmq plugin fix [`#298`](https://github.com/lokalise/fastify-extras/pull/298)
- Bump newrelic from 13.0.0 to 13.2.1 [`#297`](https://github.com/lokalise/fastify-extras/pull/297)
- Bump @lokalise/background-jobs-common from 13.3.0 to 14.0.1 [`#295`](https://github.com/lokalise/fastify-extras/pull/295)
- Bump newrelic from 12.25.0 to 13.0.0 [`#291`](https://github.com/lokalise/fastify-extras/pull/291)

### [v29.0.0](https://github.com/lokalise/fastify-extras/compare/v28.1.1...v29.0.0)

> 1 August 2025

- Remove sanitization which shouldn't be needed anymore [`#289`](https://github.com/lokalise/fastify-extras/pull/289)
- Bump newrelic from 12.23.0 to 12.25.0 [`#285`](https://github.com/lokalise/fastify-extras/pull/285)

#### [v28.1.1](https://github.com/lokalise/fastify-extras/compare/v28.1.0...v28.1.1)

> 23 July 2025

- Support zod version range [`#287`](https://github.com/lokalise/fastify-extras/pull/287)
- Bump zod from 3.25.76 to 4.0.5 [`#283`](https://github.com/lokalise/fastify-extras/pull/283)

#### [v28.1.0](https://github.com/lokalise/fastify-extras/compare/v28.0.0...v28.1.0)

> 11 July 2025

- feat: remove collecting missleading bullmq metrics [`#282`](https://github.com/lokalise/fastify-extras/pull/282)
- Bump @lokalise/tsconfig from 1.3.0 to 2.0.0 [`#279`](https://github.com/lokalise/fastify-extras/pull/279)
- Bump newrelic from 12.22.0 to 12.23.0 [`#281`](https://github.com/lokalise/fastify-extras/pull/281)
- Bump newrelic from 12.21.0 to 12.22.0 [`#277`](https://github.com/lokalise/fastify-extras/pull/277)
- Bump @lokalise/background-jobs-common from 12.6.0 to 13.0.0 [`#274`](https://github.com/lokalise/fastify-extras/pull/274)

### [v28.0.0](https://github.com/lokalise/fastify-extras/compare/v27.4.0...v28.0.0)

> 17 June 2025

- Switch to zod v4 [`#272`](https://github.com/lokalise/fastify-extras/pull/272)
- Bump newrelic from 12.20.0 to 12.21.0 [`#268`](https://github.com/lokalise/fastify-extras/pull/268)
- Bump newrelic from 12.19.0 to 12.20.0 [`#267`](https://github.com/lokalise/fastify-extras/pull/267)
- Bump newrelic from 12.18.2 to 12.19.0 [`#266`](https://github.com/lokalise/fastify-extras/pull/266)
- Bump @lokalise/node-core from 13.6.0 to 14.0.1 [`#265`](https://github.com/lokalise/fastify-extras/pull/265)

#### [v27.4.0](https://github.com/lokalise/fastify-extras/compare/v27.3.0...v27.4.0)

> 8 May 2025

- feat: monitor all bull mq job statuses [`#264`](https://github.com/lokalise/fastify-extras/pull/264)
- Bump @lokalise/biome-config from 1.6.1 to 2.0.0 [`#262`](https://github.com/lokalise/fastify-extras/pull/262)
- Bump newrelic from 12.18.0 to 12.18.2 [`#263`](https://github.com/lokalise/fastify-extras/pull/263)
- Bump newrelic from 12.17.0 to 12.18.0 [`#261`](https://github.com/lokalise/fastify-extras/pull/261)
- Bump newrelic from 12.16.0 to 12.17.0 [`#260`](https://github.com/lokalise/fastify-extras/pull/260)
- Bump @lokalise/backend-http-client from 4.1.1 to 5.0.0 [`#258`](https://github.com/lokalise/fastify-extras/pull/258)

#### [v27.3.0](https://github.com/lokalise/fastify-extras/compare/v27.2.0...v27.3.0)

> 29 March 2025

- Support synchronous creation of noop newrelic manager [`#257`](https://github.com/lokalise/fastify-extras/pull/257)
- Bump newrelic from 12.15.0 to 12.16.0 [`#256`](https://github.com/lokalise/fastify-extras/pull/256)

#### [v27.2.0](https://github.com/lokalise/fastify-extras/compare/v27.1.0...v27.2.0)

> 20 March 2025

- feat: Expose NR user & controller methods [`#255`](https://github.com/lokalise/fastify-extras/pull/255)
- Bump @lokalise/error-utils from 2.2.0 to 3.0.0 [`#254`](https://github.com/lokalise/fastify-extras/pull/254)
- Bump shx from 0.3.4 to 0.4.0 [`#252`](https://github.com/lokalise/fastify-extras/pull/252)
- Bump @lokalise/background-jobs-common from 11.0.0 to 12.0.1 [`#253`](https://github.com/lokalise/fastify-extras/pull/253)

#### [v27.1.0](https://github.com/lokalise/fastify-extras/compare/v27.0.3...v27.1.0)

> 17 March 2025

- Failing in case newrelic is not defined [`#250`](https://github.com/lokalise/fastify-extras/pull/250)

#### [v27.0.3](https://github.com/lokalise/fastify-extras/compare/v27.0.2...v27.0.3)

> 17 March 2025

- Using newrelic default [`#251`](https://github.com/lokalise/fastify-extras/pull/251)

#### [v27.0.2](https://github.com/lokalise/fastify-extras/compare/v27.0.1...v27.0.2)

> 17 March 2025

- Moving new relic to local instance [`#249`](https://github.com/lokalise/fastify-extras/pull/249)

#### [v27.0.1](https://github.com/lokalise/fastify-extras/compare/v27.0.0...v27.0.1)

> 15 March 2025

- Fixing new relic require [`#248`](https://github.com/lokalise/fastify-extras/pull/248)

### [v27.0.0](https://github.com/lokalise/fastify-extras/compare/v26.2.0...v27.0.0)

> 13 March 2025

- Chore/common tsconfig [`#247`](https://github.com/lokalise/fastify-extras/pull/247)
- Bump newrelic from 12.14.0 to 12.15.0 [`#244`](https://github.com/lokalise/fastify-extras/pull/244)
- Bump @lokalise/background-jobs-common from 10.4.2 to 11.0.0 [`#243`](https://github.com/lokalise/fastify-extras/pull/243)

#### [v26.2.0](https://github.com/lokalise/fastify-extras/compare/v26.1.1...v26.2.0)

> 27 February 2025

- Making aplitude user id flexible [`#240`](https://github.com/lokalise/fastify-extras/pull/240)
- Bump newrelic from 12.13.0 to 12.14.0 [`#239`](https://github.com/lokalise/fastify-extras/pull/239)

#### [v26.1.1](https://github.com/lokalise/fastify-extras/compare/v26.1.0...v26.1.1)

> 21 February 2025

- chore: improve trailing slash plugin reliability [`#238`](https://github.com/lokalise/fastify-extras/pull/238)

#### [v26.1.0](https://github.com/lokalise/fastify-extras/compare/v26.0.0...v26.1.0)

> 19 February 2025

- feat: add stripTrailingSlashPlugin [`#235`](https://github.com/lokalise/fastify-extras/pull/235)
- Bump newrelic from 12.12.0 to 12.13.0 [`#234`](https://github.com/lokalise/fastify-extras/pull/234)
- feat: add option to disable healthcheck on root route [`#233`](https://github.com/lokalise/fastify-extras/pull/233)
- Bump @lokalise/background-jobs-common from 9.1.0 to 10.0.1 [`#231`](https://github.com/lokalise/fastify-extras/pull/231)
- Bump newrelic from 12.11.1 to 12.12.0 [`#229`](https://github.com/lokalise/fastify-extras/pull/229)
- Bump newrelic from 12.10.0 to 12.11.1 [`#228`](https://github.com/lokalise/fastify-extras/pull/228)
- Bump newrelic from 12.9.0 to 12.10.0 [`#227`](https://github.com/lokalise/fastify-extras/pull/227)
- Bump newrelic from 12.8.2 to 12.9.0 [`#226`](https://github.com/lokalise/fastify-extras/pull/226)

### [v26.0.0](https://github.com/lokalise/fastify-extras/compare/v25.5.0...v26.0.0)

> 16 December 2024

- Add support for the custom attributes [`#225`](https://github.com/lokalise/fastify-extras/pull/225)
- Bump newrelic from 12.8.0 to 12.8.1 [`#224`](https://github.com/lokalise/fastify-extras/pull/224)
- Bump @lokalise/backend-http-client from 2.4.0 to 3.0.0 [`#223`](https://github.com/lokalise/fastify-extras/pull/223)

#### [v25.5.0](https://github.com/lokalise/fastify-extras/compare/v25.4.1...v25.5.0)

> 4 December 2024

- AP-5754 support for providing custom header name for auth prehandler [`#222`](https://github.com/lokalise/fastify-extras/pull/222)

#### [v25.4.1](https://github.com/lokalise/fastify-extras/compare/v25.4.0...v25.4.1)

> 29 November 2024

- MET-425 Fix: Export commonHealthCheckPlugin [`#221`](https://github.com/lokalise/fastify-extras/pull/221)

#### [v25.4.0](https://github.com/lokalise/fastify-extras/compare/v25.3.0...v25.4.0)

> 29 November 2024

- MET-425 Create a common healthcheck plugin for public and private endpoints [`#220`](https://github.com/lokalise/fastify-extras/pull/220)
- Bump newrelic from 12.7.0 to 12.8.0 [`#219`](https://github.com/lokalise/fastify-extras/pull/219)

#### [v25.3.0](https://github.com/lokalise/fastify-extras/compare/v25.2.0...v25.3.0)

> 25 November 2024

- Support newer bullmq [`#218`](https://github.com/lokalise/fastify-extras/pull/218)
- Bump newrelic from 12.6.1 to 12.7.0 [`#216`](https://github.com/lokalise/fastify-extras/pull/216)
- Bump @splitsoftware/splitio from 10.28.0 to 11.0.1 [`#217`](https://github.com/lokalise/fastify-extras/pull/217)
- Bump newrelic from 12.6.0 to 12.6.1 [`#215`](https://github.com/lokalise/fastify-extras/pull/215)
- Bump pino-pretty from 11.3.0 to 13.0.0 [`#214`](https://github.com/lokalise/fastify-extras/pull/214)
- Bump newrelic from 12.5.2 to 12.6.0 [`#212`](https://github.com/lokalise/fastify-extras/pull/212)

#### [v25.2.0](https://github.com/lokalise/fastify-extras/compare/v25.1.0...v25.2.0)

> 7 November 2024

- Export extra type [`#213`](https://github.com/lokalise/fastify-extras/pull/213)

#### [v25.1.0](https://github.com/lokalise/fastify-extras/compare/v25.0.0...v25.1.0)

> 29 October 2024

- AP-5780 Accept groups in Amplitude track calls [`#210`](https://github.com/lokalise/fastify-extras/pull/210)
- Bump newrelic from 12.5.1 to 12.5.2 [`#209`](https://github.com/lokalise/fastify-extras/pull/209)

### [v25.0.0](https://github.com/lokalise/fastify-extras/compare/v24.3.1...v25.0.0)

> 21 October 2024

- Update to a newer BullMQ [`#208`](https://github.com/lokalise/fastify-extras/pull/208)
- Bump @lokalise/node-core from 12.5.1 to 13.0.1 [`#206`](https://github.com/lokalise/fastify-extras/pull/206)

#### [v24.3.1](https://github.com/lokalise/fastify-extras/compare/v24.3.0...v24.3.1)

> 7 October 2024

- Add missing dependency [`#205`](https://github.com/lokalise/fastify-extras/pull/205)

#### [v24.3.0](https://github.com/lokalise/fastify-extras/compare/v24.2.1...v24.3.0)

> 30 September 2024

- Explicit plugin types [`#204`](https://github.com/lokalise/fastify-extras/pull/204)

#### [v24.2.1](https://github.com/lokalise/fastify-extras/compare/v24.2.0...v24.2.1)

> 30 September 2024

- Adjust FastifyInstance types [`#203`](https://github.com/lokalise/fastify-extras/pull/203)

#### [v24.2.0](https://github.com/lokalise/fastify-extras/compare/v24.1.0...v24.2.0)

> 30 September 2024

- Use more fastify5-friendly logger definition [`#202`](https://github.com/lokalise/fastify-extras/pull/202)

#### [v24.1.0](https://github.com/lokalise/fastify-extras/compare/v24.0.0...v24.1.0)

> 30 September 2024

- Update error handler to accomodate for changes in fastify-type-provider-zod [`#201`](https://github.com/lokalise/fastify-extras/pull/201)

### [v24.0.0](https://github.com/lokalise/fastify-extras/compare/v23.2.0...v24.0.0)

> 28 September 2024

- Switch to fastify 5 [`#200`](https://github.com/lokalise/fastify-extras/pull/200)
- Bump fastify-plugin from 4.5.1 to 5.0.1 [`#198`](https://github.com/lokalise/fastify-extras/pull/198)
- Bump newrelic from 12.4.0 to 12.5.0 [`#197`](https://github.com/lokalise/fastify-extras/pull/197)
- Bump newrelic from 12.2.0 to 12.4.0 [`#196`](https://github.com/lokalise/fastify-extras/pull/196)
- Bump @bugsnag/js from 7.25.0 to 8.0.0 [`#190`](https://github.com/lokalise/fastify-extras/pull/190)

#### [v23.2.0](https://github.com/lokalise/fastify-extras/compare/v23.1.1...v23.2.0)

> 12 September 2024

- Add extra context for error reporter [`#194`](https://github.com/lokalise/fastify-extras/pull/194)

#### [v23.1.1](https://github.com/lokalise/fastify-extras/compare/v23.1.0...v23.1.1)

> 4 September 2024

- missing export [`#193`](https://github.com/lokalise/fastify-extras/pull/193)

#### [v23.1.0](https://github.com/lokalise/fastify-extras/compare/v23.0.0...v23.1.0)

> 4 September 2024

- AP-5078 prometheus counter transaction manager [`#192`](https://github.com/lokalise/fastify-extras/pull/192)

### [v23.0.0](https://github.com/lokalise/fastify-extras/compare/v22.0.1...v23.0.0)

> 2 September 2024

- AP-5015 update bullmq metrics plugin to use redis configs instead of redis instances [`#189`](https://github.com/lokalise/fastify-extras/pull/189)

#### [v22.0.1](https://github.com/lokalise/fastify-extras/compare/v22.0.0...v22.0.1)

> 26 August 2024

- node-core must be a peer dependency [`#188`](https://github.com/lokalise/fastify-extras/pull/188)

### [v22.0.0](https://github.com/lokalise/fastify-extras/compare/v21.7.0...v22.0.0)

> 23 August 2024

- AP-4397 support for multiple redis clients in BullMQ metrics [`#186`](https://github.com/lokalise/fastify-extras/pull/186)

#### [v21.7.0](https://github.com/lokalise/fastify-extras/compare/v21.6.0...v21.7.0)

> 16 August 2024

- Update dependencies [`#183`](https://github.com/lokalise/fastify-extras/pull/183)

#### [v21.6.0](https://github.com/lokalise/fastify-extras/compare/v21.5.0...v21.6.0)

> 7 August 2024

- adjust bull mq metrics [`#181`](https://github.com/lokalise/fastify-extras/pull/181)

#### [v21.5.0](https://github.com/lokalise/fastify-extras/compare/v21.4.2...v21.5.0)

> 6 August 2024

- AP-4667 PreHandler for static tokens. [`#180`](https://github.com/lokalise/fastify-extras/pull/180)

#### [v21.4.2](https://github.com/lokalise/fastify-extras/compare/v21.4.1...v21.4.2)

> 6 August 2024

- Add support for newrelic 12 [`#179`](https://github.com/lokalise/fastify-extras/pull/179)
- Move to biome [`#177`](https://github.com/lokalise/fastify-extras/pull/177)

#### [v21.4.1](https://github.com/lokalise/fastify-extras/compare/v21.4.0...v21.4.1)

> 22 July 2024

- Fix incorrect TS build [`#175`](https://github.com/lokalise/fastify-extras/pull/175)

#### [v21.4.0](https://github.com/lokalise/fastify-extras/compare/v21.3.0...v21.4.0)

> 22 July 2024

- AIM-402 Add BullMQ metrics plugin [`#173`](https://github.com/lokalise/fastify-extras/pull/173)
- Add Redis [`#174`](https://github.com/lokalise/fastify-extras/pull/174)
- Bump @lokalise/node-core from 10.0.1 to 11.1.0 [`#170`](https://github.com/lokalise/fastify-extras/pull/170)
- Bump newrelic from 11.22.0 to 11.23.1 [`#169`](https://github.com/lokalise/fastify-extras/pull/169)
- Bump newrelic from 11.19.0 to 11.22.0 [`#167`](https://github.com/lokalise/fastify-extras/pull/167)

#### [v21.3.0](https://github.com/lokalise/fastify-extras/compare/v21.2.2...v21.3.0)

> 25 June 2024

- Error utils update [`#166`](https://github.com/lokalise/fastify-extras/pull/166)

#### [v21.2.2](https://github.com/lokalise/fastify-extras/compare/v21.2.1...v21.2.2)

> 21 June 2024

- Enhanced error reporting to include generic and other error types [`#165`](https://github.com/lokalise/fastify-extras/pull/165)

#### [v21.2.1](https://github.com/lokalise/fastify-extras/compare/v21.2.0...v21.2.1)

> 19 June 2024

- Fix error logging [`#164`](https://github.com/lokalise/fastify-extras/pull/164)

#### [v21.2.0](https://github.com/lokalise/fastify-extras/compare/v21.0.0...v21.2.0)

> 12 June 2024

- Support user_id "SYSTEM" [`#163`](https://github.com/lokalise/fastify-extras/pull/163)
- Bump @lokalise/node-core from 9.22.0 to 10.0.0 [`#162`](https://github.com/lokalise/fastify-extras/pull/162)
- Use backend-http-clien [`#160`](https://github.com/lokalise/fastify-extras/pull/160)
- Bump newrelic from 11.18.0 to 11.19.0 [`#161`](https://github.com/lokalise/fastify-extras/pull/161)
- Prepare to release 21.1.0 [`f4d8baa`](https://github.com/lokalise/fastify-extras/commit/f4d8baa536bf5f8a00ab52d66952e223074ef591)
- Add dependabot ignores for ESLint [`78fd9ca`](https://github.com/lokalise/fastify-extras/commit/78fd9cab66447a781ded765764119732f6247d34)

### [v21.0.0](https://github.com/lokalise/fastify-extras/compare/v20.2.2...v21.0.0)

> 9 June 2024

- Remove direct dependency on ALS [`#159`](https://github.com/lokalise/fastify-extras/pull/159)

#### [v20.2.2](https://github.com/lokalise/fastify-extras/compare/v20.2.1...v20.2.2)

> 3 June 2024

- Forcing error-utils 1.2.2 [`#158`](https://github.com/lokalise/fastify-extras/pull/158)

#### [v20.2.1](https://github.com/lokalise/fastify-extras/compare/v20.2.0...v20.2.1)

> 3 June 2024

- Forcing error-utils 1.2.1 [`#157`](https://github.com/lokalise/fastify-extras/pull/157)

#### [v20.2.0](https://github.com/lokalise/fastify-extras/compare/v20.1.0...v20.2.0)

> 31 May 2024

- error utils 1.2.0 [`#156`](https://github.com/lokalise/fastify-extras/pull/156)

#### [v20.1.0](https://github.com/lokalise/fastify-extras/compare/v20.0.0...v20.1.0)

> 30 May 2024

- Improve unhandled rejections handler [`#155`](https://github.com/lokalise/fastify-extras/pull/155)
- Bump newrelic from 11.16.0 to 11.17.0 [`#154`](https://github.com/lokalise/fastify-extras/pull/154)
- Bump newrelic from 11.15.0 to 11.16.0 [`#153`](https://github.com/lokalise/fastify-extras/pull/153)

### [v20.0.0](https://github.com/lokalise/fastify-extras/compare/v19.1.0...v20.0.0)

> 6 May 2024

- Switch to pino 9 to unblock updates [`#152`](https://github.com/lokalise/fastify-extras/pull/152)

#### [v19.1.0](https://github.com/lokalise/fastify-extras/compare/v19.0.0...v19.1.0)

> 6 May 2024

- Use node-core TransactionObservabilityManager interface [`#151`](https://github.com/lokalise/fastify-extras/pull/151)
- Bump pino from 8.21.0 to 9.0.0 [`#147`](https://github.com/lokalise/fastify-extras/pull/147)
- Bump vitest and @vitest/coverage-v8 [`#150`](https://github.com/lokalise/fastify-extras/pull/150)
- Ignore changelog file [`47cbc9a`](https://github.com/lokalise/fastify-extras/commit/47cbc9afa77c94a2109e6a4af4ef7ac796f43ee8)

### [v19.0.0](https://github.com/lokalise/fastify-extras/compare/v18.0.0...v19.0.0)

> 4 May 2024

- Do not overwrite transactions with the same name [`#149`](https://github.com/lokalise/fastify-extras/pull/149)

### [v18.0.0](https://github.com/lokalise/fastify-extras/compare/v17.1.1...v18.0.0)

> 24 April 2024

- Switch to CommonLogger interface [`#144`](https://github.com/lokalise/fastify-extras/pull/144)

#### [v17.1.1](https://github.com/lokalise/fastify-extras/compare/v17.1.0...v17.1.1)

> 15 April 2024

- Updating node-core [`#142`](https://github.com/lokalise/fastify-extras/pull/142)

#### [v17.1.0](https://github.com/lokalise/fastify-extras/compare/v17.0.3...v17.1.0)

> 12 April 2024

- Bump newrelic from 11.10.1 to 11.15.0 [`#141`](https://github.com/lokalise/fastify-extras/pull/141)
- Bump pino-pretty from 10.3.1 to 11.0.0 [`#133`](https://github.com/lokalise/fastify-extras/pull/133)
- AP-3190 Reexport of addFeatureFlag. [`#139`](https://github.com/lokalise/fastify-extras/pull/139)
- Amplitude adapter [`#138`](https://github.com/lokalise/fastify-extras/pull/138)

#### [v17.0.3](https://github.com/lokalise/fastify-extras/compare/v17.0.2...v17.0.3)

> 29 March 2024

- Improve error handling for the metrics plugin [`#136`](https://github.com/lokalise/fastify-extras/pull/136)
- Fix changelog [`a6bc8d0`](https://github.com/lokalise/fastify-extras/commit/a6bc8d07c0126de45da052a712782ab6f3484685)

#### [v17.0.2](https://github.com/lokalise/fastify-extras/compare/v17.0.0...v17.0.2)

> 28 March 2024

- Reexport BugSnag-related utils from error-utils package for backward compatibility [`#135`](https://github.com/lokalise/fastify-extras/pull/135)

### [v17.0.0](https://github.com/lokalise/fastify-extras/compare/v16.6.0...v17.0.0)

> 19 March 2024

- Upgrade OpenTelemetry to catch up with latest prisma [`#132`](https://github.com/lokalise/fastify-extras/pull/132)

#### [v16.6.0](https://github.com/lokalise/fastify-extras/compare/v16.5.0...v16.6.0)

> 27 February 2024

- Log healthcheck errors [`#127`](https://github.com/lokalise/fastify-extras/pull/127)

#### [v16.5.0](https://github.com/lokalise/fastify-extras/compare/v16.4.0...v16.5.0)

> 27 February 2024

- * export isZodError function [`#126`](https://github.com/lokalise/fastify-extras/pull/126)

#### [v16.4.0](https://github.com/lokalise/fastify-extras/compare/v16.3.1...v16.4.0)

> 12 February 2024

- AP-2305 add token utils [`#122`](https://github.com/lokalise/fastify-extras/pull/122)
- Bump newrelic from 11.9.0 to 11.10.1 [`#120`](https://github.com/lokalise/fastify-extras/pull/120)
- Update dependencies [`#118`](https://github.com/lokalise/fastify-extras/pull/118)
- Update codeowners [`#119`](https://github.com/lokalise/fastify-extras/pull/119)
- Bump newrelic from 11.8.0 to 11.9.0 [`#117`](https://github.com/lokalise/fastify-extras/pull/117)

#### [v16.3.1](https://github.com/lokalise/fastify-extras/compare/v16.3.0...v16.3.1)

> 7 January 2024

- Avoid mixed style in a plugin [`#116`](https://github.com/lokalise/fastify-extras/pull/116)
- Bump newrelic from 11.6.1 to 11.8.0 [`#114`](https://github.com/lokalise/fastify-extras/pull/114)

#### [v16.3.0](https://github.com/lokalise/fastify-extras/compare/v16.2.2...v16.3.0)

> 6 January 2024

- Support custom infoProviders on healthcheck [`#113`](https://github.com/lokalise/fastify-extras/pull/113)
- Bump @lokalise/node-core from 8.4.1 to 9.1.0 [`#110`](https://github.com/lokalise/fastify-extras/pull/110)

#### [v16.2.2](https://github.com/lokalise/fastify-extras/compare/v16.2.1...v16.2.2)

> 11 December 2023

- Fix compatibility with prisma-instrumentation 5.7.0 [`#109`](https://github.com/lokalise/fastify-extras/pull/109)
- Bump newrelic from 11.6.0 to 11.6.1 [`#107`](https://github.com/lokalise/fastify-extras/pull/107)

#### [v16.2.1](https://github.com/lokalise/fastify-extras/compare/v16.2.0...v16.2.1)

> 5 December 2023

- Fix instanceof check across libraries [`#106`](https://github.com/lokalise/fastify-extras/pull/106)

#### [v16.2.0](https://github.com/lokalise/fastify-extras/compare/v16.1.0...v16.2.0)

> 5 December 2023

- Expose ErrorReporter wrapper for Bugsnag [`#104`](https://github.com/lokalise/fastify-extras/pull/104)

#### [v16.1.0](https://github.com/lokalise/fastify-extras/compare/v16.0.0...v16.1.0)

> 4 December 2023

- Implement reusable error handler [`#103`](https://github.com/lokalise/fastify-extras/pull/103)

### [v16.0.0](https://github.com/lokalise/fastify-extras/compare/v15.3.0...v16.0.0)

> 30 November 2023

- Sync OTel versions with latest prisma [`#100`](https://github.com/lokalise/fastify-extras/pull/100)

#### [v15.3.0](https://github.com/lokalise/fastify-extras/compare/v15.2.0...v15.3.0)

> 28 November 2023

- Automatically log request id [`#98`](https://github.com/lokalise/fastify-extras/pull/98)

#### [v15.2.0](https://github.com/lokalise/fastify-extras/compare/v15.1.0...v15.2.0)

> 27 November 2023

- Provide readable name in stack traces [`#97`](https://github.com/lokalise/fastify-extras/pull/97)

#### [v15.1.0](https://github.com/lokalise/fastify-extras/compare/v15.0.0...v15.1.0)

> 21 November 2023

- feat: Add unhandledExceptionPlugin [`#91`](https://github.com/lokalise/fastify-extras/pull/91)
- Bump newrelic from 11.4.0 to 11.5.0 [`#94`](https://github.com/lokalise/fastify-extras/pull/94)
- Bump @lokalise/node-core from 7.1.0 to 8.0.0 [`#95`](https://github.com/lokalise/fastify-extras/pull/95)
- Bump @lokalise/node-core from 6.5.0 to 7.1.0 [`#93`](https://github.com/lokalise/fastify-extras/pull/93)
- Bump actions/setup-node from 3 to 4 [`#92`](https://github.com/lokalise/fastify-extras/pull/92)
- Bump newrelic from 11.2.1 to 11.4.0 [`#90`](https://github.com/lokalise/fastify-extras/pull/90)
- Bump newrelic from 11.1.0 to 11.2.1 [`#89`](https://github.com/lokalise/fastify-extras/pull/89)

### [v15.0.0](https://github.com/lokalise/fastify-extras/compare/v14.2.1...v15.0.0)

> 6 October 2023

- Move to vitest [`#88`](https://github.com/lokalise/fastify-extras/pull/88)
- Try to fix releases [`#87`](https://github.com/lokalise/fastify-extras/pull/87)
- Bump and lock opentelemetry [`#86`](https://github.com/lokalise/fastify-extras/pull/86)
- Bump actions/checkout from 3 to 4 [`#85`](https://github.com/lokalise/fastify-extras/pull/85)

#### [v14.2.1](https://github.com/lokalise/fastify-extras/compare/v14.2.0...v14.2.1)

> 22 September 2023

- Add missing export [`#84`](https://github.com/lokalise/fastify-extras/pull/84)

#### [v14.2.0](https://github.com/lokalise/fastify-extras/compare/v14.1.1...v14.2.0)

> 22 September 2023

- Common healthcheck wrapping functions [`#83`](https://github.com/lokalise/fastify-extras/pull/83)
- Bump @opentelemetry/instrumentation from 0.41.2 to 0.43.0 [`#81`](https://github.com/lokalise/fastify-extras/pull/81)

#### [v14.1.1](https://github.com/lokalise/fastify-extras/compare/v14.1.0...v14.1.1)

> 20 September 2023

- * add FastifyReplyWithPayload type [`#82`](https://github.com/lokalise/fastify-extras/pull/82)
- Bump @opentelemetry/exporter-trace-otlp-grpc from 0.41.2 to 0.43.0 [`#80`](https://github.com/lokalise/fastify-extras/pull/80)
- Bump newrelic from 11.0.0 to 11.1.0 [`#79`](https://github.com/lokalise/fastify-extras/pull/79)

#### [v14.1.0](https://github.com/lokalise/fastify-extras/compare/v14.0.0...v14.1.0)

> 8 September 2023

- Include healthchecks in response [`#78`](https://github.com/lokalise/fastify-extras/pull/78)

### [v14.0.0](https://github.com/lokalise/fastify-extras/compare/v13.1.1...v14.0.0)

> 8 September 2023

- [AP-372] Modify public healthcheck to use /health endpoint by default and support optional checks [`#77`](https://github.com/lokalise/fastify-extras/pull/77)

#### [v13.1.1](https://github.com/lokalise/fastify-extras/compare/v13.1.0...v13.1.1)

> 6 September 2023

- Fix prom healthcheck return type [`#76`](https://github.com/lokalise/fastify-extras/pull/76)

#### [v13.1.0](https://github.com/lokalise/fastify-extras/compare/v13.0.0...v13.1.0)

> 6 September 2023

- Implement Prometheus-based healthcheck [`#75`](https://github.com/lokalise/fastify-extras/pull/75)
- Bump eslint-config-prettier from 8.10.0 to 9.0.0 [`#69`](https://github.com/lokalise/fastify-extras/pull/69)

### [v13.0.0](https://github.com/lokalise/fastify-extras/compare/v12.0.0...v13.0.0)

> 4 September 2023

- Update to the next newrelic semver major and some other dependencies [`#74`](https://github.com/lokalise/fastify-extras/pull/74)
- Bump newrelic from 10.4.1 to 10.4.2 [`#66`](https://github.com/lokalise/fastify-extras/pull/66)

### [v12.0.0](https://github.com/lokalise/fastify-extras/compare/v11.0.0...v12.0.0)

> 12 July 2023

- Update dependencies [`#65`](https://github.com/lokalise/fastify-extras/pull/65)
- Bump @opentelemetry/exporter-trace-otlp-grpc from 0.40.0 to 0.41.0 [`#63`](https://github.com/lokalise/fastify-extras/pull/63)
- Bump @opentelemetry/instrumentation from 0.40.0 to 0.41.0 [`#62`](https://github.com/lokalise/fastify-extras/pull/62)

### [v11.0.0](https://github.com/lokalise/fastify-extras/compare/v10.1.0...v11.0.0)

> 6 July 2023

- Fastify amplitude decorator [`#61`](https://github.com/lokalise/fastify-extras/pull/61)

#### [v10.1.0](https://github.com/lokalise/fastify-extras/compare/v10.0.0...v10.1.0)

> 5 July 2023

- Amplitude plugin [`#59`](https://github.com/lokalise/fastify-extras/pull/59)
- Bump newrelic from 10.2.0 to 10.4.0 [`#58`](https://github.com/lokalise/fastify-extras/pull/58)

### [v10.0.0](https://github.com/lokalise/fastify-extras/compare/v9.0.0...v10.0.0)

> 5 July 2023

- AUT-103 Populate README [`#60`](https://github.com/lokalise/fastify-extras/pull/60)

### [v9.0.0](https://github.com/lokalise/fastify-extras/compare/v8.0.0...v9.0.0)

> 20 June 2023

- Update dependencies [`#56`](https://github.com/lokalise/fastify-extras/pull/56)

### [v8.0.0](https://github.com/lokalise/fastify-extras/compare/v7.0.0...v8.0.0)

> 18 May 2023

- Update dependencies [`#50`](https://github.com/lokalise/fastify-extras/pull/50)

### [v7.0.0](https://github.com/lokalise/fastify-extras/compare/v6.0.1...v7.0.0)

> 26 April 2023

- Use specific log entry for prom server [`#49`](https://github.com/lokalise/fastify-extras/pull/49)
- Run CI on Node 20 [`#48`](https://github.com/lokalise/fastify-extras/pull/48)

#### [v6.0.1](https://github.com/lokalise/fastify-extras/compare/v6.0.0...v6.0.1)

> 20 April 2023

- Include tslib [`#47`](https://github.com/lokalise/fastify-extras/pull/47)

### [v6.0.0](https://github.com/lokalise/fastify-extras/compare/v5.5.0...v6.0.0)

> 20 April 2023

- When healthcheck fails, it should be 500 [`#45`](https://github.com/lokalise/fastify-extras/pull/45)

#### [v5.5.0](https://github.com/lokalise/fastify-extras/compare/v5.4.0...v5.5.0)

> 17 April 2023

- Wrap healthcheck into Either [`#44`](https://github.com/lokalise/fastify-extras/pull/44)

#### [v5.4.0](https://github.com/lokalise/fastify-extras/compare/v5.3.2...v5.4.0)

> 17 April 2023

- Pass app to healthchecks [`#43`](https://github.com/lokalise/fastify-extras/pull/43)

#### [v5.3.2](https://github.com/lokalise/fastify-extras/compare/v5.3.1...v5.3.2)

> 17 April 2023

- Update dependencies [`#39`](https://github.com/lokalise/fastify-extras/pull/39)
- Make healthcheck more useful [`#40`](https://github.com/lokalise/fastify-extras/pull/40)

#### [v5.3.1](https://github.com/lokalise/fastify-extras/compare/v5.3.0...v5.3.1)

> 17 February 2023

- Update dependencies [`#25`](https://github.com/lokalise/fastify-extras/pull/25)

#### [v5.3.0](https://github.com/lokalise/fastify-extras/compare/v5.2.0...v5.3.0)

> 17 February 2023

- KRNL-264_split_plugin [`#21`](https://github.com/lokalise/fastify-extras/pull/21)
- Install fixed version of esquery [`#26`](https://github.com/lokalise/fastify-extras/pull/26)

#### [v5.2.0](https://github.com/lokalise/fastify-extras/compare/v5.1.0...v5.2.0)

> 15 February 2023

- Expose method for custom newrelic attributes [`#23`](https://github.com/lokalise/fastify-extras/pull/23)

#### [v5.1.0](https://github.com/lokalise/fastify-extras/compare/v5.0.1...v5.1.0)

> 31 January 2023

- Add support for customizing healthcheck response [`#18`](https://github.com/lokalise/fastify-extras/pull/18)
- Implement public healthcheck plugin [`#17`](https://github.com/lokalise/fastify-extras/pull/17)
- Documentation for contributions [`#14`](https://github.com/lokalise/fastify-extras/pull/14)

#### [v5.0.1](https://github.com/lokalise/fastify-extras/compare/v5.0.0...v5.0.1)

> 9 January 2023

- Cleanup dependencies [`#13`](https://github.com/lokalise/fastify-extras/pull/13)

### [v5.0.0](https://github.com/lokalise/fastify-extras/compare/v4.3.0...v5.0.0)

> 9 January 2023

- Minor cleanup for OTEL plugin [`#12`](https://github.com/lokalise/fastify-extras/pull/12)

#### [v4.3.0](https://github.com/lokalise/fastify-extras/compare/v4.2.0...v4.3.0)

> 9 January 2023

- Implement plugin for prisma/OpenTracing support [`#11`](https://github.com/lokalise/fastify-extras/pull/11)

#### [v4.2.0](https://github.com/lokalise/fastify-extras/compare/v4.1.0...v4.2.0)

> 4 January 2023

- Make it possible to augment request context with additional fields [`#10`](https://github.com/lokalise/fastify-extras/pull/10)

#### [v4.1.0](https://github.com/lokalise/fastify-extras/compare/v4.0.0...v4.1.0)

> 2 January 2023

- Expose key for the requestId [`#9`](https://github.com/lokalise/fastify-extras/pull/9)

### [v4.0.0](https://github.com/lokalise/fastify-extras/compare/v3.1.0...v4.0.0)

> 2 January 2023

- Improve instantiation of bugsnag and newrelic plugins [`#8`](https://github.com/lokalise/fastify-extras/pull/8)

#### [v3.1.0](https://github.com/lokalise/fastify-extras/compare/v3.0.0...v3.1.0)

> 2 January 2023

- Prometheus metrics plugin [`#7`](https://github.com/lokalise/fastify-extras/pull/7)

### [v3.0.0](https://github.com/lokalise/fastify-extras/compare/v2.0.0...v3.0.0)

> 2 January 2023

- Make bugsnag a peer dependency [`#6`](https://github.com/lokalise/fastify-extras/pull/6)

#### v2.0.0

> 2 January 2023

- Add documentation and metadata, necessary for publishing [`#4`](https://github.com/lokalise/fastify-extras/pull/4)
- Bump typescript from 4.9.3 to 4.9.4 [`#5`](https://github.com/lokalise/fastify-extras/pull/5)
- Automerge Dependabot PRs that pass CI [`#2`](https://github.com/lokalise/fastify-extras/pull/2)
- Implement fastify plugin for newrelic transaction manager [`#3`](https://github.com/lokalise/fastify-extras/pull/3)
- feat: Bugsnag and request-context plugins [`#1`](https://github.com/lokalise/fastify-extras/pull/1)
- Initial commit [`156b0d7`](https://github.com/lokalise/fastify-extras/commit/156b0d7d56565f7c29bd728baf4f67646ebab596)
