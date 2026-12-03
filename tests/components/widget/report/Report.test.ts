import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mount, type VueWrapper } from '@vue/test-utils'

const { toastAdd, mockStore, storeRef } = vi.hoisted(() => {
    const report = {
        id: 'r1',
        status: 'progress',
        priority: 'normal',
        body: '<p>hi</p>',
        created_at: '2026-01-01T00:00:00Z',
        author: { id: 'a1', name: 'Amy Author', email: 'amy@example.com' },
        members: [] as { id: string; name: string; initials: string }[],
    }
    const store = {
        auth: {
            user: { id: 'dev1', name: 'Dev D', email: 'dev@example.com', role: 'developer', isDeveloper: true, isAdmin: false },
            callback: null,
            authView: 'login',
        },
        report: { active: report, list: [report], activeEl: null },
        closeReport: vi.fn(),
        archiveReport: vi.fn(),
        changeStatus: vi.fn(),
        focusReport: vi.fn(),
        sortReports: vi.fn(),
        feature: vi.fn(() => false),
    }
    return { toastAdd: vi.fn(), mockStore: store, storeRef: { current: null as unknown } }
})

vi.mock('@nuxt/ui/composables/useToast', () => ({ useToast: () => ({ add: toastAdd }) }))
vi.mock('@nuxt/ui/runtime/composables/useToast', () => ({ useToast: () => ({ add: toastAdd }) }))
vi.mock('@nuxt/ui/composables/defineShortcuts', () => ({ defineShortcuts: vi.fn() }))
vi.mock('@/composables/useStore', async () => {
    const { reactive } = await import('vue')
    storeRef.current = reactive(mockStore)
    return { useStore: () => storeRef.current }
})
// The real pin-anchor builds a virtual element + matchMedia; the panel only needs
// a side to hand to the (stubbed) popover.
vi.mock('@/composables/usePinAnchor', () => ({
    usePinAnchor: () => ({ reference: { ref: null }, side: 'left' }),
}))
vi.mock('@/resources/report/mutations', () => ({
    useReportPriorityMutation: () => ({ mutateAsync: vi.fn(), isPending: { value: false } }),
    useUpdateReportBodyMutation: () => ({ mutateAsync: vi.fn(), isPending: { value: false } }),
    useReportDueMutation: () => ({ mutateAsync: vi.fn(), isPending: { value: false } }),
}))
vi.mock('@/resources/report/mentions', () => ({ useMentionMemberSync: () => ({ sync: vi.fn() }) }))

/** Auto-imported Nuxt UI components cannot be name-stubbed, so each is module-mocked at its subpath. */
vi.mock('@nuxt/ui/components/Popover.vue', () => ({
    default: {
        name: 'UPopoverStub',
        props: ['open', 'dismissible', 'reference', 'content', 'ui'],
        emits: ['update:open'],
        template: '<div class="popover-stub" :data-dismissible="String(dismissible)"><slot name="content" /></div>',
    },
}))
vi.mock('@nuxt/ui/components/Tooltip.vue', () => ({
    default: { name: 'UTooltipStub', props: ['text', 'arrow'], template: '<span class="u-tooltip-stub"><slot /></span>' },
}))
vi.mock('@nuxt/ui/components/Button.vue', () => ({
    default: {
        name: 'UButtonStub',
        props: ['icon', 'label', 'size', 'variant', 'color', 'square', 'loading', 'ariaLabel', 'ui'],
        emits: ['click'],
        template: '<button class="u-button-stub" @click="$emit(\'click\', $event)"><slot />{{ label }}</button>',
    },
}))
vi.mock('@nuxt/ui/components/User.vue', () => ({
    default: {
        name: 'UUserStub',
        props: ['name', 'description', 'size', 'avatar'],
        template: '<div class="u-user-stub">{{ name }}<slot name="description" /></div>',
    },
}))
vi.mock('@nuxt/ui/components/Chip.vue', () => ({
    default: { name: 'UChipStub', props: ['show', 'color', 'inset', 'size'], template: '<span class="u-chip-stub"><slot /></span>' },
}))
vi.mock('@nuxt/ui/components/Modal.vue', () => ({
    default: {
        name: 'UModalStub',
        props: ['open', 'title', 'description', 'ui'],
        emits: ['update:open'],
        template: `<div v-if="open" class="u-modal-stub">
            <p class="u-modal-title">{{ title }}</p>
            <p class="u-modal-description">{{ description }}</p>
            <slot name="footer" />
        </div>`,
    },
}))
vi.mock('@nuxt/ui/components/Progress.vue', () => ({
    default: { name: 'UProgressStub', props: ['color', 'size', 'modelValue'], template: '<div class="u-progress-stub" />' },
}))

