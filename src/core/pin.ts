/** Pin coordinate resolution - the DOM-reading orchestrator over the pure math in domain/pin.ts. */
import { resolveSelector } from '@/core/selector'
import { pinToElementPixels, pinToPagePixels, type PinCoordinates } from '@/domain/pin'

export interface Pin {
    x: number
    y: number
    prefer_selector?: boolean
    scroll_x?: number
    scroll_y?: number
}

/** Absolute page pixels for a report's pin; selector-relative when `prefer_selector` is set. */
export function getPinCoordinates(report: { pin: Pin | null; element?: string | Element | null }): PinCoordinates | null {
    const pin = report.pin
    if (!pin) return null

    if (pin.prefer_selector && typeof report.element === 'string' && report.element) {
        const el = resolveSelector(report.element)
        if (el) {
            return pinToElementPixels(pin, el.getBoundingClientRect(), window.scrollX, window.scrollY)
        }
    }

    return pinToPagePixels(pin, document.documentElement.scrollWidth, document.documentElement.scrollHeight)
}
