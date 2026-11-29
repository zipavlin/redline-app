/** Redline widget entry point: a Vue custom element rendered into a Shadow DOM. */
import { defineCustomElement } from 'vue'
import { createPinia } from 'pinia'
import ui from '@nuxt/ui/vue-plugin'
import { VueQueryPlugin } from '@tanstack/vue-query'
import { routeLocationKey, type RouteLocationNormalizedLoaded } from 'vue-router'

import { vueQueryOptions } from '@/core/api/query-client'
import { installCapture } from '@/core/diagnostics'
import Widget from '@/components/widget/Widget.ce.vue'

/** Compiled Tailwind + Nuxt UI stylesheet; prepended to the component's styles so its <style> still wins. */
import css from '../css/redline.css?inline'

// Eager capture install: the injected production script tag carries
// data-redline-capture when the backend feature is on, so capture starts ahead
// of the host's mount window. document.currentScript is null under dev ESM and
// deferred evaluation; those installs come from the bootstrap gate in
// Widget.ce.vue instead.
if (document.currentScript?.hasAttribute('data-redline-capture')) installCapture()

// eslint-disable-next-line @typescript-eslint/no-explicit-any
;(Widget as any).styles = [css, ...((Widget as { styles?: string[] }).styles || [])]

const RedlineElement = defineCustomElement(Widget, {
    configureApp(app) {
        // Dev-only shim: vite.config enables Nuxt UI's vue-router override in dev for the
        // dashboard, and that override applies to the router-less widget too. Its ULink
        // calls useRoute() (inject(routeLocationKey)) unconditionally, so with no route
        // provided every UButton warns "injection 'route location' not found". Provide the
        // same stub Nuxt UI uses without a router (stubs/none.js). Guarded by MODE, which is
        // "development" under dev/dev:build-widget and "production" under build, so the
        // vue-router import tree-shakes out of the production widget bundle.
        if (import.meta.env.MODE === 'development') {
            app.provide(routeLocationKey, {
                fullPath: '/',
                path: '/',
                name: null,
                params: {},
                query: {},
                hash: '',
                meta: {},
                matched: [],
                redirectedFrom: undefined,
            } as unknown as RouteLocationNormalizedLoaded)
        }

        app.use(createPinia())
        app.use(ui)
        app.use(VueQueryPlugin, vueQueryOptions())
    },
})

if (!customElements.get('redline-widget')) {
    customElements.define('redline-widget', RedlineElement)
}