/** Explicitly imported child components - replace with minimal recording stubs. */
vi.mock('@/components/shared/ui/StatusChanger.vue', () => ({
    default: {
        name: 'StatusChangerStub',
        props: ['status', 'role', 'loading', 'open', 'authorized'],
        emits: ['change', 'update:open'],
        template: '<div class="status-changer-stub" :data-open="String(open)" :data-authorized="String(authorized)" />',
    },
}))
vi.mock('@/components/shared/report/PriorityBadge.vue', () => ({
    default: {
        name: 'PriorityBadgeStub',
        props: ['priority', 'editable', 'loading', 'open'],
        emits: ['change', 'update:open'],
        template: '<div class="priority-badge-stub" :data-editable="String(editable)" />',
    },
}))
vi.mock('@/components/shared/ui/Prose.vue', () => ({
    default: { name: 'ProseStub', props: ['html'], template: '<div class="prose-stub" v-html="html" />' },
}))
vi.mock('@/components/shared/ui/InlineEditor.vue', () => ({
    default: { name: 'InlineEditorStub', props: ['initial', 'loading'], emits: ['save', 'cancel'], template: '<div class="inline-editor-stub" />' },
}))
vi.mock('@/components/shared/ui/PopoverAsModal.vue', () => ({
    default: {
        name: 'PopoverAsModalStub',
        props: ['scrollable'],
        template: `<div class="popover-as-modal-stub">
            <slot name="header" />
            <slot name="header-actions" />
            <slot name="divider" />
            <slot name="body" />
            <slot name="footer-actions" />
            <slot name="footer" />
            <slot name="details" />
        </div>`,
    },
}))
vi.mock('@/components/shared/ui/PopoverMenu.vue', () => ({
    default: {
        name: 'PopoverMenuStub',
        props: ['placement', 'tooltip', 'trigger', 'items'],
        emits: ['update:open'],
        template: '<div class="popover-menu-stub" />',
    },
}))
vi.mock('@/components/shared/report/MemberPopover.vue', () => ({
    default: {
        name: 'MemberPopoverStub',
        props: ['reportId', 'members', 'canEdit', 'authorId'],
        emits: ['update:open'],
        template: '<div class="member-popover-stub" :data-author-id="authorId" />',
    },
}))
vi.mock('@/components/shared/report/DuePopover.vue', () => ({
    default: {
        name: 'DuePopoverStub',
        props: ['reportId', 'dueAt', 'status', 'canEdit', 'placement', 'size'],
        emits: ['update:open', 'update:dueAt'],
        template: '<div class="due-popover-stub" :data-can-edit="String(canEdit)" />',
    },
}))
vi.mock('@/components/widget/report/ReportDetailsSystem.vue', () => ({ default: { name: 'ReportDetailsSystemStub', template: '<div />' } }))
vi.mock('@/components/widget/report/ReportDetailsScreenshot.vue', () => ({ default: { name: 'ReportDetailsScreenshotStub', template: '<div />' } }))
vi.mock('@/components/widget/report/ReportDetailsVideo.vue', () => ({ default: { name: 'ReportDetailsVideoStub', template: '<div />' } }))
vi.mock('@/components/widget/report/ReportDetailsPagination.vue', () => ({ default: { name: 'ReportDetailsPaginationStub', props: ['report'], emits: ['navigate'], template: '<div />' } }))
vi.mock('@/components/widget/report/ReportDetailsComments.vue', () => ({ default: { name: 'ReportDetailsCommentsStub', props: ['report'], template: '<div />' } }))

import Report from '@/components/widget/report/Report.vue'

