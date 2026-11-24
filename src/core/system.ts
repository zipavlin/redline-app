/**
 * Host-registered section callbacks: names and ownership are enforced here;
 * size, depth and count limits belong to the server sanitiser. A broken
 * callback warns and the report still files.
 */

type SystemCallback = (element: Element | null) => unknown

const OWNED_SECTIONS = new Set(['browser', 'os', 'console', 'network'])
const RESERVED_NAMES = new Set(['__proto__', 'constructor', 'prototype'])
const SECTION_NAME = /^[a-z][a-z0-9_]*$/

const callbacks: SystemCallback[] = []

/** Register a section callback; runs at every composer open in registration order. */
export function registerSystemCallback(fn: SystemCallback): void {
    callbacks.push(fn)
}

/** Create `window.Redline` when absent and install its `onSystemData`. */
export function installSystemCallbacks(): void {
    const redline = (window.Redline ??= {}) as { onSystemData?: (fn: SystemCallback) => void }
    redline.onSystemData = registerSystemCallback
}

/** The API that already announced; a page has one, so later widget mounts stay silent. */
let announcedApi: unknown

/** Fire `redline-ready` with the API on `detail` once per page, now if loaded else on `DOMContentLoaded`. */
export function announceReady(): void {
    if (window.Redline === undefined || window.Redline === announcedApi) return
    announcedApi = window.Redline
    const announce = () => {
        try {
            window.dispatchEvent(new CustomEvent('redline-ready', { detail: window.Redline }))
        } catch (err) {
            // Not every engine reports listener exceptions instead of propagating them;
            // a throw here must not leave the API half-installed.
            warn(`a redline-ready listener threw and was ignored: ${describeError(err)}`)
        }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', announce, { once: true })
    else announce()
}

/** Run every registered callback with the selected element and merge their sections. */
export function collectSystemSections(element: Element | null): Record<string, unknown> {
    const sections: Record<string, unknown> = {}
    for (const callback of callbacks) {
        try {
            // Reading the result can throw too (getters, Proxy traps, cycles);
            // a garbage callback must never stop the report filing.
            const merged = mergeCallbackSections(callback(element))
            for (const [name, value] of Object.entries(merged)) {
                if (Object.prototype.hasOwnProperty.call(sections, name)) {
                    warn(`section "${name}" was replaced by a later system callback`)
                }
                sections[name] = value
            }
        } catch (err) {
            warn(`system callback threw and was ignored: ${describeError(err)}`)
            continue
        }
    }
    return sections
}

/** Validate one callback's sections into a fresh record, so a throw leaves none of them merged. */
function mergeCallbackSections(returned: unknown): Record<string, unknown> {
    const merged: Record<string, unknown> = {}
    if (typeof returned !== 'object' || returned === null || Array.isArray(returned)) {
        warn('system callback returned a non-object and was ignored')
        return merged
    }
    for (const [name, value] of Object.entries(returned as Record<string, unknown>)) {
        if (!isValidName(name)) {
            warn(`dropped section "${name}" from a system callback: the name must match ^[a-z][a-z0-9_]*$ and not be reserved`)
        } else if (OWNED_SECTIONS.has(name)) {
            warn(`dropped section "${name}" from a system callback: "${name}" is owned by the widget`)
        } else {
            merged[name] = copyValue(value, name)
        }
    }
    return merged
}

function isValidName(name: string): boolean {
    return SECTION_NAME.test(name) && !RESERVED_NAMES.has(name)
}

/** Stringify a thrown value without trusting it: `toString` and `message` can throw too. */
function describeError(err: unknown): string {
    try {
        return err instanceof Error ? err.message : String(err)
    } catch {
        return 'unprintable error'
    }
}

/** Deep-copy a section value, dropping invalid names and non-JSON values at any depth. */
function copyValue(value: unknown, path: string): unknown {
    if (value === undefined || typeof value === 'bigint' || typeof value === 'function' || typeof value === 'symbol') {
        warn(`dropped value at "${path}": a JSON value cannot be ${value === undefined ? 'undefined' : typeof value}`)
        return undefined
    }
    if (Array.isArray(value)) return value.map((entry, index) => copyValue(entry, `${path}[${index}]`))
    if (typeof value !== 'object' || value === null) return value
    const copy: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value)) {
        // The name check also drops a member `toJSON` by its uppercase letters, so
        // the rebuilt copy carries none for JSON.stringify to call.
        if (!isValidName(key)) {
            warn(`dropped key "${key}" in "${path}": the name must match ^[a-z][a-z0-9_]*$ and not be reserved`)
            continue
        }
        copy[key] = copyValue(entry, `${path}.${key}`)
    }
    return copy
}

function warn(message: string): void {
    console.warn(`[redline] ${message}`)
}
