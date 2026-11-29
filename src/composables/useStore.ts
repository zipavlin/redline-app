/**
 * Resolve the store provided by the current app root, so shared components work in
 * either app. The contract is declared here (client-owned) to keep `composables/`
 * below `store/` in the dependency layering.
 */
import { inject } from 'vue'

/** The auth user surface used by cross-app components. */
export interface SharedStoreUser {
    id: string
    name: string
    email: string
    role: string
    [key: string]: unknown
}

export interface SharedStoreAuth {
    user: SharedStoreUser | null
    callback: (() => void) | null
    authView: 'login' | 'register'
}

/**
 * Minimal contract both app stores satisfy. `activateSession` is declared as a
 * method (not an arrow property) so parameter assignability stays bivariant - the
 * concrete stores accept the narrower `AuthUser`.
 */
export interface SharedStore {
    auth: SharedStoreAuth
    activateSession(user: SharedStoreUser, token?: string, options?: { rememberMe?: boolean }): void
}

export function useStore<TStore extends SharedStore = SharedStore>(): TStore {
    const store = inject<TStore>('store')
    if (!store) {
        throw new Error('[redline] No store provided. The app root must call app.provide("store", useXStore()).')
    }
    return store
}
