import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import type * as SystemModule from '@/core/system'

/** The registry is module state, so each test imports a fresh '@/core/system'. */
let system: typeof SystemModule
let warnSpy: MockInstance

beforeEach(async () => {
    vi.resetModules()
    system = await import('@/core/system')
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
    warnSpy.mockRestore()
    delete (window as { Redline?: unknown }).Redline
})

describe('collectSystemSections', () => {
    it('passes the selected element to every callback', () => {
        const seen: unknown[] = []
        system.registerSystemCallback((element) => {
            seen.push(element)
            return {}
        })

        const target = document.createElement('div')
        system.collectSystemSections(target)

        expect(seen).toEqual([target])
    })
})

describe('collectSystemSections rejection rules', () => {
    it('a callback that throws is warned about and later callbacks still run', () => {
        system.registerSystemCallback(() => {
            throw new Error('boom')
        })
        system.registerSystemCallback(() => ({ after: { ok: true } }))

        expect(system.collectSystemSections(null)).toEqual({ after: { ok: true } })
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[redline] system callback threw'))
    })

    it('a throwing getter keeps none of that callback\'s sections and later callbacks still run', () => {
        system.registerSystemCallback(() => ({ first: { a: 1 }, get evil() { throw new Error('getter boom') } }))
        system.registerSystemCallback(() => ({ after: { ok: true } }))

        expect(system.collectSystemSections(null)).toEqual({ after: { ok: true } })
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[redline] system callback threw'))
    })

    it('a callback returning a cyclic object is contained and later callbacks still run', () => {
        const cycle: Record<string, unknown> = {}
        cycle.self = cycle
        system.registerSystemCallback(() => ({ cyclic: cycle }))
        system.registerSystemCallback(() => ({ after: { ok: true } }))

        expect(system.collectSystemSections(null)).toEqual({ after: { ok: true } })
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[redline] system callback threw'))
    })

    it('a callback throwing an unprintable value warns with a fallback message and later callbacks still run', () => {
        const hostile = { [Symbol.toPrimitive]: () => { throw new Error('nope') } }
        class HostileMessage extends Error {
            override get message(): string { throw new Error('no message for you') }
        }
        system.registerSystemCallback(() => {
            throw hostile
        })
        system.registerSystemCallback(() => {
            throw new HostileMessage('real message')
        })
        system.registerSystemCallback(() => ({ after: { ok: true } }))

        expect(system.collectSystemSections(null)).toEqual({ after: { ok: true } })
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('unprintable error'))
        expect(warnSpy).toHaveBeenCalledTimes(2)
    })

    it('a callback returning a non-object is ignored with a warning', () => {
        system.registerSystemCallback(() => null)
        system.registerSystemCallback(() => 5)
        system.registerSystemCallback(() => 'text')
        system.registerSystemCallback(() => ['array'])
        system.registerSystemCallback(() => ({ kept: { ok: 1 } }))

        expect(system.collectSystemSections(null)).toEqual({ kept: { ok: 1 } })
        expect(warnSpy).toHaveBeenCalledTimes(4)
    })

    it('sections named browser or os are dropped as widget-owned; siblings are kept', () => {
        system.registerSystemCallback(() => ({
            browser: { name: 'Forged' },
            os: { name: 'ForgedOS' },
            page: { route: '/x' },
        }))

        expect(system.collectSystemSections(null)).toEqual({ page: { route: '/x' } })
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('"browser"'))
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('"os"'))
    })

    it('sections named console or network are dropped as widget-owned; siblings are kept', () => {
        system.registerSystemCallback(() => ({
            console: [{ message: 'forged' }],
            network: [{ forged: true }],
            page: { route: '/x' },
        }))

        expect(system.collectSystemSections(null)).toEqual({ page: { route: '/x' } })
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('dropped section "console"'))
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('dropped section "network"'))
    })

    it('a section name failing the pattern or one of the reserved names is dropped', () => {
        system.registerSystemCallback(() => ({
            BadKey: 1,
            'has-dash': 2,
            '3rd': 3,
            constructor: 4,
            prototype: 5,
            valid: 6,
        }))

        expect(system.collectSystemSections(null)).toEqual({ valid: 6 })
    })

    it('an own __proto__ key is dropped at the section level', () => {
        const forged = JSON.parse('{"__proto__": {"evil": 1}, "valid": 7}') as Record<string, unknown>
        system.registerSystemCallback(() => forged)
        const collected = system.collectSystemSections(null)

        expect(collected).toEqual({ valid: 7 })
        // Assignment of "__proto__" on a plain object sets its prototype, so
        // toEqual (own props only) cannot catch a pollution - the prototype can.
        expect(Object.getPrototypeOf(collected)).toBe(Object.prototype)
    })

    it('reserved and invalid keys are dropped inside arrays too', () => {
        system.registerSystemCallback(() => ({
            items: [{ 'bad-key': 1, constructor: 2, ok: 3 }],
        }))

        expect(system.collectSystemSections(null)).toEqual({ items: [{ ok: 3 }] })
    })

    it('a reserved key nested in an object is dropped', () => {
        const forged = JSON.parse('{"__proto__": {"evil": 1}}') as Record<string, unknown>
        system.registerSystemCallback(() => ({ nested: { ...forged, valid: 8 } }))
        const result = system.collectSystemSections(null) as { nested: Record<string, unknown> }

        expect(result).toEqual({ nested: { valid: 8 } })
        expect(Object.getPrototypeOf(result.nested)).toBe(Object.prototype)
    })

    it('the last writer wins the whole section and the displacement is warned once', () => {
        system.registerSystemCallback(() => ({ theme: { color: 'red', size: 'big' } }))
        system.registerSystemCallback(() => ({ theme: { color: 'blue' } }))

        expect(system.collectSystemSections(null)).toEqual({ theme: { color: 'blue' } })
        const replacements = warnSpy.mock.calls.filter(([message]) => String(message).includes('replaced'))
        expect(replacements).toHaveLength(1)
    })

    it('every warning is prefixed [redline]', () => {
        system.registerSystemCallback(() => null)
        system.registerSystemCallback(() => ({ BadKey: 1 }))
        system.collectSystemSections(null)

        for (const [message] of warnSpy.mock.calls) expect(String(message)).toMatch(/^\[redline\]/)
    })
})

describe('collectSystemSections JSON-hostile values', () => {
    it('drops a bigint from an object section, keeps its siblings and stringifies', () => {
        system.registerSystemCallback(() => ({ metrics: { big: 10n, ok: 'x' } }))
        const collected = system.collectSystemSections(null)

        expect(collected).toEqual({ metrics: { ok: 'x' } })
        expect(JSON.stringify(collected)).toBe('{"metrics":{"ok":"x"}}')
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('"metrics.big"'))
    })

    it('serialises an array entry that held a bigint as null rather than throwing', () => {
        system.registerSystemCallback(() => ({ items: [1n, 'x'] }))
        const collected = system.collectSystemSections(null)

        expect(JSON.stringify(collected)).toBe('{"items":[null,"x"]}')
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('"items[0]"'))
    })

    it('an own toJSON member fails the name pattern and the payload stringifies', () => {
        system.registerSystemCallback(() => ({ payload: { toJSON() { throw new Error('nope') }, ok: 1 } }))
        const collected = system.collectSystemSections(null) as { payload: Record<string, unknown> }

        // The copy rebuilds from own entries; `toJSON` cannot survive as a callable.
        expect(collected.payload).toEqual({ ok: 1 })
        expect(JSON.stringify(collected)).toBe('{"payload":{"ok":1}}')
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('dropped key "toJSON" in "payload"'))
    })
})
