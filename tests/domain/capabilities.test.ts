import { describe, expect, it } from 'vitest'
import { ROLES } from '@/domain/role'
import { ROLE_CAPABILITIES, allows, capabilitiesFor } from '@/domain/capabilities'

describe('role capabilities', () => {
    /**
     * The exact row each role holds - mirrors the backend abilities map. The guest
     * is an authenticated account with the least rights: no status, member,
     * priority or due-date control, comments and mentions only on its own work.
     */
    it('pins every role row', () => {
        expect(ROLE_CAPABILITIES).toEqual({
            guest:     { view: 'own',  create: true, update: 'none', delete: 'own', comment: 'own', mention: false },
            reporter:  { view: 'any',  create: true, update: 'own',  delete: 'own', comment: 'any', mention: true },
            developer: { view: 'any',  create: true, update: 'any',  delete: 'own', comment: 'any', mention: true },
            admin:     { view: 'any',  create: true, update: 'any',  delete: 'any', comment: 'any', mention: true },
        })
    })

    it('keeps four roles', () => {
        expect(Object.keys(ROLE_CAPABILITIES)).toEqual([...ROLES])
    })

    it('denies a guest every update and mention', () => {
        expect(ROLE_CAPABILITIES.guest.update).toBe('none')
        expect(ROLE_CAPABILITIES.guest.mention).toBe(false)
    })

    it('gives signed-out visitors nothing', () => {
        for (const role of [null, undefined, 'unknown']) {
            expect(capabilitiesFor(role)).toEqual({
                view: 'none', create: false, update: 'none', delete: 'none', comment: 'none', mention: false,
            })
        }
    })
})

describe('allows', () => {
    it('any always permits, own permits only own work, none never permits', () => {
        expect(allows('any', false)).toBe(true)
        expect(allows('own', true)).toBe(true)
        expect(allows('own', false)).toBe(false)
        expect(allows('none', true)).toBe(false)
        expect(allows('none', false)).toBe(false)
    })
})
