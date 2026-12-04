import { InternalError } from '@lokalise/errors'
import type { ErrorReporter } from '@lokalise/observability'
import { isError } from '@lokalise/universal-ts-utils/type/isError'
import type { FastifyInstance, FastifyPluginCallback } from 'fastify'
import fp from 'fastify-plugin'
import { stdSerializers } from 'pino'

export const commonErrorObjectResolver: ErrorObjectResolver = (
  err: unknown,
  correlationId?: string,
): unknown => {
  return {
    ...stdSerializers.err(err as Error),
    'x-request-id': correlationId,
  }
}

export type ErrorObjectResolver = (err: unknown, correlationId?: string) => unknown

export interface UnhandledExceptionPluginOptions {
  errorObjectResolver: ErrorObjectResolver
  errorReporter: ErrorReporter
  shutdownAfterHandling: boolean
}

function handler(app: FastifyInstance, opts: UnhandledExceptionPluginOptions, err: Error): void {
  const logObject = opts.errorObjectResolver(err)
  app.log.fatal(logObject, 'uncaught exception detected')
  opts.errorReporter.report({
    error: err,
  })

  if (opts.shutdownAfterHandling) {
    // shutdown the server gracefully
    app.close(() => {
      process.exit(1) // then exit
    })
  }
}

function plugin(app: FastifyInstance, opts: UnhandledExceptionPluginOptions, done: () => void) {
  // Handle unhandled exceptions
  process.on('unhandledRejection', (err) => {
    const error = isError(err)
      ? err
      : InternalError.create({
          code: 'UNHANDLED_REJECTION',
          message: 'Unhandled rejection',
          details: {
            errorObject: JSON.stringify(err),
          },
        })
    handler(app, opts, error)
  })
  process.on('uncaughtException', (err) => handler(app, opts, err))
  done()
}

export const unhandledExceptionPlugin: FastifyPluginCallback<UnhandledExceptionPluginOptions> = fp(
  plugin,
  {
    fastify: '5.x',
    name: 'unhandled-exception-plugin',
  },
)
