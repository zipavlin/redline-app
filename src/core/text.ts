// Text helpers. `isHtmlEmpty` is pure; `extractMentionUserIds` needs a DOM (DOMParser).

export function isHtmlEmpty(html: string): boolean {
    return html.replace(/<[^>]*>/g, '').trim().length === 0
}

/**
 * Collect the user ids referenced by mention nodes in a body
 * (`<span data-type="mention" data-id="...">@Name</span>`), order-preserving and deduped.
 */
export function extractMentionUserIds(html: string): string[] {
    if (!html) return []
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const ids: string[] = []
    for (const node of doc.querySelectorAll('[data-type="mention"]')) {
        const id = node.getAttribute('data-id')
        if (id && !ids.includes(id)) ids.push(id)
    }
    return ids
}