let wrapper: VueWrapper | undefined

beforeEach(() => {
    toastAdd.mockClear()
    mockStore.archiveReport.mockReset()
})

afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
    delete (mockStore.report.active as Record<string, unknown>).element
    delete (mockStore.report.active as Record<string, unknown>).deleted_at
    mockStore.report.active.body = '<p>hi</p>'
    ;(storeRef.current as { report: { active: unknown } }).report.active = mockStore.report.list[0]
    document.body.innerHTML = ''
    document.head.querySelectorAll('style[data-redline-highlight]').forEach(node => node.remove())
    vi.unstubAllGlobals()
})

function mountPanel(): VueWrapper {
    return mount(Report, {
        global: { provide: { redline: { api: {}, config: {} } } },
    })
}

function panelDismissible(w: VueWrapper): string | undefined {
    return w.find('[data-component="report"]').attributes('data-dismissible')
}

function borderButton(w: VueWrapper) {
    return w.findAllComponents({ name: 'UButtonStub' })
        .find(button => button.props('ariaLabel') === 'Element border')!
}

function quoteElement(text = 'alpha price beta price'): HTMLElement {
    const host = document.createElement('div')
    host.innerHTML = `<p id="quote">${text}</p>`
    document.body.appendChild(host)
    const paragraph = host.querySelector('p') as HTMLElement
    Object.defineProperty(paragraph, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({ left: 0, top: 100, width: 1000, height: 100, right: 1000, bottom: 200, x: 0, y: 100, toJSON() {} }),
    })
    return paragraph
}

function stubHighlightApi() {
    const registry = { set: vi.fn(), delete: vi.fn() }
    class StubHighlight {
        ranges: Range[]
        constructor(...ranges: Range[]) { this.ranges = ranges }
    }
    vi.stubGlobal('CSS', { highlights: registry })
    vi.stubGlobal('Highlight', StubHighlight)
    return registry
}

function setActiveHighlightReport(element: Element, body: string) {
    Object.assign(mockStore.report.active as Record<string, unknown>, { element, body })
}

function switchActiveReport(report: unknown) {
    ;(storeRef.current as { report: { active: unknown } }).report.active = report
}

