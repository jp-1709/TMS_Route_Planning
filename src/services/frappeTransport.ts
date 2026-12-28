import { ApiError, ConflictError, isAbort } from './errors'
import type { CallOptions, Transport } from './transport'
import type { Page } from './types'

/** Python module in the Frappe app that holds the whitelisted methods. See docs/frappe-api.md. */
const METHOD_PREFIX = 'ils_tms.api.'

interface FrappeErrorBody {
  exc_type?: string
  exception?: string
  _server_messages?: string
  current?: Record<string, unknown>
}

function serverMessage(body: FrappeErrorBody | null, fallback: string): string {
  try {
    const list = JSON.parse(body?._server_messages ?? '[]') as string[]
    const text = list.map((m) => (JSON.parse(m) as { message?: string }).message ?? '').filter(Boolean)
    // Frappe messages may contain HTML. They are shown as text, so tags are dropped.
    if (text.length) return text.join(' ').replace(/<[^>]*>/g, '')
  } catch {
    // Not in Frappe's usual format: use the exception line below.
  }
  return body?.exception?.replace(/^[\w.]+:\s*/, '') || fallback
}

function toError(status: number, body: FrappeErrorBody | null): ApiError {
  const message = serverMessage(body, `The server answered with status ${status}.`)
  if (body?.exc_type === 'TimestampMismatchError' || status === 409) return new ConflictError(message, body?.current ?? null)
  if (status === 401) return new ApiError('auth', message)
  if (status === 403) return new ApiError('permission', message)
  if (status === 404) return new ApiError('not_found', message)
  if (status === 417 || status === 422) return new ApiError('validation', message)
  return new ApiError('server', message)
}

export interface FrappeTransportOptions {
  baseUrl: string
  /** Frappe puts this on the page when it serves the app. */
  csrfToken?: () => string | undefined
}

export function createFrappeTransport({ baseUrl, csrfToken }: FrappeTransportOptions): Transport {
  const root = baseUrl.replace(/\/$/, '')

  async function request<T>(method: 'GET' | 'POST' | 'PUT', path: string, body?: object, opts?: CallOptions): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (body) headers['Content-Type'] = 'application/json'
    const token = csrfToken?.()
    if (token) headers['X-Frappe-CSRF-Token'] = token
    let res: Response
    try {
      res = await fetch(root + path, {
        method,
        headers,
        // Session cookie only. No token is ever kept in browser storage.
        credentials: 'include',
        body: body ? JSON.stringify(body) : undefined,
        signal: opts?.signal,
      })
    } catch (e) {
      if (isAbort(e)) throw e
      throw new ApiError('network', 'The server could not be reached. Check the connection and try again.')
    }
    const json = (await res.json().catch(() => null)) as T | null
    if (!res.ok) throw toError(res.status, json as FrappeErrorBody | null)
    if (json === null) throw new ApiError('server', 'The server sent a reply that is not valid JSON.')
    return json
  }

  const resource = (doctype: string, name?: string) =>
    `/api/resource/${encodeURIComponent(doctype)}${name === undefined ? '' : `/${encodeURIComponent(name)}`}`
  const callMethod = async (method: string, args: object, opts?: CallOptions) =>
    (await request<{ message: unknown }>('POST', `/api/method/${METHOD_PREFIX}${method}`, args, opts)).message

  return {
    // Frappe's own list endpoint has no total and no multi-value filter, so lists use one custom method.
    list: async (doctype, params, opts) => (await callMethod('list_documents', { doctype, ...params }, opts)) as Page<unknown>,
    get: async (doctype, name, opts) => (await request<{ data: unknown }>('GET', resource(doctype, name), undefined, opts)).data,
    insert: async (doctype, doc) => (await request<{ data: unknown }>('POST', resource(doctype), doc)).data,
    update: async (doctype, name, patch, modified) =>
      (await request<{ data: unknown }>('PUT', resource(doctype, name), { ...patch, modified })).data,
    call: callMethod,
  }
}
