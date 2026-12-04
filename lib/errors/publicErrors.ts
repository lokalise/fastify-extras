import { definePublicError, ErrorType, PublicError } from '@lokalise/errors'

type OptionalMessageErrorParams = {
  message?: string
  cause?: unknown
}

export class EmptyTokenError extends PublicError.from(
  definePublicError({ code: 'EMPTY_TOKEN', type: ErrorType.UNAUTHENTICATED }),
) {
  constructor(params: OptionalMessageErrorParams = {}) {
    super({ message: params.message ?? 'Empty token', cause: params.cause })
  }
}

export class AuthFailedError extends PublicError.from(
  definePublicError({ code: 'AUTH_FAILED', type: ErrorType.UNAUTHENTICATED }),
) {
  constructor(params: OptionalMessageErrorParams = {}) {
    super({ message: params.message ?? 'Authentication failed', cause: params.cause })
  }
}
