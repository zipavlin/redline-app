import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { h, nextTick, provide, reactive } from 'vue'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'

const { toastAdd, editorProps, editorFocusEnd } = vi.hoisted(() => ({
    toastAdd: vi.fn(),
    editorFocusEnd: vi.fn(),
    editorProps: {
        value: undefined as undefined | {
            handleImagePaste?: (file: File) => boolean | void
            modelValue?: string
            handlers?: {
                highlight?: { execute: (editor: import('@tiptap/core').Editor) => { run: () => void } }
            }
            onHighlightReselect?: (editor: import('@tiptap/core').Editor, pos?: number) => void
        },
    },
}))

vi.mock('@nuxt/ui/composables/useToast', () => ({ useToast: () => ({ add: toastAdd }) }))
vi.mock('@nuxt/ui/runtime/composables/useToast', () => ({ useToast: () => ({ add: toastAdd }) }))

/**
 * The auto-imported Nuxt UI components resolve to their real SFCs (unplugin), so they
 * are module-mocked instead of name-stubbed - the real UPopover/UChatPrompt/UButton
 * are not needed here and would pull in reka-ui presence/teleport behaviour.
 */
vi.mock('@nuxt/ui/components/Popover.vue', () => ({
    default: {
        name: 'UPopoverStub',
        props: ['dismissible'],
        template: '<div class="popover-stub" :data-dismissible="String(dismissible)"><slot name="content" /></div>',
    },
}))
vi.mock('@nuxt/ui/components/ChatPrompt.vue', () => ({
    default: { name: 'UChatPromptStub', template: '<div class="chat-prompt-stub"><slot name="body" /></div>' },
}))
vi.mock('@nuxt/ui/components/Button.vue', () => ({
    default: { name: 'UButtonStub', props: ['label'], template: '<button class="u-button-stub">{{ label }}<slot /></button>' },
}))
vi.mock('@nuxt/ui/components/Tooltip.vue', () => ({
    default: { name: 'UTooltipStub', template: '<span class="u-tooltip-stub"><slot /></span>' },
}))
vi.mock('@nuxt/ui/components/AvatarGroup.vue', () => ({
    default: { name: 'UAvatarGroupStub', props: ['size', 'max'], template: '<span class="u-avatar-group"><slot /></span>' },
}))
vi.mock('@nuxt/ui/components/Avatar.vue', () => ({
    default: { name: 'UAvatarStub', props: ['alt', 'icon', 'size', 'ui'], template: '<span class="u-avatar" :data-icon="icon">{{ alt }}</span>' },
}))
vi.mock('@/components/shared/report/MemberPopover.vue', () => ({
    default: {
        name: 'MemberPopoverStub',
        props: ['memberIds', 'open', 'placement', 'size'],
        emits: ['update:memberIds', 'update:open'],
        template: `
            <div class="report-members-stub">
                <button
                    class="mp-add"
                    data-id="u2"
                    @click="$emit('update:memberIds', [...memberIds, 'u2'])"
                >add member</button>
            </div>`,
    },
}))
vi.mock('@/components/shared/report/DuePopover.vue', () => ({
    default: {
        name: 'DuePopoverStub',
        props: ['dueAt', 'open', 'placement', 'size'],
        emits: ['update:dueAt', 'update:open'],
        template: `
            <div class="report-due-stub">
                <button class="due-set" @click="$emit('update:dueAt', '2026-06-15T22:00:00.000Z')">set due</button>
            </div>`,
    },
}))

/**
 * The shared Editor is explicitly imported by CreateReport; replace it with a stub that
 * records the props it receives (no real TipTap mount).
 */
vi.mock('@/components/shared/ui/Editor.vue', () => ({
    default: {
        name: 'EditorStub',
        props: ['modelValue', 'handleImagePaste', 'suggestionItems', 'handlers', 'loading', 'placeholder', 'autofocus', 'toolbarItems', 'onHighlightReselect'],
        emits: ['update:modelValue', 'submit'],
        setup(props: { handleImagePaste?: (file: File) => boolean | void }, { expose }: { expose: (value: unknown) => void }) {
            editorProps.value = props
            expose({ focusEnd: editorFocusEnd })
        },
        template: '<div class="editor-stub" />',
    },
}))

import CreateReport from '@/components/widget/create/CreateReport.vue'
import { registerSystemCallback } from '@/core/system'
import PinOverlay from '@/components/widget/pin/PinOverlay.vue'
import PriorityPopover from '@/components/shared/report/PriorityPopover.vue'
import Toolbar from '@/components/widget/toolbar/Toolbar.vue'
import { useWalkthrough, type WalkthroughControls } from '@/composables/useWalkthrough'
import { Editor } from '@tiptap/core'
import Document from '@tiptap/extension-document'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'
import { HighlightNode } from '@/components/shared/ui/editor/highlightNode'

