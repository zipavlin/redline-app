// Dashboard startup loader shown inside `<redline-dashboard>` while the SPA boots.
export const DASHBOARD_LOADER_ID = 'redline-dashboard-loader'

const SVG_NS = 'http://www.w3.org/2000/svg'

/** Logo.vue wave path - shared verbatim by the track and the sweep. */
const WAVE_PATH =
    'M3.742 48C7.492 44 11.242 44 14.992 48C18.742 52 22.492 52 26.242 48C29.992 44 33.742 44 37.492 48C41.242 52 44.992 52 48.742 48'

/** Build the loader element tree, not yet inserted anywhere. */
export function createDashboardLoader(): HTMLElement {
    const wrap = document.createElement('div')
    wrap.id = DASHBOARD_LOADER_ID
    wrap.setAttribute('role', 'status')
    wrap.setAttribute('aria-live', 'polite')

    const box = document.createElement('div')
    box.className = 'redline-loader'

    // SVG elements must live in the SVG namespace to render - an HTML-namespaced
    // <svg> produces children browsers refuse to paint.
    const svg = document.createElementNS(SVG_NS, 'svg')
    svg.setAttribute('viewBox', '0 0 52 53')
    svg.setAttribute('width', '48')
    svg.setAttribute('height', '48')
    svg.setAttribute('fill', 'none')
    svg.setAttribute('aria-hidden', 'true')
    svg.append(
        makeWavePath('redline-loader-track'),
        makeWavePath('redline-loader-sweep'),
    )

    const label = document.createElement('p')
    label.textContent = 'Redline dashboard is loading'

    box.append(svg, label)
    wrap.append(box)
    return wrap
}

/** Insert the loader into `target` (default document.body); reuses an existing one instead of duplicating. */
export function showDashboardLoader(target?: HTMLElement): HTMLElement {
    const host = target ?? document.body
    const existing = host.querySelector('#' + DASHBOARD_LOADER_ID)
    if (existing) return existing as HTMLElement

    const loader = createDashboardLoader()
    host.append(loader)
    return loader
}

/** Remove the loader from the DOM if present. */
export function removeDashboardLoader(): void {
    document.getElementById(DASHBOARD_LOADER_ID)?.remove()
}

function makeWavePath(className: string): SVGPathElement {
    const path = document.createElementNS(SVG_NS, 'path')
    path.setAttribute('d', WAVE_PATH)
    path.setAttribute('class', className)
    path.setAttribute('stroke-width', '3')
    path.setAttribute('stroke-linecap', 'round')
    path.setAttribute('stroke-linejoin', 'round')
    return path
}
