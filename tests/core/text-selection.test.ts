import { afterEach, describe, expect, it, vi } from 'vitest'
import { captureTextSelection, canonicalText, highlightPin, paintHighlightRanges, rangeForOccurrence, reportHighlightRanges } from '@/core/text-selection'

interface RectLike {
    left: number
    top: number
    width: number
    height: number
}

function rectOf({ left, top, width, height }: RectLike): DOMRect {
    return {
        left, top, width, height,
        right: left + width,
        bottom: top + height,
        x: left,
        y: top,
        toJSON() {},
    } as DOMRect
}

/** happy-dom has no layout, so the rects the capture reads are pinned per test node. */
function pinRect(target: object, rect: DOMRect) {
    Object.defineProperty(target, 'getBoundingClientRect', { configurable: true, value: () => rect })
}

function selectText(node: Node, start: number, end: number): Selection {
    const range = document.createRange()
    range.setStart(node, start)
    range.setEnd(node, end)
    pinRect(range, rectOf({ left: 100, top: 150, width: 120, height: 20 }))
    return {
        isCollapsed: false,
        rangeCount: 1,
        getRangeAt: () => range,
        toString: () => range.toString(),
        anchorNode: range.startContainer,
        focusNode: range.endContainer,
    } as unknown as Selection
}

function quote() {
    document.body.innerHTML = '<div><p id="quote"><span>alpha price beta price</span></p></div>'
    const paragraph = document.getElementById('quote') as HTMLElement
    pinRect(paragraph, rectOf({ left: 0, top: 100, width: 1000, height: 100 }))
    return { paragraph, text: paragraph.querySelector('span')!.firstChild! }
}

