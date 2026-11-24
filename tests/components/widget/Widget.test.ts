import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'

const { toastAdd, shortcuts, storeMock } = vi.hoisted(() => ({
    toastAdd: vi.fn(),
    shortcuts: { value: undefined as unknown },
    storeMock: {
        auth: { user: { id: 'u1', name: 'Ada', email: 'ada@test.dev', role: 'reporter' }, callback: null },
        settings: { theme: 'light', position: 'bottom-right', expanded: true },
        capabilities: { capture: false },
        report: { list: [], loaded: false, active: null, activeEl: null, pending: null as Record<string, unknown> | null },
        filter: { type: null as string | null },
        mode: null as string | null,
        capturing: false,
        highlightCapture: false,
        highlightIntent: false,
        unresolvedCount: 0,
        feature: () => false,
        loadReports: vi.fn(),
        unloadReports: vi.fn(),
        closeReport: vi.fn(),
        sortReports: vi.fn(),
    },
}))

vi.mock('@nuxt/ui/composables/useToast', () => ({ useToast: () => ({ add: toastAdd }) }))
vi.mock('@nuxt/ui/runtime/composables/useToast', () => ({ useToast: () => ({ add: toastAdd }) }))
vi.mock('@nuxt/ui/composables/defineShortcuts', () => ({
    defineShortcuts: (map: unknown) => { shortcuts.value = map },
}))
vi.mock('@nuxt/ui/components/App.vue', () => ({
    default: { name: 'UAppStub', template: '<div><slot /></div>' },
}))
vi.mock('@/core/bootstrap', () => ({
    fetchBootstrap: vi.fn().mockResolvedValue(null),
    applyBootstrap: vi.fn(),
}))
vi.mock('@/core/browser', () => ({ canCapture: () => false }))
vi.mock('@/store/widget', () => ({ useWidgetStore: () => storeMock }))
vi.mock('@/composables/useWalkthrough', () => ({
    useWalkthrough: () => ({ active: false, steps: [], start: vi.fn(), next: vi.fn(), finish: vi.fn() }),
}))
vi.mock('@/components/widget/toolbar/Toolbar.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/widget/toolbar/GuestToolbar.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/widget/pin/PinOverlay.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/widget/pin/PinLayer.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/widget/report/Report.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/shared/auth/AuthLogin.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/widget/create/CreateReport.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/widget/create/CreateAnnotation.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/widget/create/CreateVideo.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/shared/ui/ConfirmDialog.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/widget/walkthrough/WalkthroughPrompt.vue', () => ({ default: { template: '<div />' } }))

import Widget from '@/components/widget/Widget.ce.vue'
import { collectSystemSections } from '@/core/system'
import { fetchBootstrap, type BootstrapResponse } from '@/core/bootstrap'
import { buildConsoleSection, buildDiagnosticsSections, installCapture, setCaptureRecording } from '@/core/diagnostics'

type ShortcutMap = {
    alt_c: () => void
    alt_h: () => void
    escape: { handler: () => void }
}

let wrapper: VueWrapper | undefined

async function mountWidget() {
    wrapper = mount(Widget, { props: { api: 'https://app.test/redline/api' } })
    await flushPromises()
    return shortcuts.value as ShortcutMap
}

const pageError = console.error
const pageFetch = globalThis.fetch
const pageOpen = XMLHttpRequest.prototype.open
const pageSend = XMLHttpRequest.prototype.send

afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
    storeMock.highlightIntent = false
    storeMock.report.pending = null
    storeMock.auth.user = { id: 'u1', name: 'Ada', email: 'ada@test.dev', role: 'reporter' }
    document.body.innerHTML = ''
    delete (window as { Redline?: unknown }).Redline
    console.error = pageError
    globalThis.fetch = pageFetch
    XMLHttpRequest.prototype.open = pageOpen
    XMLHttpRequest.prototype.send = pageSend
    vi.restoreAllMocks()
})

