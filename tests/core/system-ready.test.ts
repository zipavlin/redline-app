import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import type * as SystemModule from '@/core/system'

/** The widget installs the callback API before announcing it; reset module state per test. */
let system: typeof SystemModule
let warnSpy: MockInstance
let readyStateSpy: MockInstance | undefined

beforeEach(async () => {
    vi.resetModules()
    system = await import('@/core/system')
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
    readyStateSpy?.mockRestore()
    readyStateSpy = undefined
    warnSpy.mockRestore()
    delete (window as { Redline?: unknown }).Redline
})

function setReadyState(state: 'loading' | 'complete') {
    readyStateSpy = vi.spyOn(document, 'readyState', 'get').mockReturnValue(state)
}

type InstalledApi = { onSystemData?: (fn: (element: Element | null) => unknown) => void }

describe('announceReady', () => {
    it('fires at once with the API on detail when the document has loaded', () => {
        setReadyState('complete')
        system.installSystemCallbacks()

        let detail: InstalledApi | undefined
        const heard = vi.fn((event: Event) => {
            detail = (event as CustomEvent).detail
            detail.onSystemData!(() => ({ host: { page: 'checkout' } }))
        })
        window.addEventListener('redline-ready', heard, { once: true })

        system.announceReady()

        expect(heard).toHaveBeenCalledTimes(1)
        expect(detail).toBe(window.Redline)
        expect(typeof detail!.onSystemData).toBe('function')
        expect(system.collectSystemSections(null)).toEqual({ host: { page: 'checkout' } })
    })

    it('waits for DOMContentLoaded while the document is still loading', () => {
        setReadyState('loading')
        system.installSystemCallbacks()
        const heard = vi.fn()
        window.addEventListener('redline-ready', heard, { once: true })

        system.announceReady()
        expect(heard).not.toHaveBeenCalled()

        document.dispatchEvent(new Event('DOMContentLoaded'))
        expect(heard).toHaveBeenCalledTimes(1)

        document.dispatchEvent(new Event('DOMContentLoaded'))
        expect(heard).toHaveBeenCalledTimes(1)
    })

    it('announces once however many widget instances call it', () => {
        setReadyState('complete')
        system.installSystemCallbacks()
        const heard = vi.fn()
        window.addEventListener('redline-ready', heard)

        system.announceReady()
        system.announceReady()

        expect(heard).toHaveBeenCalledTimes(1)
        window.removeEventListener('redline-ready', heard)
    })

    it('a throwing listener is warned about and the API stays installed', () => {
        setReadyState('complete')
        system.installSystemCallbacks()
        const thrower = () => {
            throw new Error('host boom')
        }
        window.addEventListener('redline-ready', thrower)

        expect(() => system.announceReady()).not.toThrow()
        window.removeEventListener('redline-ready', thrower)

        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('redline-ready listener threw'))
        expect(typeof (window.Redline as { onSystemData: unknown }).onSystemData).toBe('function')
        system.registerSystemCallback(() => ({ after: { ok: true } }))
        expect(system.collectSystemSections(null)).toEqual({ after: { ok: true } })
    })
})
