import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import type * as DiagnosticsModule from '@/core/diagnostics'

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g

/** Install touches page globals and the buffers are module state, so each test imports a fresh module. */
let diagnostics: typeof DiagnosticsModule
let warnSpy: MockInstance
let fetchMock: ReturnType<typeof vi.fn>
let originalFetch: typeof fetch
let originalOpen: typeof XMLHttpRequest.prototype.open
let originalSend: typeof XMLHttpRequest.prototype.send

function resolveWith(status: number): Promise<Response> {
    return Promise.resolve(new Response('{}', { status }))
}

function rejectWith(name: string): Promise<Response> {
    return Promise.reject(new DOMException(name, name))
}

beforeEach(async () => {
    vi.resetModules()
    diagnostics = await import('@/core/diagnostics')
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    originalFetch = globalThis.fetch
    originalOpen = XMLHttpRequest.prototype.open
    originalSend = XMLHttpRequest.prototype.send
    fetchMock = vi.fn()
    globalThis.fetch = fetchMock as unknown as typeof fetch
})

afterEach(() => {
    warnSpy.mockRestore()
    globalThis.fetch = originalFetch
    XMLHttpRequest.prototype.open = originalOpen
    XMLHttpRequest.prototype.send = originalSend
    vi.restoreAllMocks()
})

function install(): MockInstance {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    diagnostics.installCapture()
    return errorSpy
}

describe('console buffer', () => {
    it('console.error and uncaught errors land newest-last and the oldest drops at 5', () => {
        const errorSpy = install()

        for (let i = 0; i < 6; i++) console.error(`error-${i}`)
        window.dispatchEvent(new ErrorEvent('error', { message: 'uncaught' }))

        const section = diagnostics.buildConsoleSection()
        expect(section).toHaveLength(5)
        expect(section[0].message).toBe('error-2')
        expect(section[3].message).toBe('error-5')
        expect(section[4].message).toBe('uncaught')
        expect(section.every((entry) => /^\d{4}-\d{2}-\d{2}T.+Z$/.test(entry.timestamp))).toBe(true)
        expect(errorSpy).toHaveBeenCalledTimes(6)
    })

    it('a repeated message replaces the earlier entry instead of growing the buffer', () => {
        install()

        console.error('first')
        console.error('second')
        console.error('first')

        expect(diagnostics.buildConsoleSection().map((entry) => entry.message)).toEqual(['second', 'first'])
    })

    it('unhandled rejections share the same buffer', () => {
        install()

        const rejection = new Event('unhandledrejection') as PromiseRejectionEvent
        Object.defineProperty(rejection, 'reason', { value: new Error('rejected') })
        window.dispatchEvent(rejection)

        expect(diagnostics.buildConsoleSection().map((entry) => entry.message)).toEqual(['rejected'])
    })

    it('a 10 KB message truncates to 256 characters', () => {
        install()

        console.error('x'.repeat(10_240))

        expect(diagnostics.buildConsoleSection()[0].message).toHaveLength(256)
    })

    it('a value that throws when stringified warns once and the call still runs', () => {
        const errorSpy = install()

        console.error({ toString() { throw new Error('hostile') } }, 'after')

        expect(warnSpy).toHaveBeenCalledTimes(1)
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[redline]'))
        expect(errorSpy).toHaveBeenCalledTimes(1)
        expect(diagnostics.buildConsoleSection()).toHaveLength(0)
    })
})