describe('Widget highlight intent', () => {
    it('arms and disarms the intent with Alt+H', async () => {
        const map = await mountWidget()

        map.alt_h()
        expect(storeMock.highlightIntent).toBe(true)

        map.alt_h()
        expect(storeMock.highlightIntent).toBe(false)
    })

    it('disarms the intent with Escape', async () => {
        const map = await mountWidget()
        map.alt_h()

        map.escape.handler()

        expect(storeMock.highlightIntent).toBe(false)
    })

    it('disarms the intent when another capture mode activates', async () => {
        const map = await mountWidget()
        map.alt_h()

        map.alt_c()

        expect(storeMock.highlightIntent).toBe(false)
    })

    it('refuses to arm while a composer is open', async () => {
        const map = await mountWidget()
        storeMock.report.pending = { pin: { x: 50, y: 50 }, element: null }

        map.alt_h()

        expect(storeMock.highlightIntent).toBe(false)
        expect(toastAdd).toHaveBeenCalledWith({ title: 'Finish the open report first', color: 'info' })
    })

    it('does not arm for an unauthenticated non-guest user', async () => {
        const map = await mountWidget()
        storeMock.auth.user = null

        map.alt_h()

        expect(storeMock.highlightIntent).toBe(false)
    })

    it('opens the prefilled composer from the next selection without creating a report', async () => {
        await mountWidget()
        storeMock.highlightIntent = true

        document.body.innerHTML = '<p id="quote">alpha price beta price</p>'
        const paragraph = document.getElementById('quote') as HTMLElement
        Object.defineProperty(paragraph, 'getBoundingClientRect', {
            configurable: true,
            value: () => ({ left: 0, top: 100, width: 100, height: 60, right: 100, bottom: 160, x: 0, y: 100, toJSON() {} }),
        })
        const range = document.createRange()
        range.setStart(paragraph.firstChild!, 17)
        range.setEnd(paragraph.firstChild!, 22)
        vi.spyOn(window, 'getSelection').mockReturnValue({
            isCollapsed: false,
            rangeCount: 1,
            getRangeAt: () => range,
            toString: () => range.toString(),
            anchorNode: range.startContainer,
            focusNode: range.endContainer,
        } as unknown as Selection)

        document.dispatchEvent(new MouseEvent('mouseup', { button: 0 }))

        expect(storeMock.highlightIntent).toBe(false)
        expect(storeMock.report.pending).toMatchObject({
            pin: { x: 100, y: 50 },
            highlight: { text: 'price', display: 'price', occurrence: 1 },
        })
        expect(storeMock.loadReports).not.toHaveBeenCalled()
    })

    it('does not overwrite a composer that opened while the intent was armed', async () => {
        await mountWidget()
        storeMock.highlightIntent = true
        const pending = { pin: { x: 1, y: 2 }, element: null }
        storeMock.report.pending = pending

        document.body.innerHTML = '<p id="quote">alpha price</p>'
        const paragraph = document.getElementById('quote') as HTMLElement
        const range = document.createRange()
        range.setStart(paragraph.firstChild!, 0)
        range.setEnd(paragraph.firstChild!, 5)
        vi.spyOn(window, 'getSelection').mockReturnValue({
            isCollapsed: false,
            rangeCount: 1,
            getRangeAt: () => range,
            toString: () => range.toString(),
            anchorNode: range.startContainer,
            focusNode: range.endContainer,
        } as unknown as Selection)

        document.dispatchEvent(new MouseEvent('mouseup', { button: 0 }))

        expect(storeMock.report.pending).toBe(pending)
        expect(storeMock.highlightIntent).toBe(false)
    })
})

describe('Widget system callback registration', () => {
    it('installs the API before announcing redline-ready', async () => {
        vi.spyOn(document, 'readyState', 'get').mockReturnValue('complete')
        let detail: { onSystemData?: (fn: (element: Element | null) => unknown) => void } | undefined
        const heard = vi.fn((event: Event) => {
            detail = (event as CustomEvent).detail
        })
        window.addEventListener('redline-ready', heard, { once: true })

        await mountWidget()

        expect(heard).toHaveBeenCalledTimes(1)
        expect(detail).toBe(window.Redline)
        detail!.onSystemData!(() => ({ page: { a: 1 } }))
        expect(collectSystemSections(null)).toEqual({ page: { a: 1 } })
    })
})

describe('Widget capture gate', () => {
    const bootstrapWith = (features: string[]): BootstrapResponse => ({
        version: 4,
        features,
        capabilities: {
            guest_reporting: false,
            auth: {
                can_login: true,
                can_register: false,
                fields: [],
                can_select_role: false,
                requires_approval: false,
                requires_email_verification: false,
                login_mode: 'credentials',
            },
            mail: { configured: false },
        },
        csrf: { cookie: 'redline_csrf', header: 'X-Redline-CSRF' },
    })

    it('without diagnostics a bootstrap never installs capture and an unreachable one decides nothing', async () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.mocked(fetchBootstrap).mockResolvedValue(bootstrapWith(['comments']))

        await mountWidget()

        console.error('not captured')
        expect(buildConsoleSection()).toEqual([])
        expect(console.error).toBe(errorSpy)

        vi.mocked(fetchBootstrap).mockResolvedValue(null)

        await mountWidget()

        console.error('still uncaptured')
        expect(buildConsoleSection()).toEqual([])
        expect(console.error).toBe(errorSpy)
    })

    it('an eagerly installed capture keeps its load-time records through a bootstrap that confirms diagnostics', async () => {
        vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading')
        vi.spyOn(console, 'error').mockImplementation(() => {})
        // The test above left the file-scoped gate off; on a fresh page recording starts at install.
        setCaptureRecording(false)
        setCaptureRecording(true)
        installCapture()

        console.error('load-time failure')

        vi.mocked(fetchBootstrap).mockResolvedValue(bootstrapWith(['diagnostics']))
        await mountWidget()

        const eagerRecord = [{ timestamp: expect.any(String), message: 'load-time failure' }]
        expect(buildConsoleSection()).toEqual(eagerRecord)
        expect(buildDiagnosticsSections().console).toEqual(eagerRecord)

        // An unreachable bootstrap decides nothing: the eager window survives.
        vi.mocked(fetchBootstrap).mockResolvedValue(null)
        await mountWidget()

        expect(buildConsoleSection()).toEqual(eagerRecord)
    })
})