interface Ctx {
    fillStyle: string
    fillRect: ReturnType<typeof vi.fn>
    drawImage: ReturnType<typeof vi.fn>
}

let ctx: Ctx

/** happy-dom has no canvas 2D context - install the Object.defineProperty stub. */
function stubCanvas() {
    ctx = { fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn() }
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
        configurable: true,
        value: vi.fn(() => ctx),
    })
    Object.defineProperty(HTMLCanvasElement.prototype, 'toDataURL', {
        configurable: true,
        value: vi.fn(() => 'data:image/png;base64,AAAA'),
    })
    Object.defineProperty(HTMLCanvasElement.prototype, 'toBlob', {
        configurable: true,
        value: vi.fn((cb: BlobCallback) => cb(new Blob(['x'], { type: 'image/png' }))),
    })
}

function makeStore(features: string[] = ['screenshots'], user: unknown = null) {
    return {
        auth: { user, callback: null, authView: 'login' },
        settings: { position: 'bottom-right', theme: 'light', expanded: false },
        report: {
            pending: { pin: { x: 50, y: 50 }, element: null },
            list: [],
            loaded: false,
            active: null,
            activeEl: null,
        },
        filter: { type: null },
        unresolvedCount: 0,
        mode: null,
        capturing: false,
        highlightCapture: false,
        capabilities: { capture: false },
        closeReport: vi.fn(),
        feature: vi.fn((name: string) => features.includes(name)),
        loadReports: vi.fn(),
        unloadReports: vi.fn(),
        sortReports: vi.fn(),
    }
}

function mountReport(
    features: string[] = ['screenshots'],
    opts: { user?: unknown; api?: Record<string, unknown> } = {},
) {
    const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    const store = makeStore(features, opts.user ?? null)
    const wrapper = mount(CreateReport, {
        global: {
            plugins: [[VueQueryPlugin, { queryClient }]],
            provide: {
                redline: { api: opts.api ?? {}, config: {} },
                store,
            },
        },
    })
    return { wrapper, store }
}

function pastedFile(name = 'shot.png', type = 'image/png'): File {
    return new File(['png-bytes'], name, { type })
}

let wrapper: VueWrapper | undefined

beforeEach(() => {
    toastAdd.mockClear()
    editorProps.value = undefined
    Object.defineProperty(document.documentElement, 'scrollWidth', { value: 1280, configurable: true })
    Object.defineProperty(document.documentElement, 'scrollHeight', { value: 720, configurable: true })
})

afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).getContext
    delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).toDataURL
    delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).toBlob
    delete (document.documentElement as unknown as Record<string, unknown>).scrollWidth
    delete (document.documentElement as unknown as Record<string, unknown>).scrollHeight
    document.body.innerHTML = ''
})

describe('CreateReport clipboard image paste', () => {
    it('passes handleImagePaste to the editor when screenshots are enabled', () => {
        stubCanvas()
        wrapper = mountReport(['screenshots']).wrapper

        expect(editorProps.value?.handleImagePaste).toBeTypeOf('function')
    })

    it('does not pass handleImagePaste when screenshots are disabled', () => {
        stubCanvas()
        wrapper = mountReport([]).wrapper

        expect(editorProps.value?.handleImagePaste).toBeUndefined()
    })

    it('attaches a pasted image as the report screenshot and returns true', async () => {
        stubCanvas()
        vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 200, height: 150 }))
        wrapper = mountReport(['screenshots']).wrapper
        const handler = editorProps.value!.handleImagePaste!

        const result = handler(pastedFile())

        expect(result).toBe(true)
        await flushPromises()

        const img = wrapper!.find('img')
        expect(img.exists()).toBe(true)
        expect(img.attributes('src')).toBe('data:image/png;base64,AAAA')
        expect(toastAdd).toHaveBeenCalledWith({ title: 'Screenshot attached', color: 'success' })
    })

    it('keeps the existing screenshot when one is already attached', async () => {
        stubCanvas()
        vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 200, height: 150 }))
        wrapper = mountReport(['screenshots']).wrapper
        const handler = editorProps.value!.handleImagePaste!

        expect(handler(pastedFile('first.png'))).toBe(true)
        await flushPromises()
        const firstSrc = wrapper!.find('img').attributes('src')

        const second = handler(pastedFile('second.png'))

        expect(second).toBe(false)
        await flushPromises()
        expect(wrapper!.find('img').attributes('src')).toBe(firstSrc)
        expect(toastAdd).toHaveBeenCalledTimes(1)
    })

    it('shows an error toast and leaves the composer untouched when decoding fails', async () => {
        stubCanvas()
        vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('decode failed')))
        wrapper = mountReport(['screenshots']).wrapper

        const result = editorProps.value!.handleImagePaste!(pastedFile())

        expect(result).toBe(true)
        await flushPromises()
        expect(wrapper!.find('img').exists()).toBe(false)
        expect(toastAdd).toHaveBeenCalledWith({ title: 'Screenshot failed', color: 'error' })
    })
})

