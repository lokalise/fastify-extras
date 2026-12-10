import { FastifyError } from '@fastify/error'
import type { SSEReplyInterface } from '@fastify/sse'
import {
  InternalError as LokaliseInternalError,
  PublicError as LokalisePublicError,
} from '@lokalise/errors'
import type { ErrorReporter } from '@lokalise/observability'
import { isObject } from '@lokalise/universal-ts-utils/type/isObject'
import { isStandardizedError } from '@lokalise/universal-ts-utils/type/isStandardizedError'
import type { FastifyReply, FastifyRequest } from 'fastify'
import {
  hasZodFastifySchemaValidationErrors,
  isResponseSerializationError,
} from 'fastify-type-provider-zod'
import type { ZodError } from 'zod/v4'
import type { AnyFastifyInstance } from '../plugins/pluginsCommon.ts'
import { isNodeCorePublicError } from './nodeCoreErrors.ts'

// biome-ignore lint/suspicious/noExplicitAny: free-form record, value types are up to the caller
export type FreeformRecord = Record<string, any>

/**
 * Codes for a token the caller sent that cannot be accepted. The `FAST_JWT_*` ones are the fast-jwt errors
 * that `@fastify/jwt` passes on as they are, as plain errors without a status code. The other fast-jwt codes
 * (invalid option, missing or unfetchable key, sign or verify failure) describe the JWT setup of the app
 * and are not listed, so they stay a 500.
 */
const invalidTokenErrors = new Set([
  'FST_JWT_AUTHORIZATION_TOKEN_INVALID',
  'FAST_JWT_INVALID_TYPE',
  'FAST_JWT_INVALID_ALGORITHM',
  'FAST_JWT_INVALID_CLAIM_TYPE',
  'FAST_JWT_INVALID_PAYLOAD',
  'FAST_JWT_MALFORMED',
  'FAST_JWT_INACTIVE',
  'FAST_JWT_INVALID_CRIT_HEADER',
])

const knownAuthErrors = new Set([
  'FST_JWT_NO_AUTHORIZATION_IN_HEADER',
  'FST_JWT_AUTHORIZATION_TOKEN_EXPIRED',
  ...invalidTokenErrors,
])

export type ErrorResponseObject = {
  statusCode: number
  headers?: Record<string, string>
  payload: {
    message: string
    code: string
    /**
     * @deprecated Compatibility alias of `code`, matching the `@lokalise/node-core` payload shape. The built-in
     * mapping keeps emitting it alongside `code`; it will be dropped in a future major version.
     */
    errorCode?: string
    details?: FreeformRecord
  }
}

// Shared by reference across responses, so it is frozen: a consumer wrapper that mutates the returned
// payload would otherwise leak that mutation into every later 500 in the process.
const INTERNAL_SERVER_ERROR_PAYLOAD: ErrorResponseObject['payload'] = Object.freeze({
  message: 'Internal server error',
  code: 'INTERNAL_SERVER_ERROR',
  errorCode: 'INTERNAL_SERVER_ERROR',
})

export function isZodError(value: unknown): value is ZodError {
  return (value as ZodError).name === 'ZodError'
}

function resolveLogObject(error: unknown): FreeformRecord {
  return {
    msg: isObject(error) ? error.message : JSON.stringify(error),
    err: error,
  }
}

