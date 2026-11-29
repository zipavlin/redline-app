import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const { capturedEditorProps, mentionMenuProps, suggestionMenuProps, capturedExtensions } = vi.hoisted(() => ({
    capturedEditorProps: {
        value: undefined as { handlePaste?: (view: unknown, event: unknown) => boolean } | undefined,
    },
    mentionMenuProps: {
        value: undefined as { items?: unknown[] } | undefined,
    },
    suggestionMenuProps: {
        value: undefined as { items?: unknown[] } | undefined,
    },
    capturedExtensions: {
        value: undefined as { name?: string; options?: { reselect?: boolean } }[] | undefined,
    },
}))

/**
 * The auto-imported Nuxt UI editor components resolve to their real SFCs (unplugin),
 * so they are module-mocked instead of name-stubbed. The glue under test is the
 * shared Editor.vue itself: UEditor only needs to capture the :editor-props object
 * (no real TipTap mount), and the suggestion menu / toolbar stubs keep the render tree minimal.
 */
vi.mock('@nuxt/ui/components/Editor.vue', () => ({
    default: {
        name: 'UEditorStub',
        props: ['editorProps', 'extensions'],
        setup(props: { editorProps: { handlePaste?: (view: unknown, event: unknown) => boolean }; extensions: { name?: string; options?: { reselect?: boolean } }[] }) {
            capturedEditorProps.value = props.editorProps
            capturedExtensions.value = props.extensions
        },
        template: '<div class="ueditor-stub"><slot :editor="{}" :handlers="{}" /></div>',
    },
}))
vi.mock('@nuxt/ui/components/EditorSuggestionMenu.vue', () => ({
    default: {
        name: 'UEditorSuggestionMenuStub',
        props: ['items'],
        setup(props: { items?: unknown[] }) {
            suggestionMenuProps.value = props
        },
        template: '<div class="ueditor-suggestion-menu-stub" />',
    },
}))
vi.mock('@nuxt/ui/components/EditorMentionMenu.vue', () => ({
    default: {
        name: 'UEditorMentionMenuStub',
        props: ['editor', 'items', 'ignoreFilter', 'limit', 'appendTo', 'pluginKey'],
        emits: ['update:searchTerm'],
        setup(props: { items?: unknown[] }) {
            mentionMenuProps.value = props
        },
        template: '<div class="ueditor-mention-menu-stub" />',
    },
}))
vi.mock('@nuxt/ui/components/EditorToolbar.vue', () => ({
    default: { name: 'UEditorToolbarStub', template: '<div class="ueditor-toolbar-stub" />' },
}))

import Editor from '@/components/shared/ui/Editor.vue'

function imagePasteEvent(): { clipboardData: { items: DataTransferItem[] } } {
    const file = new File(['png-bytes'], 'shot.png', { type: 'image/png' })
    return {
        clipboardData: {
            items: [{
                kind: 'file',
                type: 'image/png',
                getAsFile: () => file,
            } as DataTransferItem],
        },
    }
}

function textPasteEvent(): { clipboardData: { items: DataTransferItem[] } } {
    return {
        clipboardData: {
            items: [{
                kind: 'string',
                type: 'text/plain',
                getAsFile: () => null,
            } as DataTransferItem],
        },
    }
}

function paste(event: { clipboardData: { items: DataTransferItem[] } }): boolean {
    const handlePaste = capturedEditorProps.value!.handlePaste!
    return handlePaste({} as never, event as never)
}

interface EditorUser {
    id: string
    name: string
    email: string
    role: string
}

/**
 * The real Editor now resolves the store + mention-search api, so every mount
 * provides both (the api returns no users - the menu is never opened here).
 */
function mountEditor(options: { props?: Record<string, unknown>; user?: EditorUser | null; users?: EditorUser[] } = {}) {
    return mount(Editor, {
        props: options.props,
        global: {
            provide: {
                redline: {
                    api: {
                        user: {
                            index: vi.fn().mockResolvedValue({ ok: true, status: 200, data: { data: options.users ?? [] } }),
                        },
                    },
                    config: {},
                },
                store: {
                    auth: { user: options.user ?? null, callback: null, authView: 'login' },
                    activateSession: () => {},
                },
            },
        },
    })
}

const reporter: EditorUser = { id: 'u1', name: 'Ada', email: 'ada@example.com', role: 'reporter' }
const guest: EditorUser = { id: 'u2', name: 'Gus', email: 'gus@example.com', role: 'guest' }

