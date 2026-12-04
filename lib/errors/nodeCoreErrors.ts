import { types } from 'node:util'
import type { FreeformRecord } from './errorHandler.ts'

type NodeCoreErrorFields = {
  errorCode: string
  details?: FreeformRecord
}

export type NodeCoreInternalError = Error & NodeCoreErrorFields
export type NodeCorePublicError = Error & NodeCoreErrorFields & { httpStatusCode?: number }

const INTERNAL_ERROR_KEY = Symbol.for('INTERNAL_ERROR_KEY')
const PUBLIC_NON_RECOVERABLE_ERROR_KEY = Symbol.for('PUBLIC_NON_RECOVERABLE_ERROR_KEY')

/** Matches an `InternalError` created by `@lokalise/node-core`, the way its `isInternalError` does. */
export const isNodeCoreInternalError = (error: unknown): error is NodeCoreInternalError =>
  types.isNativeError(error) &&
  (Reflect.get(error, INTERNAL_ERROR_KEY) === true || error.name === 'InternalError')

/** Matches a `PublicNonRecoverableError` created by `@lokalise/node-core`, the way its `isPublicNonRecoverableError` does. */
export const isNodeCorePublicError = (error: unknown): error is NodeCorePublicError =>
  types.isNativeError(error) &&
  (Reflect.get(error, PUBLIC_NON_RECOVERABLE_ERROR_KEY) === true ||
    error.name === 'PublicNonRecoverableError')
