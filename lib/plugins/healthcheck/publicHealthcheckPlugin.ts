import type { Either } from '@lokalise/universal-ts-utils/either'
import { isError } from '@lokalise/universal-ts-utils/type/isError'
import type { FastifyPluginCallback } from 'fastify'
import fp from 'fastify-plugin'
import type { AnyFastifyInstance } from '../pluginsCommon.ts'
import type { HealthChecker } from './healthcheckCommons.ts'

export interface PublicHealthcheckPluginOptions {
  responsePayload?: Record<string, unknown>
  url?: string
  logLevel?: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent'
  healthChecks: readonly HealthCheck[]
  infoProviders?: readonly InfoProvider[]
}

export type InfoProvider = {
  name: string
  dataResolver: () => Record<string, unknown>
}

export type HealthCheck = {
  name: string
  isMandatory: boolean
  checker: HealthChecker
}

function plugin(
  app: AnyFastifyInstance,
  opts: PublicHealthcheckPluginOptions,
  done: () => void,
): void {
  const responsePayload = opts.responsePayload ?? {}
  app.route({
    url: opts.url ?? '/health',
    method: 'GET',
    logLevel: opts.logLevel ?? 'info',
    schema: {
      // hide route from swagger plugins
      hide: true,
    },

    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: handler aggregates the results of every configured healthcheck
    handler: async (_, reply) => {
      let isFullyHealthy = true
      let isPartiallyHealthy = false
      const healthChecks: Record<string, unknown> = {}

      if (opts.healthChecks.length) {
        const results = await Promise.all(
          opts.healthChecks.map(async (healthcheck) => {
            let result: Either<Error, true>
            try {
              result = await healthcheck.checker(app)
            } catch (err) {
              result = { error: isError(err) ? err : new Error(String(err)) }
            }
            if (result.error) {
              app.log.error(result.error, `${healthcheck.name} healthcheck has failed`)
            }
            return {
              name: healthcheck.name,
              result,
              isMandatory: healthcheck.isMandatory,
            }
          }),
        )

        for (let i = 0; i < results.length; i++) {
          const entry = results[i]
          if (!entry) continue

          healthChecks[entry.name] = entry.result.error ? 'FAIL' : 'HEALTHY'
          if (entry.result.error && opts.healthChecks[i]?.isMandatory) {
            isFullyHealthy = false
            isPartiallyHealthy = false
          }

          // Check if we are only partially healthy (only optional dependencies are failing)
          if (isFullyHealthy && entry.result.error && !opts.healthChecks[i]?.isMandatory) {
            isFullyHealthy = false
            isPartiallyHealthy = true
          }
        }
      }

      const extraInfo = opts.infoProviders
        ? opts.infoProviders.map((infoProvider) => {
            return {
              name: infoProvider.name,
              value: infoProvider.dataResolver(),
            }
          })
        : undefined

      return reply.status(isFullyHealthy || isPartiallyHealthy ? 200 : 500).send({
        ...responsePayload,
        checks: healthChecks,
        ...(extraInfo && { extraInfo }),
        heartbeat: isFullyHealthy ? 'HEALTHY' : isPartiallyHealthy ? 'PARTIALLY_HEALTHY' : 'FAIL',
      })
    },
  })
  done()
}

/**
 * @deprecated use commonSyncHealthcheckPlugin instead
 */
export const publicHealthcheckPlugin: FastifyPluginCallback<PublicHealthcheckPluginOptions> = fp(
  plugin,
  {
    fastify: '5.x',
    name: 'public-healthcheck-plugin',
  },
)
