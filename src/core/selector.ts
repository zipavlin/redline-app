/** DOM selector generation and resolution; reads the live DOM, so it lives in core/. */

/** Resolves a selector from getCssSelector(), including its xpath::/path::/ordinal:: prefixed forms. */
export function resolveSelector(sel: string | null | undefined, doc: Document = document): Element | null {
    if (!sel) return null
    try {
        if (sel.startsWith('xpath::')) {
            const r = doc.evaluate(sel.slice(7), doc, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null)
            return r.singleNodeValue as Element | null
        }
        if (sel.startsWith('path::')) {
            let cur: Element | undefined = doc.documentElement
            for (const idx of sel.slice(6).split(',').map(Number)) cur = cur?.children[idx]
            return cur || null
        }
        if (sel.startsWith('ordinal::')) {
            return doc.querySelectorAll('*')[+sel.slice(9)] || null
        }
        return doc.querySelector(sel)
    } catch {
        /** A stored selector can be malformed; callers treat no match as no element. */
        return null
    }
}

/**
 * Pass 1 - CSS tag:nth-of-type. Most elements stop here; nth-of-type counts only
 * same-tag siblings, matching how the index is computed.
 */
export function buildNthOfType(el: Element, doc: Document): string {
    const parts: string[] = []
    let cur: Element | null = el
    while (cur && cur !== doc.documentElement) {
        if (cur.id) {
            parts.unshift(`${cur.tagName.toLowerCase()}#${cur.id}`)
            break
        }
        let part = cur.tagName.toLowerCase()
        if (cur.parentElement) {
            const sibs = [...cur.parentElement.children].filter(s => s.tagName === cur!.tagName)
            if (sibs.length > 1) part += `:nth-of-type(${sibs.indexOf(cur) + 1})`
        }
        parts.unshift(part)
        cur = cur.parentElement
    }
    return parts.join(' > ')
}

/**
 * Pass 2 - CSS *:nth-child at every level, bypassing tag filtering entirely.
 */
export function buildNthChild(el: Element, doc: Document): string {
    const parts: string[] = []
    let cur: Element | null = el
    while (cur && cur !== doc.documentElement) {
        if (cur.id) {
            parts.unshift(`${cur.tagName.toLowerCase()}#${cur.id}`)
            break
        }
        const idx = [...cur.parentElement!.children].indexOf(cur) + 1
        parts.unshift(`*:nth-child(${idx})`)
        cur = cur.parentElement
    }
    return parts.join(' > ')
}

/**
 * Pass 3 - attribute anchor: the first attribute whose value selects only this
 * element with a single [attr="val"] rule.
 */
export function buildAttributeAnchor(el: Element, doc: Document): string | null {
    const PRIORITY = ['data-id', 'data-testid', 'data-cy', 'data-qa', 'name', 'aria-label']
    const unique = (name: string, value: string): string | null => {
        const sel = `[${name}="${CSS.escape(value)}"]`
        return doc.querySelector(sel) === el ? sel : null
    }
    for (const attr of PRIORITY) {
        const val = el.getAttribute(attr)
        if (val) {
            const s = unique(attr, val)
            if (s) return s
        }
    }
    for (const { name, value } of el.attributes) {
        if (name.startsWith('data-') && value) {
            const s = unique(name, value)
            if (s) return s
        }
    }
    return null
}

/**
 * Pass 4 - XPath *[n] absolute position, anchored to the nearest ancestor with an
 * id; returned as "xpath::<expr>" for resolveSelector().
 */
export function buildXPath(el: Element, doc: Document): string {
    const parts: string[] = []
    let cur: Element | null = el
    let anchored = false
    while (cur && cur !== doc.documentElement) {
        if (cur.id) {
            parts.unshift(`id("${cur.id}")`)
            anchored = true
            break
        }
        const idx = [...cur.parentElement!.children].indexOf(cur) + 1
        parts.unshift(`*[${idx}]`)
        cur = cur.parentElement
    }
    if (!anchored) parts.unshift('/html')
    const expr = anchored
        ? parts[0] + (parts.length > 1 ? '/' + parts.slice(1).join('/') : '')
        : parts.join('/')
    return `xpath::${expr}`
}

/**
 * Pass 5 - DOM index path: zero-based children[] steps from documentElement down
 * to el, so resolution involves no CSS or XPath engine. Returned as "path::n,n,n".
 */
export function buildIndexPath(el: Element, doc: Document): string {
    const indices: number[] = []
    let cur: Element | null = el
    while (cur && cur !== doc.documentElement) {
        indices.unshift([...cur.parentElement!.children].indexOf(cur))
        cur = cur.parentElement
    }
    return `path::${indices.join(',')}`
}

/**
 * Pass 6 - TreeWalker ordinal: last resort, always unique but sensitive to any DOM
 * mutation. Returned as "ordinal::n".
 */
export function buildOrdinal(el: Element, doc: Document): string | null {
    const idx = [...doc.querySelectorAll('*')].indexOf(el)
    return idx >= 0 ? `ordinal::${idx}` : null
}

export function getCssSelector(el: Element | null | undefined): string {
    if (!el || el === document.documentElement || el === document.body) return ''
    const doc = el.ownerDocument

    for (const build of [buildNthOfType, buildNthChild, buildAttributeAnchor, buildXPath, buildIndexPath, buildOrdinal]) {
        const sel = build(el, doc)
        if (sel && resolveSelector(sel, doc) === el) return sel
    }
    return ''
}
