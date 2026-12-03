import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'

const { toastAdd, confirmSpy, archiveSpy, restoreSpy, mockStore, storeRef, reportRef } = vi.hoisted(() => {
    const report = {
        id: 'r1',
        status: 'progress',
        priority: 'normal',
        due_at: null,
        deleted_at: null as string | null,
        body: '<p>hi</p>',
        created_at: '2026-01-01T00:00:00Z',
        url: 'https://example.dev/a',
        author: { id: 'a1', name: 'Amy Author', email: 'amy@example.com' },
        members: [],
        pin: null,
        element: null,
    }
    const store = {
        auth: {
            user: { id: 'a1', name: 'Amy Author', email: 'amy@example.com', role: 'developer', isDeveloper: true, isAdmin: false },
        },
        report: { active: report },
        getUrlWithQuery: (url: string) => url,
    }
    return {
        toastAdd: vi.fn(),
        confirmSpy: vi.fn().mockResolvedValue(true),
        archiveSpy: vi.fn(),
        restoreSpy: vi.fn(),
        mockStore: store,
        storeRef: { current: null as unknown },
        reportRef: report,
    }
})

vi.mock('@/composables/useStore', async () => {
    const { reactive } = await import('vue')
    storeRef.current = reactive(mockStore)
    return { useStore: () => storeRef.current }
})

vi.mock('@/composables/useConfirm', () => ({ useConfirm: () => ({ confirm: confirmSpy }) }))

vi.mock('@nuxt/ui/composables/useToast', () => ({ useToast: () => ({ add: toastAdd }) }))
vi.mock('@nuxt/ui/runtime/composables/useToast', () => ({ useToast: () => ({ add: toastAdd }) }))

vi.mock('@/resources/report/mutations', () => ({
    useUpdateReportBodyMutation: () => ({ mutateAsync: vi.fn(), isPending: { value: false } }),
    useArchiveReportMutation: () => ({ mutateAsync: archiveSpy, isPending: { value: false } }),
    useRestoreReportMutation: () => ({ mutateAsync: restoreSpy, isPending: { value: false } }),
    useReportStatusMutation: () => ({ mutateAsync: vi.fn(), isPending: { value: false } }),
    useReportPriorityMutation: () => ({ mutateAsync: vi.fn(), isPending: { value: false } }),
}))
vi.mock('@/resources/report/mentions', () => ({ useMentionMemberSync: () => ({ sync: vi.fn() }) }))

vi.mock('@/resources/comment/queries', async () => {
    const { ref } = await import('vue')
    return { useComments: () => ({ data: ref([]) }) }
})
vi.mock('@/resources/comment/mutations', () => ({ useAddCommentMutation: () => ({ mutateAsync: vi.fn() }) }))

/** Nuxt UI subpath mocks keep the panel out of the dashboard shell; only the archived wiring is under test. */
vi.mock('@nuxt/ui/components/DashboardPanel.vue', () => ({
    default: {
        name: 'UDashboardPanelStub',
        props: ['id', 'defaultSize', 'ui'],
        template: '<div class="dashboard-panel-stub"><slot name="header" /><slot name="body" /><slot name="footer" /></div>',
    },
}))
vi.mock('@nuxt/ui/components/DashboardSidebarToggle.vue', () => ({ default: { name: 'SidebarToggleStub', template: '<div />' } }))
vi.mock('@nuxt/ui/components/Tooltip.vue', () => ({
    default: { name: 'UTooltipStub', props: ['text', 'arrow'], template: '<span class="tooltip-stub"><slot /></span>' },
}))
vi.mock('@nuxt/ui/components/User.vue', () => ({
    default: { name: 'UUserStub', props: ['name', 'description', 'avatar', 'ui'], template: '<div class="user-stub">{{ name }}</div>' },
}))
vi.mock('@nuxt/ui/components/Badge.vue', () => ({
    default: {
        name: 'UBadgeStub',
        props: ['label', 'variant', 'color', 'icon', 'size'],
        template: '<span class="badge-stub">{{ label }}<slot /></span>',
    },
}))
vi.mock('@nuxt/ui/components/Button.vue', () => ({
    default: {
        name: 'UButtonStub',
        props: ['icon', 'label', 'size', 'variant', 'color', 'square', 'to', 'target', 'ariaLabel'],
        template: '<button class="button-stub"><slot />{{ label }}</button>',
    },
}))
vi.mock('@nuxt/ui/components/PageCard.vue', () => ({
    default: {
        name: 'UPageCardStub',
        props: ['variant', 'ui'],
        template: '<div class="page-card-stub"><slot name="header" /><slot name="body" /></div>',
    },
}))
vi.mock('@nuxt/ui/components/Separator.vue', () => ({
    default: { name: 'USeparatorStub', props: ['label', 'position'], template: '<hr />' },
}))

