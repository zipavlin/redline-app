/**
 * Shared API error parsing: normalizes Laravel validation payloads into a single
 * { fieldErrors, summary } result, never throwing on unexpected shapes.
 */

export interface ApiFieldErrors {
    [field: string]: string[]
}

export interface ParsedApiErrors {
    fieldErrors: ApiFieldErrors
    summary: string | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Deeply flatten an arbitrary value and keep only the string leaves (legacy shapes
 * nest arrays: `[["The name..."], ["The email..."]]`).
 */
function collectStrings(value: unknown, out: string[] = []): string[] {
    if (Array.isArray(value)) {
        for (const item of value) collectStrings(item, out)
    } else if (typeof value === 'string') {
        out.push(value)
    }
    return out
}

export function parseApiErrors(data: unknown): ParsedApiErrors {
    if (!isRecord(data)) {
        return { fieldErrors: {}, summary: null }
    }

    const errors = data.errors

    // No `errors` key - fall back to a top-level `message` string.
    if (errors === undefined || errors === null) {
        return typeof data.message === 'string'
            ? { fieldErrors: {}, summary: data.message }
            : { fieldErrors: {}, summary: null }
    }

    // Flat or deeply nested string array → joined summary.
    if (Array.isArray(errors)) {
        return { fieldErrors: {}, summary: collectStrings(errors).join(' ') || null }
    }

    // Field-keyed object; the summary stays null so errors render under their fields.
    if (isRecord(errors)) {
        const fieldErrors: ApiFieldErrors = {}
        for (const [field, value] of Object.entries(errors)) {
            // Scalar values are coerced only when truthy - `String(null)` → "null"
            // and `String(undefined)` → "undefined" would otherwise surface as fake
            // validation messages. Fields with no message are dropped entirely;
            // consumers resolve those with `?.join(' ') || false`.
            const messages = Array.isArray(value)
                ? value.filter((item): item is string => typeof item === 'string')
                : value
                    ? [String(value)]
                    : []
            if (messages.length > 0) {
                fieldErrors[field] = messages
            }
        }
        return { fieldErrors, summary: null }
    }

    // `errors` present but of an unexpected type (string, number…) - stay defensive, never throw.
    return { fieldErrors: {}, summary: null }
}

/**
 * Carries the HTTP status and response body alongside the message so retry logic and UI
 * can discriminate auth denies from retryable failures without re-fetching.
 */
export class ApiResponseError extends Error {
    readonly status: number
    readonly data?: unknown

    constructor(message: string, status: number, data?: unknown) {
        super(message)
        this.name = 'ApiResponseError'
        this.status = status
        this.data = data
    }
}

/**
 * Auth-deny statuses are never retried: a retry cannot fix them. A 403 is an
 * auth denial (dead session or a permission refusal) that would repeat
 * identically, and a 419 is an expired CSRF token that only a fresh page
 * load can renew.
 */
const AUTH_DENIAL_STATUSES = new Set([403, 419])

export function isAuthDenialStatus(status: number): boolean {
    return AUTH_DENIAL_STATUSES.has(status)
}

/**
 * The stable auth-deny discriminator under contract v3: every auth-denied
 * response is a 403 whose body carries this `error` field. Plain 403s
 * (member-policy denial, feature disabled, forbidden origin) carry no `error`
 * field, so only the body - never the status code alone - can tell a dead
 * session from a permission denial.
 */
export const UNAUTHENTICATED_MARKER = 'unauthenticated'

/** True when the body is a non-null object whose `error` is the v3 marker. */
export function isUnauthenticatedBody(data: unknown): boolean {
    return isRecord(data) && data.error === UNAUTHENTICATED_MARKER
}

/**
 * Duck-typed so plain Error with no status falls through and any error shape
 * carrying a matching numeric status (ApiResponseError included) is caught.
 */
export function isAuthDenialError(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) return false
    const status = (error as { status?: unknown }).status
    return typeof status === 'number' && isAuthDenialStatus(status)
}