describe('widget Report panel', () => {
    it('passes the report status/role to the status changer', () => {
        wrapper = mountPanel()

        const status = wrapper.findComponent({ name: 'StatusChangerStub' })
        expect(status.exists()).toBe(true)
        expect(status.props('status')).toBe('progress')
        expect(status.props('role')).toBe('developer')
    })

    it('passes the report author id to the members control', () => {
        wrapper = mountPanel()

        expect(wrapper.findComponent({ name: 'MemberPopoverStub' }).props('authorId')).toBe('a1')
    })

    it('passes the active report id, status and editable gate to the due control', () => {
        wrapper = mountPanel()

        const due = wrapper.findComponent({ name: 'DuePopoverStub' })
        expect(due.exists()).toBe(true)
        expect(due.props('reportId')).toBe('r1')
        expect(due.props('status')).toBe('progress')
        expect(due.props('canEdit')).toBe(true)
    })

    it('passes canEdit=false to the due control for a non-author non-developer', () => {
        const original = mockStore.auth.user
        mockStore.auth.user = { id: 'u2', name: 'Ursula', email: 'ursula@example.com', role: 'user', isDeveloper: false, isAdmin: false }
        try {
            wrapper = mountPanel()

            expect(wrapper.findComponent({ name: 'DuePopoverStub' }).props('canEdit')).toBe(false)
        } finally {
            mockStore.auth.user = original
        }
    })

    it('offers Archive in the options menu and confirms it as an archive', async () => {
        const original = mockStore.auth.user
        mockStore.auth.user = { id: 'a1', name: 'Amy Author', email: 'amy@example.com', role: 'developer', isDeveloper: true, isAdmin: false }
        try {
            wrapper = mountPanel()

            const items = wrapper.findComponent({ name: 'PopoverMenuStub' }).props('items') as { label: string; onClick: () => void }[]
            expect(items.map(item => item.label)).toContain('Archive')
            expect(items.map(item => item.label)).not.toContain('Delete')

            items.find(item => item.label === 'Archive')!.onClick()
            await nextTick()

            const modal = wrapper.find('.u-modal-stub')
            expect(modal.text()).toContain('Archive report')
            expect(modal.text()).toContain('You can restore it from the dashboard.')
        } finally {
            mockStore.auth.user = original
        }
    })

    it('archives the report from the confirm modal and toasts the archive', async () => {
        const original = mockStore.auth.user
        mockStore.auth.user = { id: 'a1', name: 'Amy Author', email: 'amy@example.com', role: 'developer', isDeveloper: true, isAdmin: false }
        mockStore.archiveReport.mockResolvedValue(true)
        try {
            wrapper = mountPanel()

            const items = wrapper.findComponent({ name: 'PopoverMenuStub' }).props('items') as { label: string; onClick: () => void }[]
            items.find(item => item.label === 'Archive')!.onClick()
            await nextTick()

            const archiveButton = wrapper.findAll('.u-modal-stub .u-button-stub')
                .find(button => button.text() === 'Archive')!
            await archiveButton.trigger('click')
            await nextTick()

            expect(mockStore.archiveReport).toHaveBeenCalledWith('r1')
            expect(toastAdd).toHaveBeenCalledWith({ title: 'Report archived', color: 'success' })
        } finally {
            mockStore.auth.user = original
        }
    })

    it('renders an archived report read-only: no options menu and no write controls', () => {
        const original = mockStore.auth.user
        mockStore.auth.user = { id: 'a1', name: 'Amy Author', email: 'amy@example.com', role: 'developer', isDeveloper: true, isAdmin: false }
        Object.assign(mockStore.report.active as Record<string, unknown>, { deleted_at: '2026-02-01T00:00:00Z' })
        try {
            wrapper = mountPanel()

            expect(wrapper.findComponent({ name: 'PopoverMenuStub' }).exists()).toBe(false)
            expect(wrapper.findComponent({ name: 'StatusChangerStub' }).attributes('data-authorized')).toBe('false')
            expect(wrapper.findComponent({ name: 'PriorityBadgeStub' }).attributes('data-editable')).toBe('false')
            expect(wrapper.findComponent({ name: 'DuePopoverStub' }).props('canEdit')).toBe(false)
            expect(wrapper.findComponent({ name: 'MemberPopoverStub' }).props('canEdit')).toBe(false)
        } finally {
            mockStore.auth.user = original
        }
    })

    it('toggles the element border box on and off', async () => {        Object.assign(mockStore.report.active as Record<string, unknown>, { element: quoteElement() })
        wrapper = mountPanel()

        await borderButton(wrapper).trigger('click')
        expect(wrapper.find('.outline-2').exists()).toBe(true)

        await borderButton(wrapper).trigger('click')
        expect(wrapper.find('.outline-2').exists()).toBe(false)
    })
})

/**
 * Regression guard: the status popover opens INSIDE the report panel popover.
 * Reka's outside-pointerdown cannot see the nested layer across the widget's
 * shadow DOM, so the panel must become non-dismissible while the status dropdown
 * is open, or the option click never commits. happy-dom cannot reproduce the
 * shadow layer detection, so the fix is pinned by asserting the dismissible wiring.
 */
describe('widget Report status popover dismissal wiring', () => {
    it('locks panel dismissal while the status popover is open, then unlocks it', async () => {
        wrapper = mountPanel()

        expect(panelDismissible(wrapper)).toBe('true')

        const status = wrapper.findComponent({ name: 'StatusChangerStub' })
        status.vm.$emit('update:open', true)
        await nextTick()
        expect(panelDismissible(wrapper)).toBe('false')

        status.vm.$emit('update:open', false)
        await nextTick()
        expect(panelDismissible(wrapper)).toBe('true')
    })
})

describe('widget Report due popover dismissal wiring', () => {
    it('locks panel dismissal while the due popover is open, then unlocks it', async () => {
        wrapper = mountPanel()

        expect(panelDismissible(wrapper)).toBe('true')

        const due = wrapper.findComponent({ name: 'DuePopoverStub' })
        due.vm.$emit('update:open', true)
        await nextTick()
        expect(panelDismissible(wrapper)).toBe('false')

        due.vm.$emit('update:open', false)
        await nextTick()
        expect(panelDismissible(wrapper)).toBe('true')
    })
})

