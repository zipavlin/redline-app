/**
 * Auth transport abstraction - keeps the API client backend-agnostic.
 * Cookie auth: the JWT lives in an HttpOnly `redline_token` cookie (JS can never read
 * it), and the non-HttpOnly `redline_csrf` cookie must be echoed as `X-Redline-CSRF`
 * on state-changing requests. Cloud auth sends `Authorization: Bearer` instead.
 */

function readCookie(name: string): string | null {
    try {
        // Escape regex metacharacters so custom cookie names are matched literally.
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const match = document.cookie.match(new RegExp('(?:^|; )' + escaped + '=([^;]*)'))
        return match ? decodeURIComponent(match[1]) : null
    } catch {
        // document.cookie can throw in sandboxed iframes - treat as unreadable.
        return null
    }
}

export interface AuthTransport {
    isCookieBased: boolean
    apply(init: RequestInit, headers: Record<string, string>): void
}

/**
 * Same-origin cookie transport: sends credentials and echoes the CSRF cookie as the
 * CSRF header on non-GET; both names can be updated from the bootstrap payload.
 */
export class CookieTransport implements AuthTransport {
    readonly isCookieBased = true
    #csrfName: string
    #headerName = 'X-Redline-CSRF'

    constructor(csrfName = 'redline_csrf') {
        this.#csrfName = csrfName
    }

    apply(init: RequestInit, headers: Record<string, string>): void {
        init.credentials = 'same-origin'
        const method = init.method?.toUpperCase() ?? 'GET'
        if (method === 'GET') return
        const csrf = readCookie(this.#csrfName)
        if (csrf) headers[this.#headerName] = csrf
    }

    setCsrfName(name: string): void {
        this.#csrfName = name
    }

    setHeaderName(name: string): void {
        this.#headerName = name
    }
}

/** Cross-origin / cloud transport: never sends cookies; attaches `Authorization: Bearer` when a token exists. */
export class BearerTransport implements AuthTransport {
    readonly isCookieBased = false

    constructor(private readonly getToken: () => string | null) {}

    apply(init: RequestInit, headers: Record<string, string>): void {
        init.credentials = 'omit'
        const token = this.getToken()
        if (token) headers['Authorization'] = `Bearer ${token}`
    }
}
