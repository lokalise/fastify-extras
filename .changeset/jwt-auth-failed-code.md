---
"@lokalise/fastify-extras": patch
---

The error handler now responds with 401 `AUTH_FAILED` for a token without a signature and for an `Authorization` header that is not `Bearer <token>`. Before, these answered with the raw `FAST_JWT_MISSING_SIGNATURE` code (401) and the raw `FST_JWT_BAD_REQUEST` code (400).
