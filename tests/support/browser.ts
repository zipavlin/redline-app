/** Call from `afterEach` after unmounting; timers and spies are `vi.restoreAllMocks()`'s job. */
export function resetBrowserGlobals(): void {
    localStorage.clear()
    sessionStorage.clear()
    document.body.innerHTML = ''
    delete (document.documentElement as unknown as Record<string, unknown>).scrollWidth
    delete (document.documentElement as unknown as Record<string, unknown>).scrollHeight
}
