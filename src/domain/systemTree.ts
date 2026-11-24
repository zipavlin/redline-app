/**
 * The text-only render tree for a report's `system` map: `browser` and `os`
 * first, then the remainder alphabetically. Content deeper than depth 5
 * renders as a stringified value, never omitted. Own enumerable keys only,
 * so inherited names such as `toString` stay inert.
 */

export interface SystemNode {
    /** Key or section name exactly as stored. */
    key: string
    label: string,
    /** Text form; omitted when the value is an object or array rendered as children. */
    value?: string
    children: SystemNode[]
}

const MAX_DEPTH = 5
const FIRST_SECTIONS = ['browser', 'os']

function textOf(value: unknown): string {
    if (value === null || value === undefined) return '-'
    if (typeof value === 'object') return JSON.stringify(value) ?? '-'
    return String(value)
}

function toNode(key: string, value: unknown, depth: number): SystemNode {
    if (depth > MAX_DEPTH) return { key, label: keyToLabel(key), value: textOf(value), children: [] }
    if (value !== null && typeof value === 'object') {
        const entries = Object.entries(value)
        if (entries.length === 0) return { key, label: keyToLabel(key), value: Array.isArray(value) ? '[]' : '{}', children: [] }
        return { key, label: keyToLabel(key), children: entries.map(([k, v]) => toNode(k, v, depth + 1)) }
    }
    return { key, label: keyToLabel(key), value: textOf(value), children: [] }
}

function keyToLabel(name: string) {
    return name
        .split(/[-_]+/)
        .filter(Boolean)
        .join(' ')
}

/** Build the section list; anything but a plain object yields none and shows the empty state. */
export function systemSections(system: unknown): SystemNode[] {
    if (system === null || typeof system !== 'object' || Array.isArray(system)) return []
    const names = Object.keys(system)
    const named = FIRST_SECTIONS.filter(name => names.includes(name))
    const rest = names.filter(name => !FIRST_SECTIONS.includes(name)).sort()
    return [...named, ...rest].map(name => toNode(name, (system as Record<string, unknown>)[name], 1))
}
