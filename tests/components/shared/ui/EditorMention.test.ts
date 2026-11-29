import { describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { Editor } from '@tiptap/vue-3'
import UEditor from '@nuxt/ui/components/Editor.vue'

/**
 * Regression guard: `UEditor`'s renderHTML keeps per-node `data-id`/`data-label` because
 * TipTap's Mention extension folds them into `mergedOptions.HTMLAttributes` before calling
 * ours. This mounts the real `UEditor` and asserts the round-trip.
 */
async function mountEditor(): Promise<Editor> {
    let editor: Editor | undefined
    mount(UEditor, {
        attachTo: document.body,
        props: { modelValue: '' },
        slots: {
            default: (slotProps: { editor?: Editor }) => {
                editor = slotProps.editor
                return null
            },
        },
    })
    await flushPromises()
    if (!editor) throw new Error('UEditor slot did not expose an editor instance')
    return editor
}

describe('UEditor mention round-trip', () => {
    it('serializes a mention node with its data-id and data-label', async () => {
        const editor = await mountEditor()

        editor.commands.insertContent({ type: 'mention', attrs: { id: 'u1', label: 'Ada' } })

        const html = editor.getHTML()
        expect(html).toContain('data-id="u1"')
        expect(html).toContain('data-label="Ada"')
        expect(html).toContain('@Ada')
    })
})
