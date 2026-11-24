# Installation

## Prerequisites

- An existing backend API provider implementing the Redline HTTP contract - see [Backend provider](08-backend-provider.md) and [the contract](../contracts/README.md). The frontend ships no server; the widget cannot work without a reachable API.
- The built frontend assets - see [Getting the assets](#getting-the-assets).
- A host page that embeds one or both custom elements.

## Getting the assets

The frontend is not published to npm (`"private": true` in `package.json`). Three build artifacts are handed to the backend provider, which serves them from its own public directory:

| Artifact                     | Contents                                                                 |
|------------------------------|--------------------------------------------------------------------------|
| `dist/redline.js`            | Widget - self-contained; the stylesheet is inlined, there is no separate widget CSS file |
| `dist/redline-dashboard.js`  | Dashboard script                                                         |
| `dist/redline-dashboard.css` | Dashboard stylesheet                                                     |

Build them from source:

```bash
npm ci
npm run build            # both bundles → dist/
npm run build:widget     # widget only
npm run build:dashboard  # dashboard only
```

The backend usually serves the copies it received - for example, the Laravel package publishes them via `vendor:publish --tag=redline-assets`.

## Embedding the widget

The widget is a Vue Custom Element registered as `<redline-widget>`:

```html
<script src="/redline.js"></script>
<redline-widget
    api="https://your-app.test/redline/api"
    dashboard="https://your-app.test/redline"
    csrf="redline_csrf"
    theme="dark"
    position="bottom-right"
></redline-widget>
```

The element can appear anywhere on the page; the script must be loaded before the element is used.

## Widget attributes

Attributes carry only transport and placement configuration. Capability flags (features, guest mode, auth provider settings, mail status) come from the backend bootstrap, and the widget shows them only if the backend enables them.

| Attribute   | Type               | Default                           | Description                                                                 |
|-------------|--------------------|-----------------------------------|-----------------------------------------------------------------------------|
| `api`       | string             | `location.origin + '/redline/api'` | API base URL                                                                |
| `dashboard` | string             | `location.origin + '/redline'`    | Dashboard base URL                                                          |
| `csrf`      | string             | `redline_csrf`                    | CSRF cookie name                                                            |
| `theme`     | `dark` \| `light`  | `dark`                            | Color scheme for the widget                                                 |
| `position`  | string             | `bottom-right`                    | Floating position: `top-left`, `top-right`, `bottom-left`, `bottom-right`   |
| `expanded`  | boolean \| string  | collapsed                         | Initial expanded state; accepts an empty string or `"true"`                 |

## Runtime diagnostics

With the `diagnostics` feature on, the widget records page failures and files them with each report as the developer-only `console` and `network` sections of the report's system data, alongside `browser` and `os` (see [the system field](../contracts/system.md#runtime-diagnostics)).

- **`console`** - the last 5 distinct entries, oldest dropped, from three sources sharing one buffer: `console.error` calls, uncaught errors and unhandled promise rejections. A repeated message replaces its earlier entry. An entry carries a timestamp and the message - the console text verbatim, cut at 256 characters; an uncaught error or rejection records its message only, with no source position and no stack.
- **`network`** - the last 5 distinct failed requests, oldest dropped: non-2xx responses, network errors and timeouts. A repeat of the same method and URL replaces its earlier entry, so the newest status and duration win. An entry carries a timestamp, method, URL, status and duration, or an `error` of `network` or `timeout` when no response arrived. A request the page aborted is never recorded, and neither is any call to Redline's own API.

Records never carry request headers, bodies or cookies. Before a URL is stored, the value of every query parameter whose name contains `token`, `key`, `secret`, `password` or `signature` (case-insensitive) is replaced, embedded userinfo (`user:pass@host`) is removed and the fragment is dropped; over-masking is accepted. Masking cannot reach a secret that sits in the path rather than the query, and console text is stored as the page logged it, so any secret a page writes to the console is recorded with it.

### The capture window

Capture instruments the page from the moment the widget script evaluates and records only what fails after that point. An error thrown earlier is gone before a listener exists, so the widget cannot recover it: the report describes the page from the script onwards, not its whole history.

### Starting capture at load time

The Laravel backend renders `data-redline-capture` on the widget's production script tag when the feature is on, so capture starts as the script evaluates. A direct embed writes its own script tag and adds the marker itself:

```html
<script src="/redline.js" data-redline-capture></script>
```

Add the marker when the page loads through the widget's own script and the report should include failures from the load itself. Without it, capture starts only after the widget fetches the bootstrap and finds `diagnostics` in the features list, so anything that fails before then is missed. A tag the backend injects already carries the marker.

The dashboard never captures: it files no reports, so it has no `console` or `network` section and wraps nothing. A host's `onSystemData` callback cannot claim them either - the widget owns `console` and `network` alongside `browser` and `os`, and a callback returning either name is warned about and the section dropped.

## Embedding the dashboard

The dashboard is a standalone SPA served as the custom element `<redline-dashboard>`:

```html
<script src="/redline-dashboard.js"></script>
<link rel="stylesheet" href="/redline-dashboard.css">
<redline-dashboard
    api="https://your-app.test/redline/api"
    dashboard="/redline"
    theme="dark"
    csrf="redline_csrf"
></redline-dashboard>
```

Unlike the widget, the dashboard keeps its own global stylesheet link and drives dark mode on its own `<html>` element.

## Dashboard attributes

Only `api`, `dashboard`, `csrf`, and `theme` are forwarded from the element; any other attribute is ignored.

| Attribute   | Default                           | Description         |
|-------------|-----------------------------------|---------------------|
| `api`       | `location.origin + '/redline/api'` | API base URL        |
| `dashboard` | `/redline`                        | Dashboard base path |
| `csrf`      | `redline_csrf`                    | CSRF cookie name    |
| `theme`     | `dark`                            | `dark` or `light`   |

## Bootstrap requirement and troubleshooting

Both apps fetch `GET {api}/bootstrap` at mount and fail closed when it is unreachable. The widget renders nothing until the bootstrap resolves - an invisible widget on a page almost always means the API base URL is wrong or the backend is unreachable. The dashboard shows a startup loader and boots only after the bootstrap resolves.

There is no constructor API (`new Redline({...})`) and configuration is attribute-only. The widget dispatches a `redline-ready` event on `window` once its API is installed, carrying the API on `event.detail`; it exists only to time `onSystemData` registration, and the dashboard dispatches nothing.

## Developing locally

Run `npm run dev` in this repo - the Vite dev server serves both apps as ESM on :5173. Host apps using the Laravel package set `REDLINE_VITE_URL=http://localhost` so the blade shells load the sources directly from the Vite dev server with hot reload.
