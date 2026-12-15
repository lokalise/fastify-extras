---
"@lokalise/fastify-extras": patch
---

Fixed the error handler answering 500 and reporting the error when `@fastify/jwt` rejects a token with a fast-jwt error it does not wrap, such as a token signed with an algorithm the app does not accept. The handler now responds with 401 `AUTH_FAILED` for these token errors. fast-jwt errors about the JWT setup of the app still produce a reported 500.
