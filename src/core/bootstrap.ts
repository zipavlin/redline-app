/** Public bootstrap fetch; any failure leaves the runtime config at its fail-closed defaults. */
import type { ApiClient } from '@/core/api/client'

/** Provider-specific registration field descriptor (structural; index-signature). */
export interface BootstrapField {
    name: string
    type: string
    label?: string
    placeholder?: string
    [key: string]: unknown
}

/** Wire shape of `GET /redline/api/bootstrap`. */
export interface BootstrapResponse {
    version: number
    features: string[]
    capabilities: {
        auth: {
            can_login: boolean
            can_register: boolean
            fields: BootstrapField[]
            can_select_role: boolean
            requires_approval: boolean
            requires_email_verification: boolean
            login_mode: 'credentials' | 'session'
        }
        mail: { configured: boolean }
    }
    csrf: { cookie: string; header: string }
}

/** Fail-closed runtime keys `applyBootstrap` produces, as the flat config. */
export interface BootstrapRuntimeConfig {
    features: string[]
    canLogin: boolean
    canRegister: boolean
    canSelectRole: boolean
    requiresApproval: boolean
    mailConfigured: boolean
    fields: BootstrapField[]
    csrfCookie: string
    loginMode: 'credentials' | 'session'
    /**
     * Transport-derived (same-origin → true), set by the entry points - never by
     * bootstrap. Only cookie transport can carry the host session cookie.
     */
    cookieTransport: boolean
    [key: string]: unknown
}

/** Fetch the public bootstrap payload; null on any failure, never throws. */
export async function fetchBootstrap(client: Pick<ApiClient, 'get'>): Promise<BootstrapResponse | null> {
    try {
        const result = await client.get<BootstrapResponse>('bootstrap')
        if (!result.ok) return null

        const data = result.data
        if (!data || typeof data !== 'object' || !Array.isArray(data.features) || !data.capabilities || !data.csrf) {
            return null
        }

        return data
    } catch {
        return null
    }
}

/**
 * Fold the nested bootstrap wire shape onto the flat runtime config keys, in place.
 * Only these nine keys are touched, so transport/placement/surface config survives.
 */
export function applyBootstrap(config: Record<string, unknown>, bootstrap: BootstrapResponse): void {
    config.features = bootstrap.features
    config.canLogin = bootstrap.capabilities.auth.can_login
    config.canRegister = bootstrap.capabilities.auth.can_register
    config.canSelectRole = bootstrap.capabilities.auth.can_select_role
    config.requiresApproval = bootstrap.capabilities.auth.requires_approval
    config.mailConfigured = bootstrap.capabilities.mail.configured
    config.fields = bootstrap.capabilities.auth.fields
    config.csrfCookie = bootstrap.csrf.cookie
    // Explicit comparison (not `??`) so an absent or garbage login_mode fails closed.
    const loginMode = bootstrap.capabilities.auth.login_mode
    config.loginMode = loginMode === 'session' ? 'session' : 'credentials'
}