afterEach(() => {
    document.body.innerHTML = ''
    document.querySelectorAll('style[data-redline-highlight]').forEach(node => node.remove())
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('captureTextSelection', () => {
    it('captures the trimmed origin, nearest block, occurrence and element-relative pin', () => {
        const { paragraph, text } = quote()

        const capture = captureTextSelection(selectText(text, 17, 22))

        expect(capture).not.toBeNull()
        expect(capture!.origin).toBe('price')
        expect(capture!.text).toBe('price')
        expect(capture!.element).toBe(paragraph)
        expect(capture!.occurrence).toBe(1)
    })

    it('separates the display copy from the canonical match text for a multi-line selection', () => {
        document.body.innerHTML = '<p id="multi">first\nsecond third</p>'
        const paragraph = document.getElementById('multi') as HTMLElement
        pinRect(paragraph, rectOf({ left: 0, top: 100, width: 1000, height: 100 }))

        const capture = captureTextSelection(selectText(paragraph.firstChild!, 0, 12))

        expect(capture!.origin).toBe('first\nsecond')
        expect(capture!.text).toBe('first second')
        expect(capture!.occurrence).toBe(0)
        const range = rangeForOccurrence(paragraph, capture!.text, capture!.occurrence)
        expect(canonicalText(range!.toString())).toBe('first second')
    })

    it('counts the occurrence in canonical form when whitespace runs differ', () => {
        document.body.innerHTML = '<p id="spaces">one   two\none two</p>'
        const paragraph = document.getElementById('spaces') as HTMLElement
        pinRect(paragraph, rectOf({ left: 0, top: 100, width: 1000, height: 100 }))

        const capture = captureTextSelection(selectText(paragraph.firstChild!, 10, 17))

        expect(capture!.origin).toBe('one two')
        expect(capture!.text).toBe('one two')
        expect(capture!.occurrence).toBe(1)
    })

    it('ignores invisible script text for both capture and replay', () => {
        document.body.innerHTML = '<p id="vis">alpha <script>price hidden</script> price</p>'
        const paragraph = document.getElementById('vis') as HTMLElement
        pinRect(paragraph, rectOf({ left: 0, top: 100, width: 1000, height: 100 }))
        const visible = paragraph.childNodes[2] as Text

        const capture = captureTextSelection(selectText(visible, 1, 6))

        expect(capture!.origin).toBe('price')
        expect(capture!.occurrence).toBe(0)
        const range = rangeForOccurrence(paragraph, 'price', 0)!
        expect(range.toString()).toBe('price')
        expect(range.startContainer).toBe(visible)
    })

    it('uses the range text, not Selection.toString(), for a cross-block quote', () => {
        document.body.innerHTML = '<div><p id="quote"><span>alpha</span><span>beta</span></p></div>'
        const paragraph = document.getElementById('quote') as HTMLElement
        pinRect(paragraph, rectOf({ left: 0, top: 100, width: 1000, height: 100 }))
        const [first, second] = [...paragraph.querySelectorAll('span')]
        const range = document.createRange()
        range.setStart(first.firstChild!, 0)
        range.setEnd(second.firstChild!, 4)
        pinRect(range, rectOf({ left: 100, top: 150, width: 120, height: 20 }))
        /** Chrome/Edge `Selection.toString()` inserts `\n` at block boundaries. */
        const selection = {
            isCollapsed: false,
            rangeCount: 1,
            getRangeAt: () => range,
            toString: () => 'alpha\nbeta',
            anchorNode: range.startContainer,
            focusNode: range.endContainer,
        } as unknown as Selection

        const capture = captureTextSelection(selection)

        expect(capture!.origin).toBe('alphabeta')
        expect(capture!.occurrence).toBe(0)
    })

    it('ignores collapsed and whitespace-only selections', () => {
        const { text } = quote()
        const collapsed = { ...selectText(text, 6, 6), isCollapsed: true } as unknown as Selection

        expect(captureTextSelection(collapsed)).toBeNull()
        expect(captureTextSelection(selectText(text, 5, 6))).toBeNull()
    })

    it('ignores selections inside an editable element', () => {
        document.body.innerHTML = '<div contenteditable="true"><p id="editable">alpha price</p></div>'
        const paragraph = document.getElementById('editable') as HTMLElement
        pinRect(paragraph, rectOf({ left: 0, top: 0, width: 200, height: 40 }))

        expect(captureTextSelection(selectText(paragraph.firstChild!, 0, 5))).toBeNull()
    })

    it('ignores selections made inside a shadow root', () => {
        const host = document.createElement('div')
        document.body.appendChild(host)
        const shadow = host.attachShadow({ mode: 'open' })
        shadow.innerHTML = '<p>alpha price</p>'
        const paragraph = shadow.querySelector('p')!
        pinRect(paragraph, rectOf({ left: 0, top: 0, width: 200, height: 40 }))

        expect(captureTextSelection(selectText(paragraph.firstChild!, 0, 5))).toBeNull()
    })

    it('returns null when the selection has no resolvable block element', () => {
        document.body.textContent = 'plain body text'

        expect(captureTextSelection(selectText(document.body.firstChild!, 0, 5))).toBeNull()
    })
})

describe('rangeForOccurrence', () => {
    it('returns the range of the requested exact occurrence', () => {
        const { paragraph } = quote()

        const range = rangeForOccurrence(paragraph, 'price', 1)

        expect(range).not.toBeNull()
        expect(range!.toString()).toBe('price')
        const prefix = document.createRange()
        prefix.selectNodeContents(paragraph)
        prefix.setEnd(range!.startContainer, range!.startOffset)
        expect(prefix.toString()).toBe('alpha price beta ')
    })

    it('spans text nodes when the quote crosses an inline boundary', () => {
        document.body.innerHTML = '<p id="cross"><span>al</span><span>pha price</span></p>'
        const paragraph = document.getElementById('cross') as HTMLElement

        const range = rangeForOccurrence(paragraph, 'alpha', 0)

        expect(range).not.toBeNull()
        expect(range!.toString()).toBe('alpha')
    })

    it('returns null for a missing origin, an out-of-range occurrence or an empty origin', () => {
        const { paragraph } = quote()

        expect(rangeForOccurrence(paragraph, 'missing', 0)).toBeNull()
        expect(rangeForOccurrence(paragraph, 'price', 2)).toBeNull()
        expect(rangeForOccurrence(paragraph, '', 0)).toBeNull()
    })

    it('maps a canonical match across differing whitespace runs back onto a DOM range', () => {
        document.body.innerHTML = '<p id="spaces">one   two\none two</p>'
        const paragraph = document.getElementById('spaces') as HTMLElement

        const range = rangeForOccurrence(paragraph, 'one two', 1)

        expect(range).not.toBeNull()
        expect(canonicalText(range!.toString())).toBe('one two')
        const prefix = document.createRange()
        prefix.selectNodeContents(paragraph)
        prefix.setEnd(range!.startContainer, range!.startOffset)
        expect(canonicalText(prefix.toString())).toBe('one two')
    })
})

describe('paintHighlightRanges', () => {
    it('paints each name independently and never clears the other', () => {
        const registry = { set: vi.fn(), delete: vi.fn() }
        vi.stubGlobal('CSS', { highlights: registry })
        vi.stubGlobal('Highlight', class {})
        const { paragraph } = quote()
        const clearHover = paintHighlightRanges([rangeForOccurrence(paragraph, 'price', 0)!], 'redline-replay-hover')
        const clearAll = paintHighlightRanges(
            [rangeForOccurrence(paragraph, 'price', 0)!, rangeForOccurrence(paragraph, 'price', 1)!],
            'redline-replay-all',
        )

        expect(registry.set).toHaveBeenCalledWith('redline-replay-hover', expect.anything())
        expect(registry.set).toHaveBeenCalledWith('redline-replay-all', expect.anything())
        const names = [...document.head.querySelectorAll('style[data-redline-highlight]')]
            .map(style => style.getAttribute('data-redline-highlight'))
        expect(names).toEqual(['redline-replay-hover', 'redline-replay-all'])

        clearAll()
        expect(registry.delete).toHaveBeenCalledWith('redline-replay-all')
        expect(document.head.querySelector('style[data-redline-highlight="redline-replay-all"]')).toBeNull()
        expect(document.head.querySelector('style[data-redline-highlight="redline-replay-hover"]')).not.toBeNull()

        clearHover()
        expect(document.head.querySelector('style[data-redline-highlight]')).toBeNull()
    })

    it('hands every range to one Highlight instance', () => {
        const registry = { set: vi.fn(), delete: vi.fn() }
        const HighlightStub = vi.fn()
        vi.stubGlobal('CSS', { highlights: registry })
        vi.stubGlobal('Highlight', HighlightStub)
        const { paragraph } = quote()
        const ranges = [rangeForOccurrence(paragraph, 'price', 0)!, rangeForOccurrence(paragraph, 'price', 1)!]

        paintHighlightRanges(ranges, 'redline-replay-hover')

        expect(HighlightStub).toHaveBeenCalledWith(...ranges)
        expect(registry.set).toHaveBeenCalledWith('redline-replay-hover', expect.anything())
    })

    it('is a no-op without the CSS Custom Highlight API', () => {
        vi.stubGlobal('CSS', {})
        const { paragraph } = quote()
        const before = paragraph.innerHTML

        paintHighlightRanges([rangeForOccurrence(paragraph, 'price', 0)!], 'redline-replay-all')()

        expect(document.head.querySelector('style[data-redline-highlight]')).toBeNull()
        expect(paragraph.innerHTML).toBe(before)
    })
})

describe('reportHighlightRanges', () => {
    it('maps every body node in order and skips missing/out-of-range text', () => {
        const { paragraph } = quote()
        const body = [
            '<blockquote data-redline-highlight="price" data-occurrence="1">price</blockquote>',
            '<p>prose</p>',
            '<blockquote data-redline-highlight="missing" data-occurrence="0">missing</blockquote>',
            '<blockquote data-redline-highlight="alpha" data-occurrence="0">alpha</blockquote>',
        ].join('')

        const ranges = reportHighlightRanges(paragraph, body)

        expect(ranges.map(range => range.toString())).toEqual(['price', 'alpha'])
        const prefix = document.createRange()
        prefix.selectNodeContents(paragraph)
        prefix.setEnd(ranges[0].startContainer, ranges[0].startOffset)
        expect(prefix.toString()).toBe('alpha price beta ')
    })
})

describe('highlightPin', () => {
    it('puts the pin on the outer edge nearest the viewport half, vertically centred', () => {
        vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1000)
        const left = document.createElement('p')
        pinRect(left, rectOf({ left: 0, top: 100, width: 100, height: 50 }))
        const right = document.createElement('p')
        pinRect(right, rectOf({ left: 800, top: 100, width: 100, height: 50 }))

        expect(highlightPin(left)).toEqual({ x: 100, y: 50 })
        expect(highlightPin(right)).toEqual({ x: 0, y: 50 })
    })
})