const memberUser = { id: 'me', name: 'Me Myself', role: 'reporter', isDeveloper: false, isAdmin: false }

function membersApi() {
    return {
        report: {
            store: vi.fn().mockResolvedValue({ ok: true, status: 200, data: { id: 'r1', status: 'new', created_at: '2026-01-01T00:00:00Z' } }),
            addMembers: vi.fn().mockResolvedValue({ ok: true, status: 200, data: { members: [] } }),
        },
    }
}

function mountComposerWithMembers() {
    const api = membersApi()
    const mounted = mountReport(['screenshots'], { user: memberUser, api })
    return { ...mounted, api }
}

async function submitComposer(w: VueWrapper, withMember: boolean) {
    await flushPromises()
    if (withMember) {
        await w.find('.mp-add[data-id="u2"]').trigger('click')
        await nextTick()
    }
    w.findComponent({ name: 'EditorStub' }).vm.$emit('update:modelValue', '<p>hi</p>')
    await nextTick()
    const submit = w.findAll('button').find(button => button.text().includes('Submit'))
    await submit!.trigger('click')
    await flushPromises()
}

describe('CreateReport member assignment', () => {
    it('assigns the selected members after the report is created', async () => {
        stubCanvas()
        const mounted = mountComposerWithMembers()
        wrapper = mounted.wrapper

        await submitComposer(mounted.wrapper, true)

        expect(mounted.api.report.store).toHaveBeenCalledTimes(1)
        expect(mounted.api.report.addMembers).toHaveBeenCalledWith('r1', ['u2'])
        expect(mounted.store.report.pending).toBeNull()
        expect(toastAdd).toHaveBeenCalledWith({ title: 'Report submitted', color: 'success' })
    })

    it('keeps the report success path when the assignment fails', async () => {
        stubCanvas()
        const mounted = mountComposerWithMembers()
        wrapper = mounted.wrapper
        mounted.api.report.addMembers.mockResolvedValue({
            ok: false,
            status: 422,
            data: { message: 'One or more user ids are unknown.' },
        })

        await submitComposer(mounted.wrapper, true)

        expect(mounted.api.report.store).toHaveBeenCalledTimes(1)
        expect(toastAdd).toHaveBeenCalledWith({ title: 'One or more user ids are unknown.', color: 'error' })
        expect(toastAdd).toHaveBeenCalledWith({ title: 'Report submitted', color: 'success' })
    })

    it('does not call the member endpoint when nothing is selected', async () => {
        stubCanvas()
        const mounted = mountComposerWithMembers()
        wrapper = mounted.wrapper

        await submitComposer(mounted.wrapper, false)

        expect(mounted.api.report.addMembers).not.toHaveBeenCalled()
        expect(mounted.api.report.store).toHaveBeenCalledTimes(1)
    })

    it('hides the member, priority and due controls for a guest', () => {
        stubCanvas()
        const guest = { id: 'g1', name: 'Gus', email: 'gus@test.dev', role: 'guest' }
        wrapper = mountReport(['screenshots'], { user: guest }).wrapper

        expect(wrapper.find('.report-members-stub').exists()).toBe(false)
        expect(wrapper.find('.report-due-stub').exists()).toBe(false)
        expect(wrapper.findComponent(PriorityPopover).exists()).toBe(false)

        wrapper.unmount()
        const reporter = { id: 'u1', name: 'Ada', email: 'ada@test.dev', role: 'reporter' }
        wrapper = mountReport(['screenshots'], { user: reporter }).wrapper

        expect(wrapper.find('.report-members-stub').exists()).toBe(true)
        expect(wrapper.find('.report-due-stub').exists()).toBe(true)
        expect(wrapper.findComponent(PriorityPopover).exists()).toBe(true)
    })
})