describe('network buffer', () => {
    it('a non-2xx response is recorded with method, url, status and duration', async () => {
        install()
        fetchMock.mockImplementation(() => resolveWith(500))

        await window.fetch('https://host.test/api', { method: 'POST' })

        const [entry] = diagnostics.buildNetworkSection()
        expect(entry).toMatchObject({ method: 'POST', url: 'https://host.test/api', status: 500 })
        expect(entry.duration_ms).toBeGreaterThanOrEqual(0)
        expect(entry.error).toBeUndefined()
    })

    it('a network error records error "network"', async () => {
        install()
        fetchMock.mockImplementation(() => rejectWith('TypeError'))

        await expect(window.fetch('https://host.test/api')).rejects.toThrow()

        expect(diagnostics.buildNetworkSection()[0].error).toBe('network')
    })

    it('a TimeoutError records error "timeout"', async () => {
        install()
        fetchMock.mockImplementation(() => rejectWith('TimeoutError'))

        await expect(window.fetch('https://host.test/api')).rejects.toThrow()

        expect(diagnostics.buildNetworkSection()[0].error).toBe('timeout')
    })

    it('a host AbortError is never recorded', async () => {
        install()
        fetchMock.mockImplementation(() => rejectWith('AbortError'))

        await expect(window.fetch('https://host.test/api')).rejects.toThrow()

        expect(diagnostics.buildNetworkSection()).toHaveLength(0)
    })

    it('the tagged own fetch is never recorded', async () => {
        install()
        fetchMock.mockImplementation(() => resolveWith(500))

        const response = await diagnostics.redlineFetch('https://host.test/api')
        expect(response.status).toBe(500)
        expect(diagnostics.buildNetworkSection()).toHaveLength(0)
    })

    it('a secret-named query param and embedded userinfo are masked before truncation', async () => {
        install()
        fetchMock.mockImplementation(() => resolveWith(404))

        await window.fetch('https://user:pass@host.test/api?api_token=abc123&session_key=xyz&q=ok')

        const [entry] = diagnostics.buildNetworkSection()
        expect(entry.url).toBe('https://host.test/api?api_token=%5Bredacted%5D&session_key=%5Bredacted%5D&q=ok')
        expect(entry.url).not.toContain('pass@')
        expect(entry.url).not.toContain('abc123')
    })

    it('a 10 KB URL truncates to 256 characters after masking', async () => {
        install()
        fetchMock.mockImplementation(() => resolveWith(500))

        await window.fetch(`https://host.test/${'y'.repeat(10_240)}?token=abc`)

        expect(diagnostics.buildNetworkSection()[0].url).toHaveLength(256)
        expect(diagnostics.buildNetworkSection()[0].url).not.toContain('abc')
    })

    it('a 2xx response is never recorded', async () => {
        install()
        fetchMock.mockImplementation(() => resolveWith(200))

        await window.fetch('https://host.test/api')

        expect(diagnostics.buildNetworkSection()).toHaveLength(0)
    })

    it('a repeated request replaces the earlier entry and the later status wins', async () => {
        install()
        fetchMock.mockImplementationOnce(() => resolveWith(500))
        fetchMock.mockImplementationOnce(() => resolveWith(503))

        await window.fetch('https://host.test/api', { method: 'POST' })
        await window.fetch('https://host.test/api', { method: 'POST' })

        const section = diagnostics.buildNetworkSection()
        expect(section).toHaveLength(1)
        expect(section[0]).toMatchObject({ method: 'POST', url: 'https://host.test/api', status: 503 })
    })
})

describe('XHR buffer', () => {
    it('a non-2xx XHR is recorded and an aborted one is not', () => {
        install()

        const xhr = new XMLHttpRequest()
        xhr.open('POST', 'https://host.test/api?password=hush')
        xhr.send()

        xhr.dispatchEvent(new Event('loadend'))
        Object.defineProperty(xhr, 'status', { value: 503 })
        xhr.dispatchEvent(new Event('loadend'))

        const [recorded] = diagnostics.buildNetworkSection()
        expect(recorded).toMatchObject({ method: 'POST', status: 503 })
        expect(recorded.url).toContain('%5Bredacted%5D')

        const aborting = new XMLHttpRequest()
        aborting.open('GET', 'https://host.test/api')
        aborting.send()
        aborting.dispatchEvent(new Event('abort'))
        aborting.dispatchEvent(new Event('loadend'))

        expect(diagnostics.buildNetworkSection()).toHaveLength(1)
    })
})

