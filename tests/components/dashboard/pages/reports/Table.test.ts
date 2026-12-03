import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'

const { listData, mockStore, storeRef } = vi.hoisted(() => {
    const rows = [
        { id: 'r1', status: 'new', priority: 'normal', title: 'Live report', created_at: '2026-01-01T00:00:00Z', url: 'https://example.dev/a' },
        {
            id: 'r2',
            status: 'resolved',
            priority: 'normal',
            title: 'Old report',
            created_at: '2026-01-01T00:00:00Z',
            deleted_at: '2026-02-01T00:00:00Z',
            url: 'https://example.dev/b',
        },
    ]
    const store = {
        auth: { user: { id: 'dev1', name: 'Dev', email: 'dev@example.com', role: 'developer', isDeveloper: true, isAdmin: false } },
        report: {
            active: null,
            filter: {
                statusGroup: 'all',
                priority: 'any',
                dueState: 'any',
                search: '',
                mine: false,
                assignedToMe: false,
                memberIds: [],
                dateFrom: null,
                dateTo: null,
                userId: null,
                hasMedia: false,
                hasComments: false,
                location: null,
                archived: false,
            },
            sort: 'created_at',
            dir: 'desc',
            page: { page: 1, perPage: 15 },
        },
        reportListParams: () => ({}),
        openReport: () => {},
        closeReport: () => {},
        getUrlWithQuery: (url: string) => url,
    }
    return {
        listData: {
            data: rows,
            meta: { total: 2, per_page: 15, current_page: 1, last_page: 1 },
        },
        mockStore: store,
        storeRef: { current: null as unknown },
    }
})

vi.mock('@/composables/useStore', async () => {
    const { reactive } = await import('vue')
    storeRef.current = reactive(mockStore)
    return { useStore: () => storeRef.current }
})

vi.mock('@/resources/report/queries', async () => {
    const { ref } = await import('vue')
    return {
        useReportList: () => ({ data: ref(listData), isFetching: ref(false) }),
        useReportAggregate: () => ({ data: ref(undefined) }),
    }
})

vi.mock('@/resources/user/queries', async () => {
    const { ref } = await import('vue')
    return { useMemberCandidates: () => ({ data: ref(undefined), error: ref(null) }) }
})

import Table from '@/components/dashboard/pages/reports/Table.vue'
import { h } from 'vue'
import { TooltipProvider } from 'reka-ui'

let wrapper: VueWrapper | undefined

function mountTable(): VueWrapper {
    // Real Nuxt UI components need the provider the dashboard shell supplies.
    return mount({ render: () => h(TooltipProvider, () => h(Table)) })
}

function reportRow(title: string) {
    return wrapper!.findAll('tbody tr').find(row => row.text().includes(title))
}

describe('reports Table archived view', () => {
    it('badges an archived row on deleted_at and leaves a live row unbadged', () => {
        mockStore.report.filter.archived = false
        wrapper = mountTable()

        expect(reportRow('Old report')!.text()).toContain('Archived')
        expect(reportRow('Live report')!.text()).not.toContain('Archived')
    })

    it('flips the archived view and hides the status tabs while it is on', async () => {
        mockStore.report.filter.archived = false
        mockStore.report.filter.statusGroup = 'unresolved'
        wrapper = mountTable()

        expect(wrapper.text()).toContain('Unresolved (')

        const toggle = wrapper.findAll('button').find(button => button.text().includes('Archived'))
        expect(toggle, 'the Archived toggle should render').toBeDefined()
        expect(toggle!.attributes('aria-pressed')).toBe('false')
        await toggle!.trigger('click')

        expect((storeRef.current as { report: { filter: { archived: boolean } } }).report.filter.archived).toBe(true)
        // The hidden tabs must not keep narrowing the archived list.
        expect((storeRef.current as { report: { filter: { statusGroup: string } } }).report.filter.statusGroup).toBe('all')
        expect(toggle!.attributes('aria-pressed')).toBe('true')
        expect(wrapper.text()).not.toContain('Unresolved (')
    })

    afterEach(() => {
        wrapper?.unmount()
        wrapper = undefined
        mockStore.report.filter.archived = false
        mockStore.report.filter.statusGroup = 'all'
    })
})
