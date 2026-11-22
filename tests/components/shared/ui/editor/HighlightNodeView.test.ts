import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { Editor, EditorContent } from '@tiptap/vue-3'
import { NodeSelection } from '@tiptap/pm/state'
import Document from '@tiptap/extension-document'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'

vi.mock('@nuxt/ui/components/Button.vue', () => ({
    default: {
        name: 'UButtonStub',
        props: ['icon', 'size', 'color', 'variant', 'ariaLabel'],
        emits: ['click'],
        template: '<button class="u-button-stub" :aria-label="ariaLabel" @click="$emit(\'click\', $event)" />',
    },
}))

import { HighlightNode } from '@/components/shared/ui/editor/highlightNode'

let editor: Editor | undefined
let wrapper: VueWrapper | undefined

/** EditorContent sets editor.contentComponent, which VueNodeViewRenderer requires. */
function mountThroughEditor(content: string, reselect = false) {
    editor = new Editor({
        extensions: [Document, Paragraph, Text, HighlightNode.configure({ reselect })],
        content,
    })
    const Host = defineComponent({ setup: () => () => h(EditorContent, { editor: editor! }) })
    wrapper = mount(Host, { attachTo: document.body })
    return wrapper.element as HTMLElement
}

async function settle() {
    await nextTick()
    await flushPromises()
    await nextTick()
}

afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
    editor?.destroy()
    editor = undefined
    document.body.innerHTML = ''
})

describe('HighlightNodeView (real editor)', () => {
    it('renders the awaiting-selection placeholder through the NodeView wrapper', async () => {
        const host = mountThroughEditor('<blockquote data-redline-highlight="" data-occurrence="0"></blockquote>')
        await settle()

        const node = host.querySelector('[data-component="highlight-node"]')
        expect(node).not.toBeNull()
        expect(node!.textContent).toContain('Select text on the page to highlight')
        expect(node!.className).toContain('border-primary')
    })

    it('renders the quoted display text for a filled node', async () => {
        const host = mountThroughEditor('<blockquote data-redline-highlight="alpha price" data-occurrence="0">alpha\nprice</blockquote>')
        await settle()

        const node = host.querySelector('[data-component="highlight-node"]')
        expect(node).not.toBeNull()
        expect(node!.textContent).toContain('alpha\nprice')
    })

    it('removes the node from the document when X is clicked, without throwing', async () => {
        const host = mountThroughEditor('<blockquote data-redline-highlight="alpha" data-occurrence="0">alpha</blockquote>')
        await settle()

        expect(host.querySelector('[aria-label="Select text again"]')).toBeNull()
        const button = host.querySelector('[aria-label="Remove highlight"]') as HTMLElement | null
        expect(button).not.toBeNull()
        button!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
        await settle()

        expect(JSON.stringify(editor!.getJSON())).not.toContain('"highlight"')
        expect(editor!.getJSON().content?.map(node => node.type)).toEqual(['paragraph'])
    })

    it('renders the reselect button only when the extension opts in', async () => {
        const off = mountThroughEditor('<blockquote data-redline-highlight="alpha" data-occurrence="0">alpha</blockquote>')
        await settle()
        expect(off.querySelector('[aria-label="Select text again"]')).toBeNull()
        expect(off.querySelector('[aria-label="Remove highlight"]')).not.toBeNull()

        wrapper?.unmount()
        editor?.destroy()
        document.body.innerHTML = ''

        const on = mountThroughEditor('<blockquote data-redline-highlight="alpha" data-occurrence="0">alpha</blockquote>', true)
        await settle()
        expect(on.querySelector('[aria-label="Select text again"]')).not.toBeNull()
        expect(on.querySelector('[aria-label="Remove highlight"]')).not.toBeNull()
    })

    it('places the reselect button before X and emits a reselect event with its position', async () => {
        const host = mountThroughEditor('<blockquote data-redline-highlight="alpha" data-occurrence="0">alpha</blockquote>', true)
        await settle()
        const reselect = vi.fn()
        editor!.on('highlight:reselect', reselect)

        const labels = [...host.querySelectorAll('button')].map(button => button.getAttribute('aria-label'))
        expect(labels).toEqual(['Select text again', 'Remove highlight'])

        ;(host.querySelector('[aria-label="Select text again"]') as HTMLElement)
            .dispatchEvent(new MouseEvent('click', { bubbles: true }))

        expect(reselect).toHaveBeenCalledTimes(1)
        expect(reselect.mock.calls[0][0].pos).toBe(0)
    })

    it('does not create a text selection over an inserted node', async () => {
        const host = mountThroughEditor('<p>hello</p>')
        editor!.commands.focus('end')
        editor!.chain().focus().insertContent({ type: 'highlight', attrs: { text: '', display: '', occurrence: 0 } }).run()
        const selection = editor!.state.selection
        if (selection instanceof NodeSelection) {
            editor!.commands.setTextSelection(Math.min(selection.to + 1, editor!.state.doc.content.size))
        }
        await settle()

        const node = host.querySelector('[data-component="highlight-node"]')
        expect(node).not.toBeNull()
        expect(node!.getAttribute('contenteditable')).toBe('false')
        expect(node!.querySelector('p')!.className).toContain('select-none')
        expect(window.getSelection()?.toString() ?? '').not.toContain('Select text on the page')
    })
})
