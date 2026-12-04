import { definePublicError, ErrorType, PublicError } from '@lokalise/errors'

type OptionalMessageErrorParams = {
  message?: string
  cause?: unknown
}

export const emptyTokenErrorDefinition = definePublicError({
  code: 'EMPTY_TOKEN',
  type: ErrorType.UNAUTHENTICATED,
})

export const authFailedErrorDefinition = definePublicError({
  code: 'AUTH_FAILED',
  type: ErrorType.UNAUTHENTICATED,
})

export class EmptyTokenError extends PublicError.from(emptyTokenErrorDefinition) {
  constructor(params: OptionalMessageErrorParams = {}) {
    super({ message: params.message ?? 'Empty token', cause: params.cause })
  }
}

export class AuthFailedError extends PublicError.from(authFailedErrorDefinition) {
  constructor(params: OptionalMessageErrorParams = {}) {
    super({ message: params.message ?? 'Authentication failed', cause: params.cause })
  }
}
