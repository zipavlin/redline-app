import { describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { Editor } from '@tiptap/vue-3'
import UEditor from '@nuxt/ui/components/Editor.vue'

/**
 * Regression guard: `UEditor`'s renderHTML keeps per-node `data-id`/`data-label` because
 * TipTap's Mention extension folds them into `mergedOptions.HTMLAttributes` before calling
 * ours. This mounts the real `UEditor` and pins the full serialized shape;
 * attribute order is part of the pin, so an upgrade that reorders is a deliberate
 * re-pin, not a test bug.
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

const ADA_ID = '6f0f9d1e-1e5c-4a4e-9f3b-2f6f1f0b1a2c'

describe('UEditor mention round-trip', () => {
    it('serializes a mention node with its full attribute set', async () => {
        const editor = await mountEditor()

        editor.commands.insertContent({ type: 'mention', attrs: { id: ADA_ID, label: 'Ada Lovelace' } })

        expect(editor.getHTML()).toBe(
            '<p><span data-type="mention" class="mention"'
            + ` data-id="${ADA_ID}" data-label="Ada Lovelace" data-mention-suggestion-char="@">`
            + '@Ada Lovelace</span></p>',
        )
    })

    it('keeps quotes and attribute-shaped label text inside the decoration attributes', async () => {
        const editor = await mountEditor()
        const label = `Ada "the Great" data-id='OTHER'`

        editor.commands.insertContent({ type: 'mention', attrs: { id: ADA_ID, label } })

        const doc = new DOMParser().parseFromString(editor.getHTML(), 'text/html')
        const mention = doc.querySelector('span[data-type="mention"]')
        if (!mention) throw new Error('serialized html has no mention span')
        expect(mention.getAttribute('data-id')).toBe(ADA_ID)
        expect(mention.getAttribute('data-label')).toBe(label)
        expect(mention.textContent).toBe(`@${label}`)
        expect([...mention.attributes].map(attribute => attribute.name)).toEqual([
            'data-type',
            'class',
            'data-id',
            'data-label',
            'data-mention-suggestion-char',
        ])
    })
})
