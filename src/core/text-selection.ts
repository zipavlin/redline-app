/**
 * Selection capture math for the highlight node and the CSS Custom Highlight replay paints.
 * Reads the live host DOM: resolves the nearest block that contains the whole selection, the
 * selected text, its canonical match text and 0-based occurrence inside that block. Also owns
 * the replay paints (hover + all-nodes) with per-name cleanup.
 */
import { getCssSelector } from '@/core/selector'

export interface TextSelectionCapture {
    /** Trimmed selected text as captured (line breaks preserved) - the display copy. */
    origin: string
    /** Canonical match text: whitespace runs collapsed to single spaces. */
    text: string
    /** Nearest block element containing the whole range - the replay anchor. */
    element: Element
    /** 0-based exact occurrence of `text` inside the canonical element text before the range start. */
    occurrence: number
}

/** Match form: HTML attributes cannot carry newlines, so runs of whitespace collapse. */
export function canonicalText(value: string): string {
    return value.replace(/\s+/g, ' ').trim()
}

const INLINE_TAGS = new Set([
    'a', 'abbr', 'b', 'bdi', 'bdo', 'br', 'cite', 'code', 'data', 'dfn', 'em', 'i',
    'img', 'kbd', 'label', 'mark', 'q', 's', 'samp', 'small', 'span', 'strong', 'sub',
    'sup', 'time', 'u', 'var', 'wbr',
])

const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])'
const HIGHLIGHT_STYLE_ATTRIBUTE = 'data-redline-highlight'
const SHOW_TEXT = typeof NodeFilter !== 'undefined' ? NodeFilter.SHOW_TEXT : 4
/**
 * Tailwind rose-500, the app's `primary` (`vite.config.ts:66`). Literal because a
 * host-page `::highlight()` rule cannot read the widget's shadow theme variables.
 */
const REPLAY_PAINT_NAMES = ['redline-replay-hover', 'redline-replay-all'] as const

function replayPaintCss(name: string): string {
    return `::highlight(${name}){background-color:#f43f5e;color:#fff}`
}

interface HighlightRegistryLike {
    set(name: string, highlight: unknown): void
    delete(name: string): void
}

interface HighlightConstructor {
    new (...ranges: Range[]): unknown
}

function elementOf(node: Node | null | undefined): Element | null {
    if (!node) return null
    return node instanceof Element ? node : node.parentElement
}

function isInline(el: Element): boolean {
    if (INLINE_TAGS.has(el.tagName.toLowerCase())) return true
    const display = typeof getComputedStyle === 'function' ? getComputedStyle(el).display : ''
    return display === 'inline' || display === 'contents'
}

function nearestBlock(node: Node | null): Element | null {
    let el = elementOf(node)
    while (el && isInline(el)) el = el.parentElement
    if (!el || el === document.body || el === document.documentElement) return null
    return el
}

/** Visible source text nodes: script/style content never participates in matching. */
function visibleTextNodes(root: Element): Text[] {
    const walker = document.createTreeWalker(root, SHOW_TEXT)
    const nodes: Text[] = []
    let node = walker.nextNode()
    while (node) {
        const parent = node.parentElement
        if (!parent?.closest('script, style')) nodes.push(node as Text)
        node = walker.nextNode()
    }
    return nodes
}

/** Visible text from the element start up to the range start. */
function visiblePrefixText(element: Element, range: Range): string {
    let prefix = ''
    for (const node of visibleTextNodes(element)) {
        if (node === range.startContainer) {
            prefix += node.data.slice(0, Math.min(range.startOffset, node.data.length))
            break
        }
        if (range.comparePoint(node, 0) !== -1) break
        prefix += node.data
    }
    return prefix
}

/** Counts non-overlapping canonical `text` matches in the visible text before the range start. */
function occurrenceBefore(range: Range, element: Element, text: string): number | null {
    let canonical: string
    try {
        canonical = canonicalText(visiblePrefixText(element, range))
    } catch {
        return null
    }
    let occurrence = 0
    let index = canonical.indexOf(text)
    // shortcut: non-overlapping counting - "ana" in "banana" replays the earlier match for a later overlap; upgrade if overlapping quotes matter.
    while (index !== -1) {
        occurrence++
        index = canonical.indexOf(text, index + text.length)
    }
    return occurrence
}

export function captureTextSelection(selection: Selection | null): TextSelectionCapture | null {
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null
    if (!selection.anchorNode || !selection.focusNode) return null

    const range = selection.getRangeAt(0)
    if (range.collapsed) return null

    /**
     * `Selection.toString()` inserts `\n` at block/<br> boundaries while `Range.toString()`
     * and `textContent` do not - using the range keeps `origin` a real substring of the
     * element text, so occurrence counting and replay match the same unit.
     */
    const origin = range.toString().trim()
    if (!origin) return null
    const text = canonicalText(origin)
    if (!text) return null

    // A selection made inside a shadow root (the widget itself) is not a host-page quote.
    if (selection.anchorNode.getRootNode() !== document || selection.focusNode.getRootNode() !== document) return null

    const anchor = elementOf(selection.anchorNode)
    const focus = elementOf(selection.focusNode)
    if ([anchor, focus].some(node => node?.closest(EDITABLE_SELECTOR))) return null

    const element = nearestBlock(range.commonAncestorContainer)
    if (!element || !getCssSelector(element)) return null

    const occurrence = occurrenceBefore(range, element, text)
    if (occurrence === null) return null

    return { origin, text, element, occurrence }
}

