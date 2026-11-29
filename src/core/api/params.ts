/**
 * Query-grammar params, mirroring src/Http/Query/QuerySchema.php. Shape:
 * `<group>[<target>[:<operator>]]=<value>`, e.g. `filter[body:like]=text`; array
 * values produce duplicate keys via URLSearchParams.append.
 */

export type ListParams = Record<string, string | string[]>

export type SortDir = 'asc' | 'desc'

export function filterParams(target: string, value: string, operator?: string): ListParams {
    const key = operator ? `filter[${target}:${operator}]` : `filter[${target}]`
    return { [key]: value }
}

export function sortParams(column: string, dir: SortDir): ListParams {
    return { [`sort[${column}]`]: dir }
}

export function paginateParams(page: number, perPage?: number): ListParams {
    const p: ListParams = { 'paginate[page]': String(page) }
    if (perPage !== undefined) p['paginate[per_page]'] = String(perPage)
    return p
}

/** Merge param bags; a later bag overwrites an earlier one per key. */
export function mergeParams(...bags: ListParams[]): ListParams {
    return Object.assign({}, ...bags)
}

/** Produce a non-overwriting include entry; use for multiple include[] values. */
export function includeArr(targets: string[]): ListParams {
    return { 'include[]': targets }
}
