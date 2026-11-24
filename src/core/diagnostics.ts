/**
 * Runtime diagnostics capture: page failures into two bounded buffers, read out
 * as the `console` and `network` report sections. Globals are wrapped once and
 * stay wrapped; every recording path is guarded, so a capture failure warns
 * once and the observed call still runs untouched.
 */

export interface ConsoleEntry {
    timestamp: string
    message: string
}

export interface NetworkEntry {
    timestamp: string
    method: string
    url: string
    status?: number
    duration_ms?: number
    error?: 'network' | 'timeout'
}

const CONSOLE_LIMIT = 5
const NETWORK_LIMIT = 5
const MAX_TEXT = 256
const SECRET_PARAM = /(token|key|secret|password|signature)/i
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g

const consoleEntries: ConsoleEntry[] = []
const networkEntries: NetworkEntry[] = []

type XhrOpen = typeof XMLHttpRequest.prototype.open
type XhrSend = typeof XMLHttpRequest.prototype.send

let pristineError: typeof console.error | undefined
let pristineFetch: typeof fetch | undefined
let pristineOpen: XhrOpen | undefined
let pristineSend: XhrSend | undefined
/** One install attempt per page: a partial failure must never be repaired by re-wrapping our own wrappers. */
let attempted = false
let hasWarned = false
/** The single on/off switch: the gate (marker or bootstrap) is read once per page load. */
let recording = true
/** Set only around the synchronous entry of our own fetch wrapper (see redlineFetch). */
let ownCallActive = false

interface XhrInfo {
    method: string
    url: string
    started: number
    aborted: boolean
    recorded: boolean
    wired: boolean
}

const xhrMeta = new WeakMap<XMLHttpRequest, XhrInfo>()

/** Install capture on the page globals; a second call changes nothing. */
export function installCapture(): void {
    if (attempted) return
    attempted = true
    // A frozen console or prototype must not abort the widget mount: warn once
    // and leave whatever step failed unwrapped.
    guarded(() => {
        pristineError = console.error
        console.error = wrappedConsoleError
        window.addEventListener('error', onErrorEvent)
        window.addEventListener('unhandledrejection', onRejectionEvent)
        pristineFetch = globalThis.fetch.bind(globalThis)
        globalThis.fetch = wrappedFetch
        pristineOpen = XMLHttpRequest.prototype.open
        pristineSend = XMLHttpRequest.prototype.send
        XMLHttpRequest.prototype.open = wrappedXhrOpen as XhrOpen
        XMLHttpRequest.prototype.send = wrappedXhrSend as XhrSend
    })
}

/**
 * Redline's own fetch: tags the call so the wrapper never records it, then
 * delegates through the wrapped fetch, so host wrappers installed before
 * capture still see the call; wrappers installed after wrap over it and do
 * not see Redline's calls.
 */
export function redlineFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    if (!pristineFetch) return fetch(input, init)
    ownCallActive = true
    try {
        return wrappedFetch(input, init)
    } finally {
        ownCallActive = false
    }
}

/**
 * Apply the single capture gate: an off capture stays installed but inert -
 * recording stops and the buffers drop, while every wrapper keeps delegating
 * untouched. There is no uninstall; the gate is read once per page load.
 */
export function setCaptureRecording(enabled: boolean): void {
    recording = enabled
    if (!enabled) {
        consoleEntries.length = 0
        networkEntries.length = 0
    }
}

/** The `console` section: the buffered entries, newest last. */
export function buildConsoleSection(): ConsoleEntry[] {
    return [...consoleEntries]
}

/** The `network` section: the buffered entries, newest last. */
export function buildNetworkSection(): NetworkEntry[] {
    return [...networkEntries]
}

/**
 * Both diagnostics sections for the report payload, omitted while empty; a
 * failure warns once and yields no section, never a failed submit.
 */
export function buildDiagnosticsSections(): Record<string, unknown> {
    const sections: Record<string, unknown> = {}
    guarded(() => {
        const consoleSection = buildConsoleSection()
        const networkSection = buildNetworkSection()
        if (consoleSection.length > 0) sections.console = consoleSection
        if (networkSection.length > 0) sections.network = networkSection
    })
    return sections
}

function wrappedConsoleError(...args: unknown[]): void {
    const original = pristineError!
    guarded(() => pushConsole(formatConsole(args)))
    return original.apply(console, args)
}

function onErrorEvent(event: ErrorEvent): void {
    guarded(() => pushConsole(event.message || describeError(event.error)))
}

function onRejectionEvent(event: PromiseRejectionEvent): void {
    guarded(() => pushConsole(typeof event.reason === 'string' ? event.reason : describeError(event.reason)))
}

async function wrappedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const excluded = ownCallActive
    const original = pristineFetch!
    const started = Date.now()
    try {
        const response = await original.call(globalThis, input, init)
        if (!excluded && !response.ok) {
            guarded(() => pushNetwork({
                method: requestMethod(input, init),
                url: maskUrl(requestUrl(input)),
                status: response.status,
                duration_ms: Date.now() - started,
            }))
        }
        return response
    } catch (err) {
        if (!excluded) {
            // The abort and timeout name reads sit in here: a hostile getter on a
            // thrown value must not replace the host's original error.
            guarded(() => {
                if (isAbortError(err)) return
                pushNetwork({
                    method: requestMethod(input, init),
                    url: maskUrl(requestUrl(input)),
                    duration_ms: Date.now() - started,
                    error: isTimeoutError(err) ? 'timeout' : 'network',
                })
            })
        }
        throw err
    }
}