describe('widget Report highlight replay', () => {
    const bodyWithNodes = [
        '<blockquote data-redline-highlight="price" data-occurrence="1">price</blockquote>',
        '<blockquote data-redline-highlight="alpha" data-occurrence="0">alpha</blockquote>',
    ].join('')

    it('hover paints the exact occurrence of that body node', async () => {
        const quote = quoteElement()
        setActiveHighlightReport(quote, bodyWithNodes)
        const registry = stubHighlightApi()
        wrapper = mountPanel()

        const block = wrapper.find('.prose-stub blockquote')
        expect(block.exists()).toBe(true)
        await block.trigger('mouseover')

        expect(registry.set).toHaveBeenCalledWith('redline-replay-hover', expect.anything())
        const registered = registry.set.mock.calls.at(-1)![1] as { ranges: Range[] }
        const range = registered.ranges[0]
        expect(range.toString()).toBe('price')
        const prefix = document.createRange()
        prefix.selectNodeContents(quote)
        prefix.setEnd(range.startContainer, range.startOffset)
        expect(prefix.toString()).toBe('alpha price beta ')

        await block.trigger('mouseout')
        expect(registry.delete).toHaveBeenCalledWith('redline-replay-hover')
    })

    it('paints every node on toggle and clears on toggle-off without touching the DOM', async () => {
        const quote = quoteElement()
        setActiveHighlightReport(quote, bodyWithNodes)
        const registry = stubHighlightApi()
        wrapper = mountPanel()
        const before = quote.innerHTML

        await borderButton(wrapper).trigger('click')
        expect(registry.set).toHaveBeenCalledWith('redline-replay-all', expect.anything())
        const registered = registry.set.mock.calls.at(-1)![1] as { ranges: Range[] }
        expect(registered.ranges.map(range => range.toString())).toEqual(['price', 'alpha'])
        expect(wrapper.find('.outline-2').exists()).toBe(true)
        expect(quote.innerHTML).toBe(before)

        await borderButton(wrapper).trigger('click')
        expect(registry.delete).toHaveBeenCalledWith('redline-replay-all')
        expect(wrapper.find('.outline-2').exists()).toBe(false)
        expect(quote.innerHTML).toBe(before)
    })

    it('clears the paints on report switch', async () => {
        const quote = quoteElement()
        setActiveHighlightReport(quote, bodyWithNodes)
        const registry = stubHighlightApi()
        wrapper = mountPanel()
        await borderButton(wrapper).trigger('click')
        await wrapper.find('.prose-stub blockquote').trigger('mouseover')

        switchActiveReport({ ...mockStore.report.active, id: 'r2' })
        await nextTick()
        expect(registry.delete).toHaveBeenCalledWith('redline-replay-all')
        expect(registry.delete).toHaveBeenCalledWith('redline-replay-hover')
        expect(wrapper.find('.outline-2').exists()).toBe(false)
    })

    it('clears the paints on unmount', async () => {
        const quote = quoteElement()
        setActiveHighlightReport(quote, bodyWithNodes)
        const registry = stubHighlightApi()
        const w = mountPanel()
        await borderButton(w).trigger('click')
        await w.find('.prose-stub blockquote').trigger('mouseover')
        registry.delete.mockClear()

        w.unmount()
        await nextTick()

        expect(registry.delete).toHaveBeenCalledWith('redline-replay-all')
        expect(registry.delete).toHaveBeenCalledWith('redline-replay-hover')
    })

    it('leaves reports without highlight nodes unchanged', async () => {
        const quote = quoteElement()
        setActiveHighlightReport(quote, '<p>hi</p>')
        const registry = stubHighlightApi()
        wrapper = mountPanel()
        const before = quote.innerHTML

        await borderButton(wrapper).trigger('click')

        expect(registry.set).not.toHaveBeenCalled()
        expect(wrapper.find('.outline-2').exists()).toBe(true)
        expect(quote.innerHTML).toBe(before)
    })
})