import { ApiError, ConflictError, isAbort } from '../errors'

/** Requests to a stock Frappe site: session cookie, no custom server code. */
export interface LiveClient {
  get<T>(method: string, args?: Record<string, unknown>, signal?: AbortSignal): Promise<T>
  post<T>(method: string, args: object, signal?: AbortSignal): Promise<T>
  insert<T>(doctype: string, doc: object): Promise<T>
  update<T>(doctype: string, name: string, patch: object, modified?: string): Promise<T>
}

interface ErrorBody {
  exc_type?: string
  exception?: string
  session_expired?: number
  _server_messages?: string
}

const plain = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()

function messageOf(body: ErrorBody | null, status: number): string {
  try {
    const list = (JSON.parse(body?._server_messages ?? '[]') as string[]).map((m) => plain((JSON.parse(m) as { message?: string }).message ?? '')).filter(Boolean)
    if (list.length) return list.join(' ')
  } catch {
    // Not in Frappe's usual format: use the exception line below.
  }
  return plain(body?.exception?.replace(/^[\w.]+:\s*/, '') ?? '') || `The server answered with status ${status}.`
}

/** Frappe answers 403, not 401, when nobody is signed in. Its `user_id` cookie tells the two apart. */
const signedOut = () => typeof document !== 'undefined' && !/(?:^|;\s*)user_id=(?!Guest(?:;|$))[^;]+/.test(document.cookie)

export function toLiveError(status: number, body: ErrorBody | null, guest: boolean): ApiError {
  const message = messageOf(body, status)
  if (body?.exc_type === 'TimestampMismatchError') return new ConflictError(message, null)
  if (status === 401 || (status === 403 && (guest || body?.session_expired))) return new ApiError('auth', 'Sign in to ERPNext to continue.')
  if (status === 403) return new ApiError('permission', message)
  if (status === 404) return new ApiError('not_found', message)
  if (status === 409 || status === 417 || status === 422) return new ApiError('validation', message)
  return new ApiError('server', message)
}

export function createLiveClient(baseUrl: string): LiveClient {
  const root = baseUrl.replace(/\/$/, '')
  let token: Promise<string> | null = null

  async function send(path: string, init: RequestInit): Promise<Response> {
    try {
      // eslint-disable-next-line no-restricted-globals -- this file is the transport's own network layer
      return await fetch(root + path, { credentials: 'include', ...init })
    } catch (e) {
      if (isAbort(e)) throw e
      throw new ApiError('network', 'The server could not be reached. Check the connection and try again.')
    }
  }
  async function read<T>(res: Response): Promise<T> {
    const body = (await res.json().catch(() => null)) as T | null
    if (!res.ok) throw toLiveError(res.status, body as ErrorBody | null, signedOut())
    if (body === null) throw new ApiError('server', 'The server sent a reply that is not valid JSON.')
    return body
  }
  /** Writes need the token of this session. Frappe only prints it on its own pages. */
  const csrf = () =>
    (token ??= (async () => {
      const own = (globalThis as { csrf_token?: string }).csrf_token
      if (own) return own
      const html = await (await send('/desk', { headers: { Accept: 'text/html' } })).text()
      const found = /csrf_token\s*=\s*"([^"]+)"/.exec(html)?.[1]
      if (!found) throw new ApiError('permission', 'Changes cannot be saved: this account has no access to the ERPNext desk.')
      return found
    })().catch((e: unknown) => {
      token = null
      throw e
    }))
  async function write<T>(method: 'POST' | 'PUT', path: string, body: object, signal?: AbortSignal): Promise<T> {
    const attempt = async () => send(path, { method, signal, headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Frappe-CSRF-Token': await csrf() }, body: JSON.stringify(body) })
    let res = await attempt()
    // A new sign-in brings a new token. The refused request changed nothing, so it is safe to send again.
    if (res.status === 400 && ((await res.clone().json().catch(() => null)) as ErrorBody | null)?.exc_type === 'CSRFTokenError') {
      token = null
      res = await attempt()
    }
    return read<T>(res)
  }
  const resource = (doctype: string) => `/api/resource/${encodeURIComponent(doctype)}`

  return {
    async get<T>(method: string, args: Record<string, unknown> = {}, signal?: AbortSignal) {
      const query = new URLSearchParams(Object.entries(args).flatMap(([k, v]) => (v === undefined ? [] : [[k, typeof v === 'string' ? v : JSON.stringify(v)]])))
      return (await read<{ message: T }>(await send(`/api/method/${method}?${query.toString()}`, { headers: { Accept: 'application/json' }, signal }))).message
    },
    post: async <T>(method: string, args: object, signal?: AbortSignal) => (await write<{ message: T }>('POST', `/api/method/${method}`, args, signal)).message,
    insert: async <T>(doctype: string, doc: object) => (await write<{ data: T }>('POST', resource(doctype), doc)).data,
    update: async <T>(doctype: string, name: string, patch: object, modified?: string) =>
      (await write<{ data: T }>('PUT', `${resource(doctype)}/${encodeURIComponent(name)}`, modified ? { ...patch, modified } : patch)).data,
  }
}
