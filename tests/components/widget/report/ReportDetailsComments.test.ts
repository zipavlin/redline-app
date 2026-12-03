import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'

const { mockStore } = vi.hoisted(() => ({
    mockStore: {
        auth: {
            user: { id: 'u1', name: 'Ada', email: 'ada@example.com', role: 'developer', isDeveloper: true, isAdmin: false },
        },
        report: { active: null },
    },
}))

vi.mock('@/composables/useStore', async () => {
    const { reactive } = await import('vue')
    return { useStore: () => reactive(mockStore) }
})

vi.mock('@/resources/comment/queries', async () => {
    const { ref } = await import('vue')
    return { useComments: () => ({ data: ref([]) }) }
})
vi.mock('@/resources/comment/mutations', () => ({
    useAddCommentMutation: () => ({ mutateAsync: vi.fn(), isPending: { value: false } }),
}))
vi.mock('@/resources/report/mentions', () => ({ useMentionMemberSync: () => ({ sync: vi.fn() }) }))
vi.mock('@nuxt/ui/composables/useToast', () => ({ useToast: () => ({ add: vi.fn() }) }))
vi.mock('@nuxt/ui/runtime/composables/useToast', () => ({ useToast: () => ({ add: vi.fn() }) }))

vi.mock('@/components/shared/comment/CommentList.vue', () => ({
    default: {
        name: 'CommentListStub',
        props: ['comments', 'reportId', 'user', 'readOnly'],
        template: '<div class="comment-list-stub" :data-read-only="String(readOnly)" />',
    },
}))
vi.mock('@/components/shared/comment/CommentForm.vue', () => ({
    default: { name: 'CommentFormStub', props: ['modelValue', 'loading'], template: '<div class="comment-form-stub" />' },
}))

import ReportDetailsComments from '@/components/widget/report/ReportDetailsComments.vue'

function makeReport(deletedAt: string | null) {
    return {
        id: 'r1',
        status: 'new',
        priority: 'normal',
        created_at: '2026-01-01T00:00:00Z',
        author: { id: 'u1', name: 'Ada' },
        pin: null,
        deleted_at: deletedAt,
    }
}

function mountPanel(deletedAt: string | null) {
    return mount(ReportDetailsComments, { props: { report: makeReport(deletedAt) as never } })
}

describe('widget report comments panel archive state', () => {
    it('renders an archived report read-only with a notice instead of the composer', () => {
        const wrapper = mountPanel('2026-02-01T00:00:00Z')

        expect(wrapper.findComponent({ name: 'CommentListStub' }).props('readOnly')).toBe(true)
        expect(wrapper.find('.comment-form-stub').exists()).toBe(false)
        expect(wrapper.text()).toContain('This report is archived.')
    })

    it('keeps the composer on a live report', () => {
        const wrapper = mountPanel(null)

        expect(wrapper.findComponent({ name: 'CommentListStub' }).props('readOnly')).toBe(false)
        expect(wrapper.find('.comment-form-stub').exists()).toBe(true)
        expect(wrapper.text()).not.toContain('This report is archived.')
    })
})
