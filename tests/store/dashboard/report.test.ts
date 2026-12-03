import { describe, it, expect, vi, beforeEach } from 'vitest'
import { reportSlice } from '@/store/dashboard/report'

function createMockRedline() {
    return {
        api: {
            report: {
                show: vi.fn().mockResolvedValue({ ok: true, data: { id: '1', status: 'new', body: 'Test', created_at: '2024-01-01' } }),
            },
        },
        config: { features: [] },
    } as any
}

function createMockAuth(user: { id: string } | null = { id: 'me' }): any {
    return { user, callback: null, authView: 'login' }
}

describe('reportSlice', () => {
    let redline: ReturnType<typeof createMockRedline>

    beforeEach(() => {
        redline = createMockRedline()
    })

    it('initializes with default filter state', () => {
        const { report } = reportSlice(redline, createMockAuth())

        expect(report.filter.statusGroup).toBe('all')
        expect(report.filter.priority).toBe('any')
        expect(report.filter.search).toBe('')
        expect(report.filter.mine).toBe(false)
        expect(report.filter.assignedToMe).toBe(false)
        expect(report.filter.memberIds).toEqual([])
        expect(report.sort).toBe('created_at')
        expect(report.dir).toBe('desc')
        expect(report.page.page).toBe(1)
        expect(report.page.perPage).toBe(15)
    })

    it('builds list params with pagination and sort', () => {
        const { reportListParams } = reportSlice(redline, createMockAuth())
        const params = reportListParams()

        expect(params['paginate[page]']).toBe('1')
        expect(params['paginate[per_page]']).toBe('15')
        expect(params['sort[created_at]']).toBe('desc')
    })

    it('includes status filter when not "all"', () => {
        const { report, reportListParams } = reportSlice(redline, createMockAuth())
        report.filter.statusGroup = 'unresolved'
        const params = reportListParams()

        expect(params['filter[status]']).toBe('unresolved')
    })

    it('includes search filter with like operator', () => {
        const { report, reportListParams } = reportSlice(redline, createMockAuth())
        report.filter.search = 'bug'
        const params = reportListParams()

        expect(params['filter[body:like]']).toBe('bug')
    })

    it('includes mine filter', () => {
        const { report, reportListParams } = reportSlice(redline, createMockAuth())
        report.filter.mine = true
        const params = reportListParams()

        expect(params['filter[mine]']).toBe('1')
    })

    it('includes date range filters', () => {
        const { report, reportListParams } = reportSlice(redline, createMockAuth())
        report.filter.dateFrom = '2024-01-01'
        report.filter.dateTo = '2024-12-31'
        const params = reportListParams()

        expect(params['filter[created_at:from]']).toBe('2024-01-01')
        expect(params['filter[created_at:to]']).toBe('2024-12-31')
    })

    it('includes author filter', () => {
        const { report, reportListParams } = reportSlice(redline, createMockAuth())
        report.filter.userId = 'user-123'
        const params = reportListParams()

        expect(params['filter[author]']).toBe('user-123')
    })

    it('includes existence filters', () => {
        const { report, reportListParams } = reportSlice(redline, createMockAuth())
        report.filter.hasMedia = true
        report.filter.hasComments = true
        const params = reportListParams()

        expect(params['filter[screenshot:exists]']).toBe('1')
        expect(params['filter[comments:exists]']).toBe('1')
    })

    it('includes location filter', () => {
        const { report, reportListParams } = reportSlice(redline, createMockAuth())
        report.filter.location = '/dashboard'
        const params = reportListParams()

        expect(params['filter[location]']).toBe('/dashboard')
    })

    it('includes priority filter when not "any"', () => {
        const { report, reportListParams } = reportSlice(redline, createMockAuth())
        report.filter.priority = 'high'
        const params = reportListParams()

        expect(params['filter[priority]']).toBe('high')
    })

    it('omits the priority filter when "any"', () => {
        const { reportFilterParams } = reportSlice(redline, createMockAuth())

        expect(reportFilterParams()['filter[priority]']).toBeUndefined()
    })

    it('sends filter[archived]=1 in the list params only when the archived view is on', () => {
        const { report, reportListParams, reportFilterParams } = reportSlice(redline, createMockAuth())
        expect(report.filter.archived).toBe(false)
        expect(reportListParams()['filter[archived]']).toBeUndefined()

        report.filter.archived = true

        expect(reportListParams()['filter[archived]']).toBe('1')
        // Tab counts and the filter aggregates keep describing the live set.
        expect(reportFilterParams()['filter[archived]']).toBeUndefined()
    })

    it('defaults dueState to "any" with no filter[due] param', () => {
        const { report, reportFilterParams } = reportSlice(redline, createMockAuth())

        expect(report.filter.dueState).toBe('any')
        expect(reportFilterParams()['filter[due]']).toBeUndefined()
    })

    it.each(['overdue', 'due_soon', 'none'] as const)('maps dueState "%s" to filter[due]', (value) => {
        const { report, reportFilterParams } = reportSlice(redline, createMockAuth())
        report.filter.dueState = value
        const params = reportFilterParams()

        expect(params['filter[due]']).toBe(value)
        // The UI never sends the raw filter[due_at] power-user ops.
        expect(Object.keys(params).some(key => key.includes('due_at'))).toBe(false)
    })

    it('omits the due filter when dueState is reset to "any"', () => {
        const { report, reportFilterParams } = reportSlice(redline, createMockAuth())
        report.filter.dueState = 'overdue'
        report.filter.dueState = 'any'

        expect(reportFilterParams()['filter[due]']).toBeUndefined()
    })

    it('openReport loads report detail and sets active', async () => {
        const { report, openReport } = reportSlice(redline, createMockAuth())
        await openReport('1')

        expect(redline.api.report.show).toHaveBeenCalledWith('1', expect.any(Object))
        expect(report.active).toEqual(expect.objectContaining({ id: '1' }))
    })

    it('closeReport clears active report', async () => {
        const { report, openReport, closeReport } = reportSlice(redline, createMockAuth())
        await openReport('1')
        expect(report.active).not.toBeNull()

        closeReport()
        expect(report.active).toBeNull()
    })

    it('sends filter[member]=<me> when assignedToMe', () => {
        const { report, reportFilterParams } = reportSlice(redline, createMockAuth({ id: 'me' }))
        report.filter.assignedToMe = true

        expect(reportFilterParams()['filter[member]']).toBe('me')
    })

    it('skips the member filter when assignedToMe but there is no user', () => {
        const { report, reportFilterParams } = reportSlice(redline, createMockAuth(null))
        report.filter.assignedToMe = true

        expect(reportFilterParams()['filter[member]']).toBeUndefined()
    })

    it('sends filter[member:in] for memberIds', () => {
        const { report, reportFilterParams } = reportSlice(redline, createMockAuth())
        report.filter.memberIds = ['u1', 'u2']

        expect(reportFilterParams()['filter[member:in]']).toBe('u1,u2')
    })

    it('sends the bare member and :in member filters together', () => {
        const { report, reportFilterParams } = reportSlice(redline, createMockAuth({ id: 'me' }))
        report.filter.assignedToMe = true
        report.filter.memberIds = ['u1']
        const params = reportFilterParams()

        expect(params['filter[member]']).toBe('me')
        expect(params['filter[member:in]']).toBe('u1')
    })

    it('includes members:count in the dashboard list params', () => {
        const { reportListParams } = reportSlice(redline, createMockAuth())

        expect(reportListParams()['include[]']).toContain('members:count')
    })
})