export function defaultResolveResponseObject(error: FreeformRecord): ErrorResponseObject {
  if (LokaliseInternalError.isInstance(error)) {
    return {
      statusCode: 500,
      payload: INTERNAL_SERVER_ERROR_PAYLOAD,
    }
  }

  if (LokalisePublicError.isInstance(error)) {
    return {
      statusCode: error.httpStatusCode,
      payload: error.toPayload(),
    }
  }

  if (isNodeCorePublicError(error)) {
    return {
      statusCode: error.httpStatusCode ?? 500,
      payload: {
        message: error.message,
        code: error.errorCode,
        errorCode: error.errorCode,
        details: error.details,
      },
    }
  }

  if (hasZodFastifySchemaValidationErrors(error)) {
    return {
      statusCode: 400,
      payload: {
        message: 'Invalid params',
        code: 'VALIDATION_ERROR',
        errorCode: 'VALIDATION_ERROR',
        details: {
          error: error.validation,
        },
      },
    }
  }

  if (isResponseSerializationError(error)) {
    return {
      statusCode: 500,
      payload: {
        message: 'Invalid response',
        code: 'RESPONSE_VALIDATION_ERROR',
        errorCode: 'RESPONSE_VALIDATION_ERROR',
        details: {
          error: error.cause.issues,
          method: error.method,
          url: error.url,
        },
      },
    }
  }

  if (isStandardizedError(error)) {
    if (knownAuthErrors.has(error.code)) {
      const message = invalidTokenErrors.has(error.code)
        ? 'Authorization token is invalid'
        : error.message

      return {
        statusCode: 401,
        payload: {
          message,
          code: 'AUTH_FAILED',
          errorCode: 'AUTH_FAILED',
        },
      }
    }
  }

  if (error instanceof FastifyError) {
    return resolveFastifyErrorResponseObject(error)
  }

  return {
    statusCode: 500,
    payload: INTERNAL_SERVER_ERROR_PAYLOAD,
  }
}

function resolveFastifyErrorResponseObject(error: FastifyError): ErrorResponseObject {
  if (error.statusCode === undefined || error.statusCode >= 500) {
    return {
      statusCode: error.statusCode ?? 500,
      payload: INTERNAL_SERVER_ERROR_PAYLOAD,
    }
  }

  return {
    statusCode: error.statusCode,
    payload: {
      message: error.message,
      code: error.code,
      errorCode: error.code,
    },
  }
}

export type ErrorHandlerParams = {
  errorReporter: ErrorReporter
  resolveResponseObject?: (error: FreeformRecord) => ErrorResponseObject | undefined
  resolveLogObject?: (error: unknown) => FreeformRecord | undefined
}

export function createErrorHandler(
  params: ErrorHandlerParams,
): (
  this: AnyFastifyInstance,
  error: FreeformRecord,
  request: FastifyRequest,
  reply: FastifyReply,
) => void {
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: This fn is quite readable
  return async function errorHandler(
    this: AnyFastifyInstance,
    error: FreeformRecord,
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    const responseObject =
      params.resolveResponseObject?.(error) ?? defaultResolveResponseObject(error)

    if (responseObject.statusCode >= 500) {
      params.errorReporter.report({
        error: Error.isError(error) ? error : new Error('Unhandled error'),
        context: {
          request: {
            url: request.url,
            params: request.params,
            method: request.method,
            routerPath: request.routeOptions.url,
          },
          'x-request-id': request.id,
          // If error is not an instance of Error, include its properties in the context for additional information.
          // Error details are included in the 'error' property above, so duplicating them in the context is unnecessary.
          ...(!Error.isError(error) ? error : {}),
        },
      })

      const logObject = params.resolveLogObject?.(error) ?? resolveLogObject(error)

      // Potentially, request can break before we resolved the context
      const reqLogger = request.reqContext?.logger ?? request.log

      reqLogger.error(logObject)
    }

    // reply.sse is only decorated when the app registers @fastify/sse
    const sse: SSEReplyInterface | undefined = reply.sse

    // headersSent distinguishes an actually started SSE stream
    if (sse?.isConnected && reply.raw.headersSent) {
      try {
        await sse.send({ event: 'error', data: responseObject.payload })
      } catch (err) {
        // Potentially, request can break before we resolved the context
        const reqLogger = request.reqContext?.logger ?? request.log

        reqLogger.error(err, 'Failed to send SSE error')
      } finally {
        sse.close()
      }

      return
    }

    void reply
      .headers(responseObject.headers ?? {})
      .status(responseObject.statusCode)
      .send(responseObject.payload)
  }
}