vi.mock('@/components/shared/ui/PopoverMenu.vue', () => ({
    default: {
        name: 'PopoverMenuStub',
        props: ['placement', 'trigger', 'items'],
        template: '<div class="popover-menu-stub" />',
    },
}))
vi.mock('@/components/shared/ui/StatusChanger.vue', () => ({
    default: {
        name: 'StatusChangerStub',
        props: ['authorized', 'status', 'role', 'loading'],
        template: '<div class="status-changer-stub" :data-authorized="String(authorized)" />',
    },
}))
vi.mock('@/components/shared/report/PriorityBadge.vue', () => ({
    default: {
        name: 'PriorityBadgeStub',
        props: ['priority', 'editable', 'loading'],
        template: '<div class="priority-badge-stub" :data-editable="String(editable)" />',
    },
}))
vi.mock('@/components/shared/report/MemberPopover.vue', () => ({
    default: {
        name: 'MemberPopoverStub',
        props: ['reportId', 'members', 'canEdit', 'authorId'],
        template: '<div class="member-popover-stub" :data-can-edit="String(canEdit)" />',
    },
}))
vi.mock('@/components/shared/report/DuePopover.vue', () => ({
    default: {
        name: 'DuePopoverStub',
        props: ['reportId', 'dueAt', 'status', 'canEdit'],
        template: '<div class="due-popover-stub" :data-can-edit="String(canEdit)" />',
    },
}))
vi.mock('@/components/shared/comment/CommentForm.vue', () => ({
    default: { name: 'CommentFormStub', props: ['modelValue'], template: '<div class="comment-form-stub" />' },
}))
vi.mock('@/components/shared/comment/CommentList.vue', () => ({
    default: {
        name: 'CommentListStub',
        props: ['comments', 'reportId', 'user', 'readOnly'],
        template: '<div class="comment-list-stub" :data-read-only="String(readOnly)" />',
    },
}))
vi.mock('@/components/shared/ui/Prose.vue', () => ({
    default: { name: 'ProseStub', props: ['html'], template: '<div class="prose-stub" v-html="html" />' },
}))
vi.mock('@/components/shared/ui/InlineEditor.vue', () => ({
    default: { name: 'InlineEditorStub', props: ['initial', 'loading'], template: '<div class="inline-editor-stub" />' },
}))
vi.mock('@/components/shared/ui/ProgressStatusDivider.vue', () => ({
    default: {
        name: 'ProgressStatusDividerStub',
        props: ['status', 'priority'],
        template: '<div class="progress-divider-stub"><slot name="tag" /></div>',
    },
}))
vi.mock('@/components/widget/report/ReportDetailsSystem.vue', () => ({ default: { name: 'SystemStub', template: '<div />' } }))
vi.mock('@/components/widget/report/ReportDetailsScreenshot.vue', () => ({ default: { name: 'ScreenshotStub', template: '<div />' } }))
vi.mock('@/components/widget/report/ReportDetailsVideo.vue', () => ({ default: { name: 'VideoStub', template: '<div />' } }))

import Details from '@/components/dashboard/pages/reports/Details.vue'

let wrapper: VueWrapper | undefined

function activeReport() {
    return (storeRef.current as { report: { active: Record<string, unknown> | null } }).report.active
}

function mountDetails(): VueWrapper {
    return mount(Details)
}

function menuItems(): { label: string; onClick: () => void }[] {
    return wrapper!.findComponent({ name: 'PopoverMenuStub' }).props('items') as { label: string; onClick: () => void }[]
}

beforeEach(() => {
    toastAdd.mockClear()
    archiveSpy.mockReset()
    restoreSpy.mockReset()
    reportRef.deleted_at = null
    ;(storeRef.current as { report: { active: unknown } }).report.active = reportRef
})

afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
    reportRef.deleted_at = null
})

describe('reports Details archived view', () => {
    it('offers Edit and Archive on a live report', () => {
        wrapper = mountDetails()

        const labels = menuItems().map(item => item.label)
        expect(labels).toEqual(['Edit', 'Archive'])
        expect(wrapper.find('.comment-form-stub').exists()).toBe(true)
        expect(wrapper.findComponent({ name: 'CommentListStub' }).attributes('data-read-only')).toBe('false')
        expect(wrapper.findComponent({ name: 'StatusChangerStub' }).attributes('data-authorized')).toBe('true')
    })

    it('shows Restore instead of the write controls on an archived report', () => {
        activeReport()!.deleted_at = '2026-02-01T00:00:00Z'
        wrapper = mountDetails()

        const labels = menuItems().map(item => item.label)
        expect(labels).toEqual(['Restore'])
        expect(wrapper.find('.badge-stub').text()).toContain('Archived')
        expect(wrapper.find('.comment-form-stub').exists()).toBe(false)
        expect(wrapper.findComponent({ name: 'CommentListStub' }).attributes('data-read-only')).toBe('true')
        expect(wrapper.findComponent({ name: 'StatusChangerStub' }).attributes('data-authorized')).toBe('false')
        expect(wrapper.findComponent({ name: 'PriorityBadgeStub' }).attributes('data-editable')).toBe('false')
        expect(wrapper.findComponent({ name: 'MemberPopoverStub' }).attributes('data-can-edit')).toBe('false')
        expect(wrapper.findComponent({ name: 'DuePopoverStub' }).attributes('data-can-edit')).toBe('false')
    })

    it('restores the archived report and clears the panel', async () => {
        activeReport()!.deleted_at = '2026-02-01T00:00:00Z'
        restoreSpy.mockResolvedValue({ id: 'r1', deleted_at: null })
        wrapper = mountDetails()

        menuItems().find(item => item.label === 'Restore')!.onClick()
        await flushPromises()

        expect(restoreSpy).toHaveBeenCalledWith('r1')
        expect(activeReport()).toBeNull()
        expect(toastAdd).toHaveBeenCalledWith({ title: 'Report restored', color: 'success' })
    })
})
