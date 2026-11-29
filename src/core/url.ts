// Page-URL helpers.

function stripRedlineParams(params: URLSearchParams): URLSearchParams {
    for (const key of [...params.keys()]) {
        if (key.startsWith('redline-')) params.delete(key)
    }
    return params
}

/**
 * Analytics / ad-click params that never define page content - dropped from the grouping key
 * so campaign & share links don't fragment a page into many report groups.
 */
const TRACKING_PARAMS = new Set([
    'gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid', 'yclid', 'dclid',
    'mc_cid', 'mc_eid', '_hsenc', '_hsmi', 'igshid', 'mkt_tok', '_openstat',
])

function isTrackingParam(key: string): boolean {
    return key.startsWith('utm_') || TRACKING_PARAMS.has(key)
}

/** Full page URL for storing/reopening a report: content params kept, redline params and the hash dropped. */
export function getCleanUrl(): string {
    const qs = stripRedlineParams(new URLSearchParams(location.search)).toString()
    return location.origin + location.pathname + (qs ? '?' + qs : '')
}

/** Normalized grouping key: pathname plus content-defining params, sorted so param order cannot split one page into groups. */
export function getUrlKey(): string {
    const params = stripRedlineParams(new URLSearchParams(location.search))
    for (const key of [...params.keys()]) {
        if (isTrackingParam(key)) params.delete(key)
    }
    params.sort()
    const qs = params.toString()
    return location.pathname + (qs ? '?' + qs : '')
}