/** Start offset of the occurrence-th exact `text` in `source`, or -1. */
function occurrenceStart(source: string, text: string, occurrence: number): number {
    let from = 0
    for (let index = 0; index <= occurrence; index++) {
        const found = source.indexOf(text, from)
        if (found === -1) return -1
        if (index === occurrence) return found
        from = found + text.length
    }
    return -1
}

interface CanonicalPosition {
    node: Text
    offset: number
}

interface CanonicalTextMap {
    text: string
    /** One entry per canonical character: the source text node + offset it came from. */
    positions: CanonicalPosition[]
}

/** Canonicalises an element's visible text while keeping a canonical-index -> text-node map. */
function canonicalTextMap(root: Element): CanonicalTextMap {
    const positions: CanonicalPosition[] = []
    let text = ''
    let pendingSpace: CanonicalPosition | null = null
    for (const textNode of visibleTextNodes(root)) {
        for (let offset = 0; offset < textNode.data.length; offset++) {
            if (/\s/.test(textNode.data[offset])) {
                if (text) pendingSpace = { node: textNode, offset }
                continue
            }
            if (pendingSpace) {
                text += ' '
                positions.push(pendingSpace)
                pendingSpace = null
            }
            text += textNode.data[offset]
            positions.push({ node: textNode, offset })
        }
    }
    return { text, positions }
}

/**
 * Range over the `occurrence`-th canonical match of `text` in the element, or null when
 * the element no longer contains it (let the caller degrade quietly).
 */
export function rangeForOccurrence(element: Element, text: string, occurrence: number): Range | null {
    const match = canonicalText(text)
    if (!match || occurrence < 0) return null
    const map = canonicalTextMap(element)
    const start = occurrenceStart(map.text, match, occurrence)
    if (start === -1) return null
    const end = start + match.length
    const startPosition = map.positions[start]
    const endPosition = map.positions[end - 1]
    if (!startPosition || !endPosition) return null
    const range = document.createRange()
    try {
        range.setStart(startPosition.node, startPosition.offset)
        range.setEnd(endPosition.node, endPosition.offset + 1)
    } catch {
        return null
    }
    return range
}

/**
 * Ranges for every highlight node in a report body, mapped into the report's element.
 * Missing text / out-of-range occurrences are skipped so replay can degrade silently.
 */
export function reportHighlightRanges(element: Element, body: string | null | undefined): Range[] {
    if (!body) return []
    const template = document.createElement('template')
    template.innerHTML = body
    const ranges: Range[] = []
    for (const node of template.content.querySelectorAll('blockquote[data-redline-highlight]')) {
        const text = node.getAttribute('data-redline-highlight') || node.textContent || ''
        const parsed = Number(node.getAttribute('data-occurrence'))
        const occurrence = Number.isInteger(parsed) && parsed >= 0 ? parsed : 0
        const range = rangeForOccurrence(element, text, occurrence)
        if (range) ranges.push(range)
    }
    return ranges
}

/** Element-relative pin for a selection-resolved report: outer half edge, vertical middle. */
export function highlightPin(element: Element): { x: number; y: number } {
    const rect = element.getBoundingClientRect()
    const centerX = rect.left + rect.width / 2
    return { x: centerX < window.innerWidth / 2 ? 100 : 0, y: 50 }
}

function highlightRegistry(): HighlightRegistryLike | null {
    const css = (globalThis as { CSS?: { highlights?: HighlightRegistryLike } }).CSS
    return css?.highlights ?? null
}

function highlightConstructor(): HighlightConstructor | null {
    return (globalThis as { Highlight?: HighlightConstructor }).Highlight ?? null
}

function paintCustomHighlight(ranges: Range[], paint: { name: string; css: string }): (() => void) | null {
    const registry = highlightRegistry()
    const HighlightCtor = highlightConstructor()
    if (!registry || !HighlightCtor || ranges.length === 0) return null

    const style = document.createElement('style')
    style.setAttribute(HIGHLIGHT_STYLE_ATTRIBUTE, paint.name)
    style.textContent = paint.css

    try {
        registry.set(paint.name, new HighlightCtor(...ranges))
    } catch {
        return null
    }
    // Append only after a successful registration, so a throw never strands a style tag.
    try {
        document.head.appendChild(style)
    } catch {
        registry.delete(paint.name)
        return null
    }
    return () => {
        registry.delete(paint.name)
        document.querySelectorAll(`style[${HIGHLIGHT_STYLE_ATTRIBUTE}="${paint.name}"]`).forEach(node => node.remove())
    }
}

/**
 * Paints one or more replay ranges under a distinct highlight name so the hover paint
 * and the paint-all toggle never clear each other. Missing API -> graceful no-op.
 */
export function paintHighlightRanges(ranges: Range[], name: (typeof REPLAY_PAINT_NAMES)[number]): () => void {
    return paintCustomHighlight(ranges, { name, css: replayPaintCss(name) }) ?? (() => {})
}
