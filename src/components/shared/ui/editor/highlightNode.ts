import { Node } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { VueNodeViewRenderer } from '@tiptap/vue-3'
import { canonicalText } from '@/core/text-selection'
import HighlightNodeView from '@/components/shared/ui/editor/HighlightNodeView.vue'

/**
 * Quoted page text as an atom node. `text` is the matching truth (the exact page text),
 * `occurrence` disambiguates repeats inside the report's element. It serializes to the
 * allowlisted wire form so the body round-trips without a separate `data` column.
 */
export const HighlightNode = Node.create({
    name: 'highlight',
    group: 'block',
    atom: true,
    selectable: true,
    priority: 200,

    addOptions() {
        // Per-editor opt-in: only the create-report composer can arm capture for reselect.
        return { reselect: false }
    },

    addAttributes() {
        return {
            text: { default: '' },
            display: { default: '' },
            occurrence: { default: 0 },
        }
    },

    parseHTML() {
        return [
            {
                tag: 'blockquote[data-redline-highlight]',
                getAttrs: element => {
                    const el = element as HTMLElement
                    const attribute = el.getAttribute('data-redline-highlight') ?? ''
                    const content = el.textContent ?? ''
                    const occurrence = Number(el.getAttribute('data-occurrence'))
                    return {
                        text: attribute || canonicalText(content),
                        display: content || attribute,
                        occurrence: Number.isInteger(occurrence) && occurrence >= 0 ? occurrence : 0,
                    }
                },
            },
        ]
    },

    renderHTML({ node }) {
        return [
            'blockquote',
            {
                'data-redline-highlight': node.attrs.text,
                'data-occurrence': String(node.attrs.occurrence ?? 0),
            },
            node.attrs.display || node.attrs.text,
        ]
    },

    addNodeView() {
        return VueNodeViewRenderer(HighlightNodeView)
    },
})

/** Position of the last still-empty highlight node (the node awaiting a page selection). */
export function findEmptyHighlight(doc: PMNode): number | null {
    let found: number | null = null
    doc.descendants((node, pos) => {
        if (node.type.name === 'highlight' && !node.attrs.text) found = pos
    })
    return found
}

function escapeAttribute(value: string): string {
    return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeText(value: string): string {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Wire-form HTML for a filled highlight node (used to prefill a composer body). */
export function highlightNodeHTML(text: string, display: string, occurrence: number): string {
    const index = Number.isInteger(occurrence) && occurrence >= 0 ? occurrence : 0
    const attribute = escapeAttribute(canonicalText(text))
    const content = escapeText(display || text)
    return `<blockquote data-redline-highlight="${attribute}" data-occurrence="${index}">${content}</blockquote>`
}