describe('CreateReport priority', () => {
    it('submits the default Normal priority in the report payload', async () => {
        stubCanvas()
        const mounted = mountComposerWithMembers()
        wrapper = mounted.wrapper

        await submitComposer(mounted.wrapper, false)

        expect(mounted.api.report.store).toHaveBeenCalledWith(expect.objectContaining({ priority: 'normal' }))
    })

    it('updates the priority without closing the composer', async () => {
        stubCanvas()
        const mounted = mountComposerWithMembers()
        wrapper = mounted.wrapper

        await flushPromises()
        const high = wrapper.findAll('button').find(button => button.text().trim() === 'High')
        expect(high).toBeDefined()
        await high!.trigger('click')
        await nextTick()

        // Picking a priority must not tear down the reporting form.
        expect(wrapper.find('[data-component="create-report"]').exists()).toBe(true)
        expect(mounted.store.report.pending).not.toBeNull()

        await submitComposer(mounted.wrapper, false)
        expect(mounted.api.report.store).toHaveBeenCalledWith(expect.objectContaining({ priority: 'high' }))
    })
})

describe('CreateReport due date', () => {
    it('includes due_at in the payload when a deadline is selected', async () => {
        stubCanvas()
        const mounted = mountComposerWithMembers()
        wrapper = mounted.wrapper
        await flushPromises()

        await wrapper.find('.due-set').trigger('click')
        await nextTick()

        await submitComposer(mounted.wrapper, false)
        expect(mounted.api.report.store).toHaveBeenCalledWith(
            expect.objectContaining({ due_at: '2026-06-15T22:00:00.000Z' }),
        )
    })

    it('omits due_at from the payload when no deadline is selected', async () => {
        stubCanvas()
        const mounted = mountComposerWithMembers()
        wrapper = mounted.wrapper

        await submitComposer(mounted.wrapper, false)

        expect(mounted.api.report.store.mock.calls[0][0]).not.toHaveProperty('due_at')
    })
})

/**
 * Regression guard: the nested priority popover opens inside the composer popover.
 * Reka's outside-pointerdown cannot see the inner layer across the widget's shadow
 * DOM, so the composer must become non-dismissible while the priority popover is
 * open, or the option click never commits. happy-dom cannot reproduce the shadow
 * layer detection, so the fix is pinned by asserting the dismissible wiring.
 */
describe('CreateReport priority popover dismissal wiring', () => {
    function composerDismissible(w: VueWrapper): string | undefined {
        return w.find('[data-component="create-report"]').attributes('data-dismissible')
    }

    it('locks composer dismissal while the priority popover is open, then commits the pick', async () => {
        stubCanvas()
        const { wrapper: w, api } = mountComposerWithMembers()
        wrapper = w
        await flushPromises()

        expect(composerDismissible(w)).toBe('true')

        const priorityPopover = w.findComponent(PriorityPopover)
        await priorityPopover.vm.$emit('update:open', true)
        await nextTick()
        expect(composerDismissible(w)).toBe('false')

        await priorityPopover.vm.$emit('update:open', false)
        await nextTick()
        expect(composerDismissible(w)).toBe('true')

        const critical = w.findAll('button').find(button => button.text().trim() === 'Critical')
        expect(critical).toBeDefined()
        await critical!.trigger('click')
        await nextTick()

        await submitComposer(w, false)
        expect(api.report.store).toHaveBeenCalledWith(expect.objectContaining({ priority: 'critical' }))
    })
})

/**
 * The card lives in whichever surface owns the click boundary: inside the composer
 * popover while it is open (a card in the toolbar column would be an outside click
 * that dismisses the composer), and in the toolbar column otherwise.
 */
