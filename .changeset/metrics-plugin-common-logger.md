---
'@lokalise/fastify-extras': minor
---

`metricsPlugin` takes a `CommonLogger` from `@lokalise/observability` as its `logger`, so the logger from `resolveLogger` fits. A pino logger still does.
