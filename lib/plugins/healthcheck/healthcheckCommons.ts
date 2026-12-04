import type { Either } from '@lokalise/universal-ts-utils/either'
import type { AnyFastifyInstance } from '../pluginsCommon.ts'

export type HealthChecker = (app: AnyFastifyInstance) => Promise<Either<Error, true>>

/**
 * Returns error (if fail) or null (if pass)
 */
export type HealthCheckerSync = (app: AnyFastifyInstance) => Error | null

/**
 * Return a function which executes healthcheck and throws an error if it fails
 */
export const wrapHealthCheck = (app: AnyFastifyInstance, healthCheck: HealthChecker) => {
  return async () => {
    const response = await healthCheck(app)
    if (response.error) {
      throw response.error
    }
  }
}
