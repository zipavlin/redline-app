import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The widget entry's heavy imports are stubbed; the capture module stays real,
 * because the eager install under test wraps the page globals.
 */
vi.mock('@/components/widget/Widget.ce.vue', () => ({ default: { name: 'WidgetStub' } }))
vi.mock('@nuxt/ui/vue-plugin', () => ({ default: { install: () => {} } }))
vi.mock('@/core/api/query-client', () => ({ vueQueryOptions: () => ({}) }))

const originalError = console.error
const originalFetch = globalThis.fetch
const originalOpen = XMLHttpRequest.prototype.open
const originalSend = XMLHttpRequest.prototype.send

/** Spoof document.currentScript: a real value only during classic script evaluation. */
function setCurrentScript(marker: boolean): void {
    const script = document.createElement('script')
    if (marker) script.setAttribute('data-redline-capture', '')
    Object.defineProperty(document, 'currentScript', { configurable: true, value: marker ? script : null })
}

beforeEach(() => {
    vi.resetModules()
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading')
})

afterEach(() => {
    console.error = originalError
    globalThis.fetch = originalFetch
    XMLHttpRequest.prototype.open = originalOpen
    XMLHttpRequest.prototype.send = originalSend
    delete (document as unknown as { currentScript?: unknown }).currentScript
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

describe('eager capture install from the script tag marker', () => {
    it('a tag carrying data-redline-capture installs capture before a load-time error is recorded', async () => {
        setCurrentScript(true)
        vi.spyOn(console, 'error').mockImplementation(() => {})
        await import('@/widget')

        console.error('early failure')
        window.dispatchEvent(new ErrorEvent('error', { message: 'uncaught early' }))

        const { buildConsoleSection } = await import('@/core/diagnostics')
        expect(buildConsoleSection().map((entry) => entry.message)).toEqual(['early failure', 'uncaught early'])
    })

    it('a tag without the marker never installs capture (dev ESM, deferred scripts)', async () => {
        setCurrentScript(false)
        await import('@/widget')

        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        console.error('uncaptured')

        const { buildConsoleSection } = await import('@/core/diagnostics')
        expect(buildConsoleSection()).toEqual([])
        expect(errorSpy).toHaveBeenCalledTimes(1)
    })
})
