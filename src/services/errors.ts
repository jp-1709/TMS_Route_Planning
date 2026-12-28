export type ApiErrorKind = 'network' | 'auth' | 'permission' | 'not_found' | 'validation' | 'conflict' | 'server'

/** Every transport failure reaches the UI as this class, with a message that is safe to show. */
export class ApiError extends Error {
  readonly kind: ApiErrorKind
  /** Field name to message, for form errors. */
  readonly fields: Record<string, string>
  constructor(kind: ApiErrorKind, message: string, fields: Record<string, string> = {}) {
    super(message)
    this.name = 'ApiError'
    this.kind = kind
    this.fields = fields
  }
}

/** The document changed on the server after it was loaded. Carries the current server copy. */
export class ConflictError extends ApiError {
  readonly current: Record<string, unknown> | null
  constructor(message: string, current: Record<string, unknown> | null) {
    super('conflict', message)
    this.name = 'ConflictError'
    this.current = current
  }
}

export const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'
export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e))
/** Retrying only helps when the request never got a real answer. */
export const isRetryable = (e: unknown) => e instanceof ApiError && (e.kind === 'network' || e.kind === 'server')
