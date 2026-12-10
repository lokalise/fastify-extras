---
---

Drop `@lokalise/node-core` from the dev dependencies, and bump the dev dependencies `@lokalise/backend-http-client` to 14, `@lokalise/background-jobs-common` to 19, `@lokalise/fastify-api-contracts` to 9 and `@lokalise/api-contracts` to 9, none of which depend on node-core. The error handler specs now use local stand-ins for node-core's `PublicNonRecoverableError` and `InternalError`, which the handler still supports.