describe('walkthrough card placement', () => {
    const reporter = { id: 'u1', name: 'Ada', email: 'ada@test.dev', role: 'reporter' }

    function mountToolbarAndComposer(pending: unknown) {
        const store = reactive(makeStore(['screenshots'], reporter))
        store.report.pending = pending
        let tour: WalkthroughControls | undefined
        const Host = {
            setup() {
                tour = useWalkthrough()
                provide('walkthrough', tour)
                return () => h('div', [h(Toolbar), h(CreateReport)])
            },
        }
        const queryClient = new QueryClient({
            defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
        })
        wrapper = mount(Host, {
            global: {
                plugins: [[VueQueryPlugin, { queryClient }]],
                provide: {
                    redline: { api: {}, config: {} },
                    store,
                    modeManager: { activatePin: vi.fn(), activateAnnotation: vi.fn(), activateVideo: vi.fn(), exitCurrentMode: vi.fn() },
                },
            },
        })
        return { store, tour: tour! }
    }

    function cards() {
        return wrapper!.findAll('[data-component="walkthrough-card"]')
    }

    function inComposer() {
        return wrapper!.findAll('.popover-stub [data-component="walkthrough-card"]')
    }

    function inToolbar() {
        return wrapper!.findAll('[data-component="toolbar"] [data-component="walkthrough-card"]')
    }

    it('renders the card inside the open composer and not in the toolbar column', async () => {
        const { store, tour } = mountToolbarAndComposer({ pin: { x: 50, y: 50 }, element: null })
        await flushPromises()

        tour.start()
        await nextTick()
        tour.next()
        tour.next()
        tour.next()
        await flushPromises()

        expect(store.report.pending).not.toBeNull()
        expect(tour.step?.id).toBe('body')
        expect(cards()).toHaveLength(1)
        expect(inComposer()).toHaveLength(1)
        expect(inToolbar()).toHaveLength(0)
    })

    it('keeps the card in the toolbar column while the composer is closed', async () => {
        const { store, tour } = mountToolbarAndComposer(null)
        await flushPromises()

        tour.start()
        await nextTick()
        tour.next()
        tour.next()
        tour.next()
        await flushPromises()

        expect(store.report.pending).toBeNull()
        expect(tour.step?.id).toBe('pin')
        expect(cards()).toHaveLength(1)
        expect(inToolbar()).toHaveLength(1)
        expect(inComposer()).toHaveLength(0)
    })

    it('keeps exactly one card when advancing from body to submit', async () => {
        const { tour } = mountToolbarAndComposer({ pin: { x: 50, y: 50 }, element: null })
        await flushPromises()

        tour.start()
        await nextTick()
        tour.next()
        tour.next()
        tour.next()
        await nextTick()
        expect(tour.step?.id).toBe('body')

        tour.next()
        await flushPromises()

        expect(tour.step?.id).toBe('submit')
        expect(cards()).toHaveLength(1)
        expect(inComposer()).toHaveLength(1)
    })

    /**
     * The stubbed UPopover has no outside-click dismissal, so this pins the placement
     * (buttons are inside the content) rather than reka's dismissal itself.
     */
    it('leaves the composer open when Next is clicked inside the card', async () => {
        const { store, tour } = mountToolbarAndComposer({ pin: { x: 50, y: 50 }, element: null })
        await flushPromises()

        tour.start()
        await nextTick()
        tour.next()
        tour.next()
        tour.next()
        await flushPromises()

        const next = wrapper!.find('.popover-stub [data-component="walkthrough-card"] button:last-of-type')
        await next.trigger('click')
        await flushPromises()

        expect(tour.step?.id).toBe('submit')
        expect(store.report.pending).not.toBeNull()
    })
})

