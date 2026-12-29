let cachedAccessToken: string | null = null

export function setClientAccessToken(token: string | null | undefined) {
  cachedAccessToken = token || null
}

export function getClientAccessToken(): string | null {
  return cachedAccessToken
}

export function getPublicBackendUrl(): string {
  return (process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:4000').replace(/\/+$/, '')
}

export function getServerBackendUrl(): string {
  return (process.env.BACKEND_URL || process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:4000').replace(/\/+$/, '')
}

/**
 * Browser fetch helper that targets the NestJS backend and automatically attaches
 * the JWT Bearer token from the active NextAuth session.
 */
export function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const url = path.startsWith('http') ? path : `${getPublicBackendUrl()}${path.startsWith('/') ? path : `/${path}`}`
  const headers = new Headers(init.headers)
  const token = getClientAccessToken()
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  return fetch(url, { ...init, headers })
}

/**
 * Server Component fetch helper targeting the NestJS backend with an explicit JWT token.
 */
export function serverApiFetch(path: string, accessToken: string, init: RequestInit = {}): Promise<Response> {
  const url = path.startsWith('http') ? path : `${getServerBackendUrl()}${path.startsWith('/') ? path : `/${path}`}`
  const headers = new Headers(init.headers)
  if (accessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${accessToken}`)
  }
  return fetch(url, { ...init, headers, cache: init.cache ?? 'no-store' })
}
