---
---

Drop `@lokalise/node-core` from the dev dependencies. The error handler specs now use local stand-ins for node-core's `PublicNonRecoverableError` and `InternalError`, which the handler still supports.