describe('CreateReport highlight capture', () => {
    function page() {
        document.body.insertAdjacentHTML('beforeend', '<div><p id="inside">alpha price beta price</p><p id="outside">other text</p></div>')
        return {
            inside: document.getElementById('inside') as HTMLElement,
            outside: document.getElementById('outside') as HTMLElement,
        }
    }

    function selectionOf(range: Range): Selection {
        return {
            isCollapsed: false,
            rangeCount: 1,
            getRangeAt: () => range,
            toString: () => range.toString(),
            anchorNode: range.startContainer,
            focusNode: range.endContainer,
        } as unknown as Selection
    }

    function insertHighlight() {
        const handler = editorProps.value!.handlers!.highlight!
        const editor = new Editor({ extensions: [Document, Paragraph, Text, HighlightNode], content: '<p></p>' })
        handler.execute(editor).run()
        return editor
    }

    function highlightOf(editor: Editor) {
        return editor.getJSON().content?.find(node => node.type === 'highlight')
    }

    function rangeOver(node: Node, start: number, end: number) {
        const range = document.createRange()
        range.setStart(node, start)
        range.setEnd(node, end)
        return range
    }

    it('fills the pending node from a selection inside the report element', async () => {
        stubCanvas()
        const mounted = mountReport()
        wrapper = mounted.wrapper
        const { inside } = page()
        mounted.store.report.pending.element = inside
        const editor = insertHighlight()
        await nextTick()

        vi.spyOn(window, 'getSelection').mockReturnValue(selectionOf(rangeOver(inside.firstChild!, 17, 22)))
        document.dispatchEvent(new MouseEvent('mouseup', { button: 0 }))
        await nextTick()

        expect(highlightOf(editor)?.attrs).toEqual({ text: 'price', display: 'price', occurrence: 1 })
        expect(mounted.store.highlightCapture).toBe(false)
    })

    it('keeps the node and capture armed when the selection is outside the element', async () => {
        stubCanvas()
        const mounted = mountReport()
        wrapper = mounted.wrapper
        const { inside, outside } = page()
        mounted.store.report.pending.element = inside
        const editor = insertHighlight()
        await nextTick()

        vi.spyOn(window, 'getSelection').mockReturnValue(selectionOf(rangeOver(outside.firstChild!, 0, 5)))
        document.dispatchEvent(new MouseEvent('mouseup', { button: 0 }))

        expect(toastAdd).toHaveBeenCalledWith({
            title: 'You can only select text inside the selected element.',
            color: 'error',
        })
        expect(highlightOf(editor)?.attrs.text).toBe('')
        expect(mounted.store.highlightCapture).toBe(true)
    })

    it('rejects a range that spans the element boundary', async () => {
        stubCanvas()
        const mounted = mountReport()
        wrapper = mounted.wrapper
        const { inside, outside } = page()
        mounted.store.report.pending.element = inside
        const editor = insertHighlight()
        await nextTick()

        const range = document.createRange()
        range.setStart(inside.firstChild!, 0)
        range.setEnd(outside.firstChild!, 5)
        vi.spyOn(window, 'getSelection').mockReturnValue(selectionOf(range))
        document.dispatchEvent(new MouseEvent('mouseup', { button: 0 }))

        expect(toastAdd).toHaveBeenCalledWith({
            title: 'You can only select text inside the selected element.',
            color: 'error',
        })
        expect(highlightOf(editor)?.attrs.text).toBe('')
        expect(mounted.store.highlightCapture).toBe(true)
    })

    it('removes the pending node on Escape without closing the composer', async () => {
        stubCanvas()
        const mounted = mountReport()
        wrapper = mounted.wrapper
        const editor = insertHighlight()
        await nextTick()

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        await nextTick()

        expect(highlightOf(editor)).toBeUndefined()
        expect(mounted.store.report.pending).not.toBeNull()
        expect(mounted.store.highlightCapture).toBe(false)
    })
})
describe('CreateReport highlight intent prefill', () => {
    it('prefills the body from a pending highlight without creating a report', async () => {
        stubCanvas()
        const store = reactive(makeStore())
        const queryClient = new QueryClient({
            defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
        })
        wrapper = mount(CreateReport, {
            global: {
                plugins: [[VueQueryPlugin, { queryClient }]],
                provide: { redline: { api: {}, config: {} }, store },
            },
        })
        await flushPromises()

        store.report.pending = {
            pin: { x: 100, y: 50 },
            element: null,
            highlight: { text: 'alpha price', display: 'alpha\nprice', occurrence: 1 },
        }
        await flushPromises()

        expect(editorProps.value?.modelValue).toBe(
            '<blockquote data-redline-highlight="alpha price" data-occurrence="1">alpha\nprice</blockquote><p></p>',
        )
        expect(editorProps.value?.onHighlightReselect).toBeTypeOf('function')
        expect(editorFocusEnd).toHaveBeenCalled()

        const editor = new Editor({ extensions: [Document, Paragraph, Text, HighlightNode], content: editorProps.value!.modelValue })
        const node = editor.state.doc.firstChild!
        expect(node.type.name).toBe('highlight')
        expect(node.attrs).toEqual({ text: 'alpha price', display: 'alpha\nprice', occurrence: 1 })
        editor.destroy()
    })
})
describe('CreateReport highlight node safeguards', () => {
    function realEditor() {
        const handler = editorProps.value!.handlers!.highlight!
        const editor = new Editor({ extensions: [Document, Paragraph, Text, HighlightNode], content: '<p></p>' })
        handler.execute(editor).run()
        return editor
    }

    function highlightCount(editor: Editor) {
        let count = 0
        editor.state.doc.descendants(node => { if (node.type.name === 'highlight') count++ })
        return count
    }

    async function submitBody(html: string) {
        const mounted = mountComposerWithMembers()
        wrapper = mounted.wrapper
        await flushPromises()
        wrapper.findComponent({ name: 'EditorStub' }).vm.$emit('update:modelValue', html)
        await nextTick()
        const submit = wrapper.findAll('button').find(button => button.text().includes('Submit'))
        await submit!.trigger('click')
        await flushPromises()
        return mounted.api
    }

    it('reuses the existing empty node instead of inserting a second placeholder', async () => {
        stubCanvas()
        wrapper = mountReport().wrapper
        const editor = realEditor()
        await nextTick()

        editorProps.value!.handlers!.highlight!.execute(editor).run()

        expect(highlightCount(editor)).toBe(1)
        editor.destroy()
    })

    it('strips an unfilled highlight node from the submitted body', async () => {
        stubCanvas()
        const api = await submitBody(
            '<p>hi</p><blockquote data-redline-highlight="" data-occurrence="0">Select text on the page to highlight</blockquote>',
        )

        const body = api.report.store.mock.calls[0][0].body as string
        expect(body).not.toContain('data-redline-highlight')
        expect(body).toContain('<p>hi</p>')
    })

    it('keeps a filled highlight node verbatim in the submitted body', async () => {
        stubCanvas()
        const html = '<p>hi</p><blockquote data-redline-highlight="price" data-occurrence="1">price</blockquote>'
        const api = await submitBody(html)

        expect(api.report.store.mock.calls[0][0].body).toBe(html)
    })

    it('disarms capture when the pending node was removed before the mouseup', async () => {
        stubCanvas()
        const mounted = mountReport()
        wrapper = mounted.wrapper
        document.body.insertAdjacentHTML('beforeend', '<p id="quote">alpha price</p>')
        const paragraph = document.getElementById('quote') as HTMLElement
        mounted.store.report.pending.element = paragraph
        const editor = realEditor()
        await nextTick()

        editor.commands.setContent('<p></p>')
        const range = document.createRange()
        range.setStart(paragraph.firstChild!, 0)
        range.setEnd(paragraph.firstChild!, 5)
        vi.spyOn(window, 'getSelection').mockReturnValue({
            isCollapsed: false,
            rangeCount: 1,
            getRangeAt: () => range,
            toString: () => range.toString(),
            anchorNode: range.startContainer,
            focusNode: range.endContainer,
        } as unknown as Selection)
        document.dispatchEvent(new MouseEvent('mouseup', { button: 0 }))
        await nextTick()

        expect(mounted.store.highlightCapture).toBe(false)
        editor.destroy()
    })

    it('keeps the node when typing right after /insert', async () => {
        stubCanvas()
        wrapper = mountReport().wrapper
        const editor = realEditor()
        await nextTick()

        editor.commands.insertContent('x')

        const content = editor.getJSON().content ?? []
        expect(content.some(node => node.type === 'highlight')).toBe(true)
        expect(JSON.stringify(content)).toContain('"text":"x"')
        editor.destroy()
    })

    it('strips the prefill trailer paragraph from the submitted body', async () => {
        stubCanvas()
        const api = await submitBody(
            '<blockquote data-redline-highlight="price" data-occurrence="1">price</blockquote><p></p>',
        )

        expect(api.report.store.mock.calls[0][0].body).toBe(
            '<blockquote data-redline-highlight="price" data-occurrence="1">price</blockquote>',
        )
    })
})
describe('CreateReport capture mode interaction', () => {
    it('disarms highlight capture (and restores the overlay) when another mode activates', async () => {
        stubCanvas()
        const store = reactive(makeStore())
        const queryClient = new QueryClient({
            defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
        })
        wrapper = mount({
            setup: () => () => h('div', [h(PinOverlay), h(CreateReport)]),
        }, {
            attachTo: document.body,
            global: {
                plugins: [[VueQueryPlugin, { queryClient }]],
                provide: { redline: { api: {}, config: {} }, store },
            },
        })
        await flushPromises()

        const editor = new Editor({ extensions: [Document, Paragraph, Text, HighlightNode], content: '<p></p>' })
        editorProps.value!.handlers!.highlight!.execute(editor).run()
        await nextTick()
        expect(store.highlightCapture).toBe(true)
        expect(wrapper.find('[data-component="pin-overlay"]').classes()).toContain('pointer-events-none')

        store.mode = 'pin'
        await nextTick()

        expect(store.highlightCapture).toBe(false)
        expect(store.mode).toBe('pin')
        expect(wrapper.find('[data-component="pin-overlay"]').classes()).toContain('pointer-events-auto')
        editor.destroy()
    })
})
describe('CreateReport highlight reselect', () => {
    function pageQuote() {
        document.body.insertAdjacentHTML('beforeend', '<p id="quote">alpha price</p>')
        return document.getElementById('quote') as HTMLElement
    }

    function selectIn(element: HTMLElement, start: number, end: number) {
        const range = document.createRange()
        range.setStart(element.firstChild!, start)
        range.setEnd(element.firstChild!, end)
        vi.spyOn(window, 'getSelection').mockReturnValue({
            isCollapsed: false,
            rangeCount: 1,
            getRangeAt: () => range,
            toString: () => range.toString(),
            anchorNode: range.startContainer,
            focusNode: range.endContainer,
        } as unknown as Selection)
        document.dispatchEvent(new MouseEvent('mouseup', { button: 0 }))
    }

    function highlightPos(editor: Editor) {
        let pos = -1
        editor.state.doc.descendants((node, at) => { if (node.type.name === 'highlight') pos = at })
        return pos
    }

    it('clears a filled node, arms capture and refills it on the next selection', async () => {
        stubCanvas()
        const mounted = mountReport()
        wrapper = mounted.wrapper
        const quote = pageQuote()
        mounted.store.report.pending.element = quote
        const editor = new Editor({ extensions: [Document, Paragraph, Text, HighlightNode], content: '<p></p>' })
        editorProps.value!.handlers!.highlight!.execute(editor).run()
        await nextTick()

        selectIn(quote, 6, 11)
        await nextTick()
        let node = editor.state.doc.nodeAt(highlightPos(editor))
        expect(node?.attrs).toMatchObject({ text: 'price', display: 'price' })

        editorProps.value!.onHighlightReselect!(editor, highlightPos(editor))
        await nextTick()
        node = editor.state.doc.nodeAt(highlightPos(editor))
        expect(node?.attrs).toMatchObject({ text: '', display: '', occurrence: 0 })
        expect(mounted.store.highlightCapture).toBe(true)

        selectIn(quote, 6, 11)
        await nextTick()
        node = editor.state.doc.nodeAt(highlightPos(editor))
        expect(node?.attrs).toMatchObject({ text: 'price', display: 'price' })
        editor.destroy()
    })

    it('arms capture for an empty node too', async () => {
        stubCanvas()
        const mounted = mountReport()
        wrapper = mounted.wrapper
        const editor = new Editor({ extensions: [Document, Paragraph, Text, HighlightNode], content: '<p></p>' })
        editorProps.value!.handlers!.highlight!.execute(editor).run()
        await nextTick()

        editorProps.value!.onHighlightReselect!(editor, highlightPos(editor))
        await nextTick()

        expect(mounted.store.highlightCapture).toBe(true)
        editor.destroy()
    })

    it('restores a filled quote when Escape cancels a reselect', async () => {
        stubCanvas()
        const mounted = mountReport()
        wrapper = mounted.wrapper
        const quote = pageQuote()
        mounted.store.report.pending.element = quote
        const editor = new Editor({ extensions: [Document, Paragraph, Text, HighlightNode], content: '<p></p>' })
        editorProps.value!.handlers!.highlight!.execute(editor).run()
        await nextTick()
        selectIn(quote, 6, 11)
        await nextTick()

        editorProps.value!.onHighlightReselect!(editor, highlightPos(editor))
        await nextTick()
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        await nextTick()

        const node = editor.state.doc.nodeAt(highlightPos(editor))
        expect(node?.attrs).toMatchObject({ text: 'price', display: 'price' })
        expect(mounted.store.highlightCapture).toBe(false)
        editor.destroy()
    })

    it('removes an empty node when Escape cancels its first capture', async () => {
        stubCanvas()
        const mounted = mountReport()
        wrapper = mounted.wrapper
        const editor = new Editor({ extensions: [Document, Paragraph, Text, HighlightNode], content: '<p></p>' })
        editorProps.value!.handlers!.highlight!.execute(editor).run()
        await nextTick()

        editorProps.value!.onHighlightReselect!(editor, highlightPos(editor))
        await nextTick()
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        await nextTick()

        expect(highlightPos(editor)).toBe(-1)
        expect(mounted.store.highlightCapture).toBe(false)
        editor.destroy()
    })
})

