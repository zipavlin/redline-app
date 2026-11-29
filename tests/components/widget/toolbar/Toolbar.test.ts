import { afterEach, describe, expect, it, vi } from 'vitest'
import { h, nextTick, provide, reactive } from 'vue'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { TooltipProvider } from 'reka-ui'

const { toastAdd } = vi.hoisted(() => ({ toastAdd: vi.fn() }))

vi.mock('@nuxt/ui/composables/useToast', () => ({ useToast: () => ({ add: toastAdd }) }))
vi.mock('@nuxt/ui/runtime/composables/useToast', () => ({ useToast: () => ({ add: toastAdd }) }))

import Toolbar from '@/components/widget/toolbar/Toolbar.vue'
import { useWalkthrough, type WalkthroughControls } from '@/composables/useWalkthrough'

let wrapper: VueWrapper | undefined

function makeStore() {
    return {
        auth: {
            user: { id: 'u1', name: 'Ada', email: 'ada@test.dev', role: 'reporter' } as Record<string, unknown> | null,
            callback: null as (() => void) | null,
        },
        settings: { position: 'bottom-right', theme: 'light', expanded: true },
        capabilities: { capture: false },
        report: { loaded: false, pending: null as Record<string, unknown> | null },
        filter: { type: null as string | null },
        mode: null as string | null,
        capturing: false,
        highlightIntent: false,
        unresolvedCount: 0,
        feature: () => true,
        loadReports: vi.fn(),
        unloadReports: vi.fn(),
        closeReport: vi.fn(),
    }
}

/** Real toolbar + real composable: the reported bug lived in their binding, not in either alone. */
function mountToolbar() {
    const store = reactive(makeStore())
    let tour: WalkthroughControls | undefined
    const Host = {
        setup() {
            tour = useWalkthrough()
            provide('walkthrough', tour)
            return () => h(TooltipProvider, null, () => h(Toolbar))
        },
    }
    wrapper = mount(Host, {
        global: {
            provide: {
                redline: { api: { auth: { logout: vi.fn() } }, config: { dashboard: 'https://app.test/redline' } },
                store,
                modeManager: { activatePin: vi.fn(), activateAnnotation: vi.fn(), activateVideo: vi.fn(), exitCurrentMode: vi.fn() },
            },
        },
    })
    return { store, tour: tour! }
}

function ringedButtons() {
    return wrapper!.findAll('button.ring-2')
}

function commentButton() {
    return wrapper!.find('button[aria-label="Pin a comment"]')
}

afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
    vi.restoreAllMocks()
})

describe('Toolbar walkthrough ring', () => {
    it('shows no ring for a signed-in user with the toolbar expanded and no tour running', async () => {
        const { store, tour } = mountToolbar()
        await flushPromises()

        // The exact reported scenario: authenticated, expanded, tour inactive.
        expect(store.auth.user).not.toBeNull()
        expect(store.settings.expanded).toBe(true)
        expect(tour.active).toBe(false)
        expect(tour.steps.length).toBeGreaterThan(0)
        expect(ringedButtons()).toHaveLength(0)
    })

    it('rings only the current target while the tour runs', async () => {
        const { tour } = mountToolbar()
        await flushPromises()

        tour.start()
        await flushPromises()

        expect(ringedButtons()).toHaveLength(1)
        expect(commentButton().classes()).toContain('ring-2')

        tour.next()
        await flushPromises()

        expect(ringedButtons()).toHaveLength(1)
        expect(commentButton().classes()).not.toContain('ring-2')

        tour.finish()
        await flushPromises()

        expect(ringedButtons()).toHaveLength(0)
    })
})

describe('Toolbar signed-out state', () => {
    it('opens the login flow and never expands the action stack', async () => {
        const { store } = mountToolbar()
        store.auth.user = null
        await nextTick()

        // The only signed-out control is the logo; the action stack exists only for a user.
        expect(commentButton().exists()).toBe(false)

        await wrapper!.find('button[aria-label="Log in to Redline"]').trigger('click')
        await nextTick()

        expect(store.auth.callback).toBeTypeOf('function')
        expect(commentButton().exists()).toBe(false)
    })
})

describe('Toolbar highlight intent state', () => {
    it('marks the report button active while the highlight intent is armed', async () => {
        const { store } = mountToolbar()
        await flushPromises()

        expect(commentButton().attributes('data-active')).toBe('false')

        store.highlightIntent = true
        await nextTick()
        expect(commentButton().attributes('data-active')).toBe('true')

        store.highlightIntent = false
        await nextTick()
        expect(commentButton().attributes('data-active')).toBe('false')
    })
})