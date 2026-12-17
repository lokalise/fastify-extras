import { createHash, timingSafeEqual } from 'node:crypto'
import type { CommonLogger } from '@lokalise/observability'
import type { FastifyReply, FastifyRequest, HookHandlerDoneFunction } from 'fastify'
import { AuthFailedError } from '../errors/publicErrors.ts'

const BEARER_PREFIX = 'Bearer '
const BEARER_PREFIX_LENGTH = BEARER_PREFIX.length

// Hashing gives both sides the same length, which timingSafeEqual requires, and hides the token length
const sha256 = (value: string) => createHash('sha256').update(value).digest()

export function createStaticTokenAuthPreHandler(
  configuredSecretToken: string,
  loggerProvider: (req: FastifyRequest) => CommonLogger,
  authHeaderName = 'authorization',
) {
  const configuredTokenHash = sha256(configuredSecretToken)

  return function preHandlerStaticTokenAuth(
    req: FastifyRequest,
    _: FastifyReply,
    done: HookHandlerDoneFunction,
  ) {
    const logger: CommonLogger = loggerProvider(req)

    const authHeaderValue = req.headers[authHeaderName]
    const authHeader =
      authHeaderValue && Array.isArray(authHeaderValue) ? authHeaderValue[0] : authHeaderValue

    if (!authHeader?.startsWith(BEARER_PREFIX)) {
      logger.error('Token not present')
      return done(new AuthFailedError())
    }

    const token = authHeader.substring(BEARER_PREFIX_LENGTH, authHeader.length)

    if (!timingSafeEqual(sha256(token), configuredTokenHash)) {
      logger.error('Invalid token')
      return done(new AuthFailedError())
    }
    done()
  }
}