describe('Editor clipboard-image paste glue', () => {
    it('falls through (returns false) for an image paste when no handleImagePaste prop is set', () => {
        mountEditor()

        expect(paste(imagePasteEvent())).toBe(false)
    })

    it('returns true when the handler accepts the paste', () => {
        const handler = vi.fn(() => undefined)
        mountEditor({ props: { handleImagePaste: handler } })

        expect(paste(imagePasteEvent())).toBe(true)
        expect(handler).toHaveBeenCalledWith(expect.any(File))
    })

    it('returns false when the handler explicitly rejects the paste', () => {
        const handler = vi.fn(() => false)
        mountEditor({ props: { handleImagePaste: handler } })

        expect(paste(imagePasteEvent())).toBe(false)
        expect(handler).toHaveBeenCalledTimes(1)
    })

    it('falls through (returns false) for a text-only paste even with a handler set', () => {
        const handler = vi.fn()
        mountEditor({ props: { handleImagePaste: handler } })

        expect(paste(textPasteEvent())).toBe(false)
        expect(handler).not.toHaveBeenCalled()
    })
})

describe('Editor mention menu', () => {
    beforeEach(() => {
        mentionMenuProps.value = undefined
    })

    it('renders the mention menu for an authenticated user', () => {
        const wrapper = mountEditor({ user: reporter })

        expect(wrapper.find('.ueditor-mention-menu-stub').exists()).toBe(true)
    })

    it('does not render the mention menu for a guest or a signed-out visitor', () => {
        expect(mountEditor({ user: guest }).find('.ueditor-mention-menu-stub').exists()).toBe(false)
        expect(mountEditor().find('.ueditor-mention-menu-stub').exists()).toBe(false)
    })

    it('does not render the mention menu when the mention prop is disabled', () => {
        const wrapper = mountEditor({ props: { mention: false }, user: reporter })

        expect(wrapper.find('.ueditor-mention-menu-stub').exists()).toBe(false)
    })

    it('preloads bare-@ candidates for an authenticated user', async () => {
        mountEditor({ user: reporter, users: [reporter] })
        await flushPromises()

        expect(mentionMenuProps.value?.items).toEqual([
            { id: 'u1', label: 'Ada', avatar: { alt: 'Ada' } },
        ])
    })

    it('does not preload candidates for a guest or a signed-out visitor', async () => {
        mountEditor({ user: guest })
        await flushPromises()

        expect(mentionMenuProps.value).toBeUndefined()

        mountEditor()
        await flushPromises()

        expect(mentionMenuProps.value).toBeUndefined()
    })

    it('serves a typed search term into the menu items', async () => {
        const wrapper = mountEditor({ user: reporter, users: [reporter] })
        await flushPromises()

        wrapper.findComponent({ name: 'UEditorMentionMenuStub' }).vm.$emit('update:searchTerm', 'ada')
        await new Promise((resolve) => setTimeout(resolve, 300))

        expect(mentionMenuProps.value?.items).toEqual([
            { id: 'u1', label: 'Ada', avatar: { alt: 'Ada' } },
        ])
    })
})

describe('Editor highlight suggestion gating', () => {
    function suggestionKinds(): string[] {
        const groups = (suggestionMenuProps.value?.items ?? []) as { kind?: string }[][]
        return groups.flat().map(item => item.kind).filter((kind): kind is string => !!kind)
    }

    it('omits the highlight item for composers without a handler', () => {
        mountEditor()

        expect(suggestionKinds()).not.toContain('highlight')
    })

    it('keeps the highlight item when the composer supplies its handler', () => {
        mountEditor({
            props: {
                handlers: {
                    highlight: {
                        canExecute: () => true,
                        isActive: () => false,
                        execute: () => ({ run: () => {} }),
                    },
                },
            },
        })

        expect(suggestionKinds()).toContain('highlight')
    })
})
describe('Editor highlight reselect gating', () => {
    function highlightExtension() {
        return capturedExtensions.value?.find(extension => extension.name === 'highlight')
    }

    it('configures the highlight extension with reselect off by default', () => {
        mountEditor()

        expect(highlightExtension()?.options?.reselect).toBe(false)
    })

    it('enables reselect when the composer passes its handler', () => {
        mountEditor({ props: { onHighlightReselect: () => {} } })

        expect(highlightExtension()?.options?.reselect).toBe(true)
    })
})