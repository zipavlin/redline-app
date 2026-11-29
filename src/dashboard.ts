/** Redline dashboard entry point: a Vue SPA registered as the `<redline-dashboard>` custom element. */
import '../css/redline-dashboard.css'

import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHistory } from 'vue-router'
import ui from '@nuxt/ui/vue-plugin'
import { VueQueryPlugin } from '@tanstack/vue-query'

import { ApiClient } from '@/core/api/client'
import { BearerTransport, CookieTransport, type AuthTransport } from '@/core/api/auth-transport'
import { removeDashboardLoader, showDashboardLoader } from '@/core/dashboard-loader'
import { applyBootstrap, fetchBootstrap } from '@/core/bootstrap'
import { makeApi, type Api } from '@/resources/api'
import { applyDashboardFavicon } from '@/core/favicon'
import { identity } from '@/core/storage'
import { vueQueryOptions } from '@/core/api/query-client'
import { useDashboardStore } from '@/store/dashboard'
import type { AuthField } from '@/resources/user/model'

import DashboardApp from '@/components/dashboard/Dashboard.vue'
import AuthView from '@/components/dashboard/AuthView.vue'
import ResetPasswordView from '@/components/dashboard/ResetPassword.vue'
import Home from '@/components/dashboard/pages/Home.vue'
import Reports from '@/components/dashboard/pages/Reports.vue'
import Users from '@/components/dashboard/pages/Users.vue'

export interface DashboardConfig {
    url: string
    base: string
    features: string[]
    requiresApproval: boolean
    mailConfigured: boolean
    fields: AuthField[]
    theme: string
    el: string | HTMLElement
    surface: 'widget' | 'dashboard'
    canLogin: boolean
    canRegister: boolean
    canSelectRole: boolean
    csrfCookie: string
    loginMode: 'credentials' | 'session'
    cookieTransport: boolean
}

class RedlineDashboard {
    config: DashboardConfig
    api: Api
    #client: ApiClient
    #transport: AuthTransport

    constructor(config: Partial<DashboardConfig> = {}) {
        const url = config.url ?? location.origin + '/redline/api'

        /** Same-origin uses cookie auth; cross-origin/cloud uses a Bearer token from the identity facade. */
        const sameOrigin = new URL(url, location.href).origin === location.origin

        this.config = {
            url,
            base: config.base ?? '/redline',
            features: config.features ?? [],
            requiresApproval: config.requiresApproval ?? false,
            mailConfigured: config.mailConfigured ?? false,
            fields: config.fields ?? [],
            theme: config.theme ?? 'dark',
            el: config.el ?? '#redline-dashboard',
            surface: config.surface ?? 'dashboard',
            canLogin: config.canLogin ?? true,
            canRegister: config.canRegister ?? false,
            canSelectRole: config.canSelectRole ?? false,
            csrfCookie: config.csrfCookie ?? 'redline_csrf',
            loginMode: config.loginMode ?? 'credentials',
            cookieTransport: sameOrigin,
        }

        this.#transport = sameOrigin
            ? new CookieTransport(this.config.csrfCookie)
            : new BearerTransport(() => identity.getToken())

        this.#client = new ApiClient(this.config.url, this.#transport)
        this.api = makeApi(this.#client)
    }

    /** Fetch bootstrap, fold it onto the runtime config, then boot the SPA; bootstrap fails closed to the defaults. */
    async init(): Promise<void> {
        const bootstrap = await fetchBootstrap(this.#client)
        if (bootstrap) {
            applyBootstrap(this.config as unknown as Record<string, unknown>, bootstrap)
            if (this.#transport instanceof CookieTransport) {
                this.#transport.setCsrfName(bootstrap.csrf.cookie)
                this.#transport.setHeaderName(bootstrap.csrf.header)
            }
        }
        this.#bootstrap()
    }

    #bootstrap() {
        const router = createRouter({
            history: createWebHistory(this.config.base),
            routes: [
                { path: '/', name: 'home', component: Home },
                { path: '/reports', name: 'reports', component: Reports },
                { path: '/users', name: 'users', component: Users },
                { path: '/reset-password', name: 'reset-password', component: ResetPasswordView, meta: { standalone: true } },
                { path: '/register', name: 'register', component: AuthView, meta: { standalone: true } },
            ],
        })

        const app = createApp(DashboardApp)
        app.use(createPinia())
        app.use(router)
        app.use(ui)
        app.use(VueQueryPlugin, vueQueryOptions())
        app.provide('redline', this)

        /** Create the store within the app context so its inject('redline') resolves, then provide it as 'store'. */
        const store = app.runWithContext(() => useDashboardStore())
        app.provide('store', store)

        /** Set the tab favicon while the SPA boots - fire-and-forget, never blocks mount. */
        applyDashboardFavicon()

        /**
         * The SPA is about to mount: drop the startup loader. mount() replaces
         * the element's content, so the overlay must be gone first.
         */
        removeDashboardLoader()

        app.mount(this.config.el)
    }
}

/**
 * Thin bootstrap: read kebab-case attributes and mount the SPA directly onto this
 * element (app.mount accepts an Element - no child div).
 */

class RedlineDashboardElement extends HTMLElement {
    private _bootstrapped = false

    connectedCallback() {
        if (this._bootstrapped) return
        this._bootstrapped = true

        /**
         * Show the startup loader now, before the SPA mounts. The Blade shell may
         * ship static loader markup with the same id; showDashboardLoader reuses it.
         */
        showDashboardLoader(this)

        /** Apply the theme early so the page doesn't flash light before Dashboard.vue toggles the class on mount. */
        const theme = this.getAttribute('theme')
        if (theme) document.documentElement.classList.toggle('dark', theme === 'dark')

        /** Only present attributes are forwarded; absent ones fall back to the constructor defaults. `el` and `surface` are not attributes. */
        const has = (name: string) => this.hasAttribute(name)
        const get = (name: string) => this.getAttribute(name) ?? ''

        const config: Partial<DashboardConfig> = {
            el: this,
            surface: 'dashboard',
        }
        if (has('api')) config.url = get('api')
        if (has('dashboard')) config.base = get('dashboard')
        if (has('csrf')) config.csrfCookie = get('csrf')
        if (has('theme')) config.theme = get('theme')

        void new RedlineDashboard(config).init()
    }
}

if (!customElements.get('redline-dashboard')) {
    customElements.define('redline-dashboard', RedlineDashboardElement)
}

export default RedlineDashboard