function wrappedXhrOpen(this: XMLHttpRequest, ...args: Parameters<XhrOpen>): void {
    const info = xhrMeta.get(this)
    if (info) {
        info.method = String(args[0]).toUpperCase()
        info.url = String(args[1])
    } else {
        xhrMeta.set(this, { method: String(args[0]).toUpperCase(), url: String(args[1]), started: 0, aborted: false, recorded: false, wired: false })
    }
    return pristineOpen!.apply(this, args)
}

function wrappedXhrSend(this: XMLHttpRequest, ...args: Parameters<XhrSend>): void {
    const xhr = this
    const info = xhrMeta.get(this)
    if (info) {
        info.started = Date.now()
        info.aborted = false
        info.recorded = false
        if (!info.wired) {
            wireXhrListeners(xhr, info)
            info.wired = true
        }
    }
    return pristineSend!.apply(xhr, args)
}

/** Listeners wire once per XHR so a reused object cannot keep stale per-send closures. */
function wireXhrListeners(xhr: XMLHttpRequest, info: XhrInfo): void {
    xhr.addEventListener('abort', () => { info.aborted = true })
    xhr.addEventListener('error', () => {
        if (info.aborted || info.recorded) return
        info.recorded = true
        guarded(() => recordXhr(info, { error: 'network', duration_ms: Date.now() - info.started }))
    })
    xhr.addEventListener('timeout', () => {
        if (info.aborted || info.recorded) return
        info.recorded = true
        guarded(() => recordXhr(info, { error: 'timeout', duration_ms: Date.now() - info.started }))
    })
    xhr.addEventListener('loadend', () => {
        if (info.recorded) return
        guarded(() => {
            // status reads in here: a page-defined throwing getter must not escape into the dispatch
            const status = xhr.status
            if (info.aborted || status === 0 || (status >= 200 && status < 300)) return
            info.recorded = true
            recordXhr(info, { status, duration_ms: Date.now() - info.started })
        })
    })
}

function recordXhr(info: XhrInfo, partial: Omit<NetworkEntry, 'timestamp' | 'method' | 'url'>): void {
    pushNetwork({
        method: info.method,
        url: maskUrl(info.url),
        ...partial,
    })
}

function pushConsole(message: string): void {
    if (!recording) return
    const stored = truncate(message)
    const previous = consoleEntries.findIndex((entry) => entry.message === stored)
    if (previous !== -1) consoleEntries.splice(previous, 1)
    consoleEntries.push({ timestamp: new Date().toISOString(), message: stored })
    if (consoleEntries.length > CONSOLE_LIMIT) consoleEntries.shift()
}

function pushNetwork(partial: Omit<NetworkEntry, 'timestamp'>): void {
    if (!recording) return
    const previous = networkEntries.findIndex((entry) => entry.method === partial.method && entry.url === partial.url)
    if (previous !== -1) networkEntries.splice(previous, 1)
    networkEntries.push({ timestamp: new Date().toISOString(), ...partial })
    if (networkEntries.length > NETWORK_LIMIT) networkEntries.shift()
}

function guarded(record: () => void): void {
    try {
        record()
    } catch (err) {
        warnOnce(`diagnostics capture failed and was skipped: ${describeError(err)}`)
    }
}

function warnOnce(message: string): void {
    if (hasWarned) return
    hasWarned = true
    console.warn(`[redline] ${message}`)
}

function formatConsole(args: unknown[]): string {
    // String() is deliberately unguarded here: a crafted value that throws on
    // coercion fails the whole recording inside guarded() instead of being hidden.
    // Each argument truncates before joining so a huge argument never joins at full size.
    return args.map((arg) => truncate(typeof arg === 'string' ? arg : String(arg))).join(' ')
}

/** Replace unpaired surrogates with U+FFFD, then cut to 256 code points: either hole makes JSON.stringify escape a lone surrogate and the server reject the report. */
function truncate(value: string): string {
    const clean = value.replace(LONE_SURROGATE, '\uFFFD')
    if (clean.length <= MAX_TEXT) return clean
    // The pre-slice can end mid-pair; sanitizing the slice first keeps the cut well-formed.
    return Array.from(clean.slice(0, MAX_TEXT + 1).replace(LONE_SURROGATE, '\uFFFD')).slice(0, MAX_TEXT).join('')
}

/** Mask secret-named query params, embedded userinfo and the whole fragment, then truncate to 256. */
function maskUrl(rawUrl: string): string {
    let masked: string
    try {
        const url = new URL(rawUrl, window.location.href)
        if (url.username || url.password) {
            url.username = ''
            url.password = ''
        }
        const params = [...url.searchParams]
        url.search = ''
        for (const [name, value] of params) {
            url.searchParams.append(name, SECRET_PARAM.test(name) ? '[redacted]' : value)
        }
        // A fragment can carry a secret (OAuth implicit flow) and has no diagnostic value.
        url.hash = ''
        masked = url.toString()
    } catch {
        masked = rawUrl
            .replace(/#.*$/, '')
            .replace(/([?&][^=&#]*(?:token|key|secret|password|signature)[^=&#]*=)[^&#]*/gi, '$1[redacted]')
            .replace(/(\/\/)[^/?#]*@/, '$1')
    }
    return truncate(masked)
}

function requestMethod(input: RequestInfo | URL, init?: RequestInit): string {
    return String(init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
}

function requestUrl(input: RequestInfo | URL): string {
    return typeof input === 'string' ? input : input instanceof Request ? input.url : String(input)
}

function isAbortError(err: unknown): boolean {
    return (err as { name?: string } | null)?.name === 'AbortError'
}

function isTimeoutError(err: unknown): boolean {
    return (err as { name?: string } | null)?.name === 'TimeoutError'
}

/** Stringify a thrown value without trusting it: `toString` and `message` can throw too. */
function describeError(err: unknown): string {
    try {
        return err instanceof Error ? err.message : String(err)
    } catch {
        return 'unprintable error'
    }
}
