import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick, reactive } from 'vue'
import { mount, type VueWrapper } from '@vue/test-utils'
import PinOverlay from '@/components/widget/pin/PinOverlay.vue'

let wrapper: VueWrapper | undefined

function mountOverlay() {
    const store = reactive({ highlightCapture: false, highlightIntent: false })
    wrapper = mount(PinOverlay, { attachTo: document.body, global: { provide: { store } } })
    return { store, overlay: () => wrapper!.find('[data-component="pin-overlay"]') }
}

afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
    vi.restoreAllMocks()
})

describe('PinOverlay highlight capture pointer events', () => {
    it('stops intercepting the page while highlight capture is armed, and restores after', async () => {
        const { store, overlay } = mountOverlay()

        expect(overlay().classes()).toContain('pointer-events-auto')
        expect(overlay().classes()).not.toContain('pointer-events-none')

        store.highlightCapture = true
        await nextTick()
        expect(overlay().classes()).toContain('pointer-events-none')
        expect(overlay().classes()).not.toContain('pointer-events-auto')

        store.highlightCapture = false
        await nextTick()
        expect(overlay().classes()).toContain('pointer-events-auto')
    })

    it('also passes pointer events while the highlight intent is armed', async () => {
        const { store, overlay } = mountOverlay()

        store.highlightIntent = true
        await nextTick()
        expect(overlay().classes()).toContain('pointer-events-none')

        store.highlightIntent = false
        await nextTick()
        expect(overlay().classes()).toContain('pointer-events-auto')
    })

    it('lets a page mouseup reach a document listener while armed', async () => {
        const { store, overlay } = mountOverlay()
        store.highlightCapture = true
        await nextTick()
        const onMouseUp = vi.fn()
        document.addEventListener('mouseup', onMouseUp)

        overlay().element.dispatchEvent(new MouseEvent('mouseup', { button: 0, bubbles: true }))

        expect(onMouseUp).toHaveBeenCalledTimes(1)
        document.removeEventListener('mouseup', onMouseUp)
    })
})