describe('redlineFetch passthrough', () => {
    it('works with capture not installed', async () => {
        fetchMock.mockImplementation(() => resolveWith(201))

        const response = await diagnostics.redlineFetch('https://host.test/api', { method: 'POST' })

        expect(response.status).toBe(201)
        expect(fetchMock).toHaveBeenCalledWith('https://host.test/api', { method: 'POST' })
        expect(diagnostics.buildConsoleSection()).toHaveLength(0)
        expect(diagnostics.buildNetworkSection()).toHaveLength(0)
    })
})

describe('host wrappers installed after capture', () => {
    it('a host console.error wrapper chains and records once', () => {
        install()
        const inner = console.error
        const hostWrapper = vi.fn((...args: unknown[]) => inner.apply(console, args))
        console.error = hostWrapper

        console.error('boom')

        expect(hostWrapper).toHaveBeenCalledTimes(1)
        expect(diagnostics.buildConsoleSection().map((entry) => entry.message)).toEqual(['boom'])
    })

    it('a host fetch wrapper chains and records once', async () => {
        install()
        fetchMock.mockImplementation(() => resolveWith(500))
        const inner = globalThis.fetch
        const hostWrapper = vi.fn(((input: RequestInfo | URL, init?: RequestInit) => inner(input, init)) as typeof fetch)
        globalThis.fetch = hostWrapper

        await globalThis.fetch('https://host.test/api')

        expect(hostWrapper).toHaveBeenCalledTimes(1)
        expect(diagnostics.buildNetworkSection()).toHaveLength(1)
    })
})

describe('entry shape', () => {
    it('entries carry only the contract keys', async () => {
        install()
        fetchMock.mockImplementation(() => resolveWith(500))

        console.error('boom')
        await window.fetch('https://host.test/api')

        for (const entry of diagnostics.buildConsoleSection()) {
            expect(Object.keys(entry).sort()).toEqual(['message', 'timestamp'])
        }
        for (const entry of diagnostics.buildNetworkSection()) {
            expect(Object.keys(entry).every((key) => ['timestamp', 'method', 'url', 'status', 'duration_ms', 'error'].includes(key))).toBe(true)
        }
    })
})

describe('client wiring', () => {
    it('ApiClient requests through the tagged fetch never record', async () => {
        install()
        fetchMock.mockImplementation(() => rejectWith('TypeError'))
        // Imported here so the client binds to this test's fresh module graph.
        const { ApiClient } = await import('@/core/api/client')
        const { BearerTransport } = await import('@/core/api/auth-transport')
        const client = new ApiClient('https://app.test/redline/api', new BearerTransport(() => 'jwt'))

        await expect(client.get('auth/me')).rejects.toThrow()

        expect(diagnostics.buildNetworkSection()).toHaveLength(0)
    })
})

describe('url masking edges', () => {
    it('the fragment is dropped, including a token-named one', async () => {
        install()
        fetchMock.mockImplementation(() => resolveWith(500))

        await window.fetch('https://app.test/#access_token=secret')

        expect(diagnostics.buildNetworkSection()[0].url).toBe('https://app.test/')
        expect(diagnostics.buildNetworkSection()[0].url).not.toContain('secret')
    })

    it('an unparseable URL falls back to regex masking and a percent-encoded param name still masks', async () => {
        install()
        fetchMock.mockImplementation(() => resolveWith(500))

        await window.fetch('http://bad host:port/?api_key=xyz')
        await window.fetch('https://host.test/api?tok%65n=abc')

        const [fallback, encoded] = diagnostics.buildNetworkSection()
        expect(fallback.url).toContain('api_key=[redacted]')
        expect(fallback.url).not.toContain('xyz')
        expect(encoded.url).toContain('token=%5Bredacted%5D')
        expect(encoded.url).not.toContain('abc')
    })
})