/**
 * The callback registered here stays in the '@/core/system' module registry
 * for the rest of the file, so this describe must stay last.
 */
describe('CreateReport system sections', () => {
    it('files browser, os and the callback section under system with no browser key', async () => {
        stubCanvas()
        registerSystemCallback(() => ({ page: { component: 'checkout' } }))
        const queryClient = new QueryClient({
            defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
        })
        const store = reactive(makeStore(['screenshots'], memberUser))
        const api = membersApi()
        wrapper = mount(CreateReport, {
            global: {
                plugins: [[VueQueryPlugin, { queryClient }]],
                provide: { redline: { api, config: {} }, store },
            },
        })
        // The composer opens on the pending change; callbacks run with the selected element now.
        store.report.pending = { pin: { x: 10, y: 10 }, element: null }
        await submitComposer(wrapper, false)

        expect(api.report.store).toHaveBeenCalledTimes(1)
        const payload = api.report.store.mock.calls[0][0] as Record<string, unknown>
        const system = payload.system as Record<string, unknown>
        expect(system.browser).toMatchObject({
            name: expect.any(String),
            viewport_width: expect.any(Number),
            viewport_height: expect.any(Number),
        })
        expect(system.browser).not.toHaveProperty('os')
        expect(system.os).toEqual({ name: expect.any(String) })
        expect(system.page).toEqual({ component: 'checkout' })
        expect(payload).not.toHaveProperty('browser')
        expect(store.report.pending).toBeNull()
    })
})