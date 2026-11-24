import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

/** Section triggers come from the real accordion; nested rows from the mocked Collapsible. */
const TRIGGERS = '[data-slot="trigger"], .collapsible-trigger'

/**
 * Nuxt UI components are auto-imported, so name-based `global.stubs` cannot
 * intercept them; each one the component renders is module-mocked at its
 * package subpath. `Collapsible` and `Button` are mocked, so nested rows render
 * without interaction. Section items come from the real `UAccordion`, which
 * mounts a closed item's content only once it is opened — hence the clicks in
 * the tests.
 */
vi.mock('@nuxt/ui/components/Collapsible.vue', () => ({
    default: {
        name: 'UCollapsible',
        props: ['defaultOpen', 'open', 'disabled', 'unmountOnHide'],
        template: '<div class="collapsible"><div class="collapsible-trigger"><slot /></div><div class="collapsible-content"><slot name="content" /></div></div>',
    },
}))
vi.mock('@nuxt/ui/components/Button.vue', () => ({
    default: {
        name: 'UButton',
        props: ['label', 'color', 'variant', 'icon', 'size', 'trailingIcon'],
        emits: ['click'],
        template: '<button class="option" :data-variant="variant" :data-icon="trailingIcon">{{ label }}<slot /></button>',
    },
}))

import ReportDetailsSystem from '@/components/widget/report/ReportDetailsSystem.vue'
import type { SelectedReport } from '@/store/widget/selection'

function reportWith(system: unknown): { props: { report: SelectedReport } } {
    return { props: { report: { system } as unknown as SelectedReport } }
}

/** An object chain `depth` levels deep, named level_0 (outermost) → level_N, ending in 'leaf'. */
function deepObject(depth: number): Record<string, unknown> {
    let node: unknown = 'leaf'
    for (let i = depth - 1; i >= 0; i--) node = { [`level_${i}`]: node }
    return node as Record<string, unknown>
}

describe('ReportDetailsSystem', () => {
    it('renders the contract sections with their values', async () => {
        const wrapper = mount(ReportDetailsSystem, reportWith({
            browser: { name: 'Chrome', version: '141', viewport_width: 1920, viewport_height: 1080 },
            os: { name: 'Windows' },
        }))

        const triggers = wrapper.findAll(TRIGGERS).map(trigger => trigger.text())
        expect(triggers).toEqual(['browser', 'os'])
        await wrapper.findAll('[data-slot="trigger"]')[0].trigger('click')
        expect(wrapper.text()).toContain('Chrome')
        expect(wrapper.text()).toContain('141')
        expect(wrapper.text()).toContain('1920')
        expect(wrapper.text()).not.toContain('Windows')
        await wrapper.findAll('[data-slot="trigger"]')[1].trigger('click')
        expect(wrapper.text()).toContain('Windows')
    })

    it('orders browser, then os, then the remainder alphabetically', () => {
        const wrapper = mount(ReportDetailsSystem, reportWith({
            zeta: { z: 1 },
            browser: { name: 'Chrome' },
            alpha: { a: 1 },
            os: { name: 'Linux' },
        }))

        const triggers = wrapper.findAll(TRIGGERS).map(trigger => trigger.text())
        expect(triggers).toEqual(['browser', 'os', 'alpha', 'zeta'])
    })

    it('renders arrays as index-to-value rows', async () => {
        const wrapper = mount(ReportDetailsSystem, reportWith({
            host_tools: ['alpha', { name: 'beta' }],
        }))

        await wrapper.findAll('[data-slot="trigger"]')[0].trigger('click')
        const triggers = wrapper.findAll(TRIGGERS).map(trigger => trigger.text())
        expect(triggers).toEqual(['host tools', '1'])
        expect(wrapper.text()).toContain('alpha')
        expect(wrapper.text()).toContain('name')
        expect(wrapper.text()).toContain('beta')
    })

    it('renders sections nested deeper than depth 5 as a stringified remainder', async () => {
        const wrapper = mount(ReportDetailsSystem, reportWith({
            unknown_section: deepObject(8),
        }))

        await wrapper.findAll('[data-slot="trigger"]')[0].trigger('click')
        const triggers = wrapper.findAll(TRIGGERS).map(trigger => trigger.text())
        // system 0 → section 1 → level_0..level_3 objects at depth 2..5; level_4 onward is one text row.
        // Display labels: nameToTitle() humanises the keys, so no underscores reach the trigger text.
        expect(triggers).toEqual(['unknown section', 'level 0', 'level 1', 'level 2', 'level 3'])
        expect(wrapper.text()).toContain('"level_7":"leaf"')
    })

    it.each([
        ['a report without the system key (a list row)', reportWith(undefined)],
        ['a null system', reportWith(null)],
        ['an empty system', reportWith({})],
    ])('shows - for %s, without crashing', (_name, props) => {
        const wrapper = mount(ReportDetailsSystem, props)

        expect(wrapper.text()).toContain('-')
        expect(wrapper.findAll(TRIGGERS)).toHaveLength(0)
    })

    it('renders hostile inherited names as plain rows, merging nothing', async () => {
        const wrapper = mount(ReportDetailsSystem, reportWith({
            alpha: {
                toString: 'first',
                constructor: { b: 2 },
                hasOwnProperty: 'third',
            },
        }))

        await wrapper.findAll('[data-slot="trigger"]')[0].trigger('click')
        expect(wrapper.text()).toContain('toString')
        expect(wrapper.text()).toContain('first')
        expect(wrapper.text()).toContain('constructor')
        expect(wrapper.text()).toContain('hasOwnProperty')
        // The render tree holds only own enumerable keys; no inherited surface leaks in.
        const triggers = wrapper.findAll(TRIGGERS).map(trigger => trigger.text())
        expect(triggers).toEqual(['alpha', 'constructor'])
    })

    it('contains no v-html or innerHTML in any component file that renders system', () => {
        const dir = resolve('src/components/widget/report')
        const seen = new Set<string>()
        const pending = [resolve(dir, 'ReportDetailsSystem.vue')]
        while (pending.length > 0) {
            const file = pending.pop() as string
            if (seen.has(file)) continue
            seen.add(file)
            const source = readFileSync(file, 'utf8')
            expect(source, file).not.toMatch(/v-html|innerHTML/)
            // unplugin-vue-components auto-imports sibling components straight
            // from template tags, so the walk follows those edges alongside
            // explicit relative/'@/' import lines.
            const specs = [...source.matchAll(/from '([^']+)'/g)].map(match => match[1])
            for (const tag of source.matchAll(/<([A-Z][A-Za-z0-9]+)/g)) {
                if (existsSync(resolve(dir, `${tag[1]}.vue`))) specs.push(`./${tag[1]}.vue`)
            }
            for (const spec of specs) {
                const imported = spec.startsWith('@/')
                    ? resolve('src', spec.slice(2))
                    : resolve(dirname(file), spec)
                if (imported.endsWith('.vue') && existsSync(imported)) pending.push(imported)
            }
        }
    })
})
