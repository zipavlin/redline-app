import { describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Document from '@tiptap/extension-document'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'
import { HighlightNode, findEmptyHighlight, highlightNodeHTML } from '@/components/shared/ui/editor/highlightNode'
import { canonicalText, reportHighlightRanges } from '@/core/text-selection'

function makeEditor(content = '<p></p>') {
    return new Editor({
        extensions: [Document, Paragraph, Text, HighlightNode],
        content,
    })
}

/** The real composer schema: Nuxt UI's StarterKit plus our node. */
function makeAppSchemaEditor(content = '<p></p>') {
    return new Editor({
        extensions: [StarterKit.configure(), HighlightNode],
        content,
    })
}

describe('HighlightNode', () => {
    it('serializes canonical text in the attribute and the original display text as content', () => {
        const editor = makeEditor()
        editor.commands.setContent({
            type: 'doc',
            content: [{ type: 'highlight', attrs: { text: 'alpha price', display: 'alpha\nprice', occurrence: 2 } }],
        })

        expect(editor.getHTML()).toBe(
            '<blockquote data-redline-highlight="alpha price" data-occurrence="2">alpha\nprice</blockquote>',
        )
        editor.destroy()
    })

    it('parses the attribute into text and the content into display', () => {
        const editor = makeEditor('<blockquote data-redline-highlight="page text" data-occurrence="1">page\ntext</blockquote>')
        const node = editor.state.doc.firstChild!

        expect(node.type.name).toBe('highlight')
        expect(node.attrs).toEqual({ text: 'page text', display: 'page\ntext', occurrence: 1 })
        expect(editor.getHTML()).toBe(
            '<blockquote data-redline-highlight="page text" data-occurrence="1">page\ntext</blockquote>',
        )
        editor.destroy()
    })

    it('falls back to the display content for a valueless flag', () => {
        const editor = makeEditor('<blockquote data-redline-highlight="" data-occurrence="1">page\ntext</blockquote>')
        const node = editor.state.doc.firstChild!

        expect(node.attrs).toEqual({ text: 'page text', display: 'page\ntext', occurrence: 1 })
        editor.destroy()
    })

    it('defaults a missing or invalid occurrence to 0', () => {
        const editor = makeEditor('<blockquote data-redline-highlight="quoted">quoted</blockquote>')
        const node = editor.state.doc.firstChild!

        expect(node.attrs).toEqual({ text: 'quoted', display: 'quoted', occurrence: 0 })
        editor.destroy()
    })

    it('finds the last still-empty highlight node', () => {
        const editor = makeEditor()
        editor.commands.setContent({
            type: 'doc',
            content: [
                { type: 'highlight', attrs: { text: 'filled', display: 'filled', occurrence: 0 } },
                { type: 'highlight', attrs: { text: '', display: '', occurrence: 0 } },
            ],
        })

        const pos = findEmptyHighlight(editor.state.doc)
        const node = pos === null ? null : editor.state.doc.nodeAt(pos)

        expect(node?.type.name).toBe('highlight')
        expect(node?.attrs.text).toBe('')
        editor.destroy()
    })

    it('builds the exact wire-form HTML for composer prefills', () => {
        expect(highlightNodeHTML('alpha "quoted" <b>text</b>', 'alpha\n"quoted"\n<b>text</b>', 3)).toBe(
            '<blockquote data-redline-highlight="alpha &quot;quoted&quot; &lt;b&gt;text&lt;/b&gt;" data-occurrence="3">alpha\n"quoted"\n&lt;b&gt;text&lt;/b&gt;</blockquote>',
        )
    })

    it('round-trips hostile text through the wire form', () => {
        const display = 'say "hi" <script>alert(1)</script> and\nsecond line'
        const editor = makeEditor()
        editor.commands.setContent({
            type: 'doc',
            content: [{ type: 'highlight', attrs: { text: canonicalText(display), display, occurrence: 4 } }],
        })
        const html = editor.getHTML()

        expect(html).toContain('&quot;hi&quot;')
        expect(html).toContain('&lt;script&gt;')
        expect(html).toContain('data-redline-highlight="say &quot;hi&quot; <script>alert(1)</script> and second line"')

        const reparsed = makeEditor()
        reparsed.commands.setContent(html)
        const node = reparsed.state.doc.firstChild!

        expect(node.attrs).toEqual({ text: canonicalText(display), display, occurrence: 4 })
        expect(reparsed.getHTML()).toContain('&lt;script&gt;')
        editor.destroy()
        reparsed.destroy()
    })

    it('wins the parse against the real composer schema (StarterKit plus HighlightNode)', () => {
        const parsed = makeAppSchemaEditor('<blockquote data-redline-highlight="alpha" data-occurrence="0">alpha</blockquote>')

        expect(parsed.state.doc.firstChild!.type.name).toBe('highlight')
        expect(parsed.state.doc.firstChild!.attrs).toEqual({ text: 'alpha', display: 'alpha', occurrence: 0 })
        expect(parsed.getHTML()).toBe('<blockquote data-redline-highlight="alpha" data-occurrence="0">alpha</blockquote>')
        parsed.destroy()
    })

    it('inserts the atom node at a text cursor in the real schema', () => {
        const editor = makeAppSchemaEditor('<p>hello</p>')
        editor.commands.focus('end')

        editor.chain().focus().insertContent({ type: 'highlight', attrs: { text: 'alpha', display: 'alpha', occurrence: 0 } }).run()

        const content = editor.getJSON().content ?? []
        expect(content.map(node => node.type)).toEqual(['paragraph', 'highlight', 'paragraph'])
        expect(content[1].attrs).toEqual({ text: 'alpha', display: 'alpha', occurrence: 0 })
        editor.destroy()
    })

    it('stored output replays against the page element', () => {
        const editor = makeEditor()
        editor.commands.setContent({
            type: 'doc',
            content: [{ type: 'highlight', attrs: { text: 'alpha price', display: 'alpha\nprice', occurrence: 0 } }],
        })
        const stored = editor.getHTML()
        document.body.innerHTML = '<p id="page">alpha price beta</p>'
        const page = document.getElementById('page') as HTMLElement

        const ranges = reportHighlightRanges(page, stored)

        expect(ranges).toHaveLength(1)
        expect(ranges[0].toString()).toBe('alpha price')
        editor.destroy()
        document.body.innerHTML = ''
    })

    it('keeps a prefilled node when the user types after it', () => {
        const editor = makeAppSchemaEditor(
            '<blockquote data-redline-highlight="alpha" data-occurrence="0">alpha</blockquote><p></p>',
        )
        editor.chain().focus('end').run()

        editor.commands.insertContent('x')

        const content = editor.getJSON().content ?? []
        expect(content[0]).toMatchObject({
            type: 'highlight',
            attrs: { text: 'alpha', display: 'alpha', occurrence: 0 },
        })
        expect(content[1]).toMatchObject({ type: 'paragraph' })
        expect(JSON.stringify(content[1])).toContain('"text":"x"')
        editor.destroy()
    })

    it('parses a legacy plain blockquote as a blockquote, not a highlight', () => {
        const legacy = '<blockquote><p>legacy quote</p></blockquote>'
        const editor = makeAppSchemaEditor(legacy)

        expect(editor.state.doc.firstChild!.type.name).toBe('blockquote')
        expect(editor.getHTML()).toBe(legacy)
        editor.destroy()
    })
})
