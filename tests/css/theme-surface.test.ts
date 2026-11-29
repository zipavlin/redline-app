import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Nuxt UI sets the `--ui-text` token but never `color`, so the widget surface used to inherit
 * the host page's text colour across the shadow boundary. happy-dom resolves no `--ui-*`
 * custom property, so the stylesheet source is the only honest signal.
 */
describe('base stylesheet surface colour', () => {
    const baseCss = readFileSync(resolve(process.cwd(), 'css/_base.css'), 'utf8')

    it('binds both the widget surface and the dashboard body to the theme text token', () => {
        expect(baseCss).toMatch(/\[data-redline-root\][^{]*\bbody\b[^{]*\{[^}]*color:\s*var\(--ui-text\)/)
    })
})