describe('truncation boundary', () => {
    it('truncation at an emoji keeps the message well-formed', () => {
        install()

        console.error('a'.repeat(255) + '😀')

        const message = diagnostics.buildConsoleSection()[0].message
        expect([...message]).toHaveLength(256)
        expect(message).toBe('a'.repeat(255) + '😀')
    })

    it('a lone surrogate in a short message becomes U+FFFD', () => {
        install()

        console.error('bad \uD800 char')

        const message = diagnostics.buildConsoleSection()[0].message
        expect(message).toBe('bad \uFFFD char')
        expect(message).not.toMatch(LONE_SURROGATE)
    })

    it('a pre-slice ending just after a high surrogate still truncates to well-formed text', () => {
        install()

        console.error('😀'.repeat(129))

        const message = diagnostics.buildConsoleSection()[0].message
        expect(message).toBe('😀'.repeat(128) + '\uFFFD')
        expect([...message].length).toBeLessThanOrEqual(256)
        expect(message).not.toMatch(LONE_SURROGATE)
    })
})

describe('install idempotence', () => {
    it('a second installCapture after a partial failure does not recurse', () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        const sendDescriptor = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'send')!
        // writable: false makes the install's assignment throw; configurable stays true so the restore can redefine it.
        Object.defineProperty(XMLHttpRequest.prototype, 'send', { ...sendDescriptor, writable: false })
        try {
            diagnostics.installCapture()
            diagnostics.installCapture()

            expect(() => console.error('host boom')).not.toThrow()
            expect(errorSpy).toHaveBeenCalledTimes(1)
            expect(diagnostics.buildConsoleSection().map((entry) => entry.message)).toEqual(['host boom'])
            expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[redline]'))
        } finally {
            Object.defineProperty(XMLHttpRequest.prototype, 'send', sendDescriptor)
        }
    })
})

describe('XHR reuse', () => {
    it('a reused XHR records a failure once per send', () => {
        install()

        const xhr = new XMLHttpRequest()
        xhr.open('GET', 'https://host.test/api')
        xhr.send()
        Object.defineProperty(xhr, 'status', { value: 500 })
        xhr.dispatchEvent(new Event('loadend'))
        xhr.dispatchEvent(new Event('loadend'))

        expect(diagnostics.buildNetworkSection()).toHaveLength(1)
    })
})

describe('the capture gate', () => {
    it('an installed-but-gated-off capture records nothing while the wrapper still delegates', async () => {
        const errorSpy = install()
        fetchMock.mockImplementation(() => resolveWith(500))

        console.error('kept')
        await window.fetch('https://host.test/api')
        diagnostics.setCaptureRecording(false)

        expect(diagnostics.buildConsoleSection()).toEqual([])
        expect(diagnostics.buildNetworkSection()).toEqual([])
        console.error('dropped')
        await window.fetch('https://host.test/api')
        expect(diagnostics.buildConsoleSection()).toEqual([])
        expect(diagnostics.buildNetworkSection()).toEqual([])
        expect(errorSpy).toHaveBeenCalledTimes(2)
    })

    it('a gated-off capture turns recording back on with the gate', () => {
        install()
        diagnostics.setCaptureRecording(false)
        diagnostics.setCaptureRecording(true)

        console.error('back')
        expect(diagnostics.buildConsoleSection().map((entry) => entry.message)).toEqual(['back'])
    })
})

describe('report payload sections', () => {
    it('the sections are omitted while the buffers are empty', () => {
        expect(diagnostics.buildDiagnosticsSections()).toEqual({})
    })

    it('the sections carry the buffered entries', async () => {
        install()
        fetchMock.mockImplementation(() => resolveWith(500))

        console.error('boom')
        await window.fetch('https://host.test/api')

        expect(diagnostics.buildDiagnosticsSections()).toEqual({
            console: [{ timestamp: expect.any(String), message: 'boom' }],
            network: [{
                timestamp: expect.any(String),
                method: 'GET',
                url: 'https://host.test/api',
                status: 500,
                duration_ms: expect.any(Number),
            }],
        })
    })
})
