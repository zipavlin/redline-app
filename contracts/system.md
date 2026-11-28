# System Data - the report's `system` field (v5)

v4 replaces the report's `browser` field with `system`. This is a breaking
rename: the contract version, the bootstrap wire `version` and every
implementation move together (see the versioning policy in `README.md`).
Reports that existed before the change keep their former `browser` data inside
`system` after the backend's migration.

`system` is one column holding a report's context: a map of named **sections**
that several contributors each write parts of. The widget contributes
`browser` and `os`, and with the `diagnostics` feature on `console` and
`network` (see *Runtime diagnostics* below); the serving backend contributes
`server` (the route name, the route parameters as a name => value map - `none`
when the route takes none - and the controller action of the reported page,
resolved server-side from the report's own URL); a host application can attach
arbitrary further sections through registered callbacks. Only `browser` and
`os` have contract-specified shapes enforced on the wire; every other section
is free-form, including the diagnostics sections, whose shapes below are what
the producing side writes.

## The map

`system` is a JSON object whose keys are section names. Two section shapes are
enforced on the wire:

- `browser` - exactly the keys `name` and `version` (strings),
  `viewport_width` and `viewport_height` (numbers), and optionally
  `device_pixel_ratio` (a number, omitted when unknown) and
  `user_agent` (a string). `user_agent` is stored but emitted to no
  role, developers included; the sanitisation rules below carry the
  limits.
- `os` - exactly the keys `name` (a string) and optionally `version` (a
  string), omitted when unknown.

Every other section is free-form: any JSON scalar, object or array, and no
type is enforced. No consumer may special-case a section's content -
rendering the specified sections first (`browser`, then `os`, then the
remainder alphabetically) is presentation, not a contract rule.

### Names

Every section name and every object key at any depth must match
`^[a-z][a-z0-9_]*$` **and** must not be one of the reserved names
`__proto__`, `constructor`, `prototype`.

The pattern alone is insufficient and must not be relied on for safety:
`constructor` and `prototype` both match it; only `__proto__` is caught, by
its leading underscore. Implementations enforce both the pattern and the
blocklist.

## Ownership

A contributor owns the sections it writes. Before merging a payload it removes
exactly those sections, then writes them last. Sections it does not write pass
through untouched, and it never strips one it does not write.

The widget owns `browser` and `os`; a Laravel backend owns `server`. With the
`diagnostics` feature on, the widget additionally owns `console` and `network`.

Among page-registered callbacks to a free-form section the order is
registration order. Under the reference backend a host may also ship callbacks
in a script view: publish the stub with
`php artisan vendor:publish --tag=redline-script`, edit
`resources/views/vendor/redline/script.blade.php`, and the widget view includes
it (as `redline::script`) before the widget bundle loads. That view's
registration sits wherever it renders in the body, so registration order alone
decides: the last writer wins the **whole** section, never key by key, and the
value it displaced is logged as a `[redline]` warning. A section therefore has
exactly one producer in the final payload.

Ownership is enforced on both sides of the wire: the client drops the sections
it owns from callback output before sending, and the backend drops its received
sections (`server`) before writing its own. A payload therefore cannot pre-claim the backend's section, and the report
still files when it tries.

## Visibility

`system` is include-only and developer-only. It is never emitted by a model's
default serialisation: every surface that emits a report obtains `system`
through the developer-gated projection or not at all. A reporter receives no
`system` key from any endpoint, including the create and update responses; a
developer caller's create and update responses carry `system` through the
same projection. `browser.user_agent` reaches no role, developers included.

When there is no system data the field serialises as `null`, never `{}`. A
contributor that cannot produce its section omits the section rather than
storing nulls.

## Sanitisation and limits

A `system` value that is not a JSON object - a string, number, boolean or
array (an explicit `null` counts as no system data) - is a wrong *type* and is
a `422`, like any other field.

A *content* violation drops the offending section or key, logs one warning
naming what was dropped and why, and the report is still created. The server
sanitiser is the single authority for these limits - no other contributor
re-implements them:

- the JSON-serialized `system` is at most 16384 bytes
- `system` itself holds at most 32 keys (the sections)
- every object other than `system` itself holds at most 64 keys
- every string is at most 2048 characters, counted as Unicode code points
  (not bytes)
- the depth of an object or array is one more than the depth of its nearest
  containing object or array; `system` itself is depth 0, and no object or
  array may exceed depth 5

The limits above govern client content. Sections the serving backend writes
itself - today `server` - are merged after sanitisation, so
they sit outside them, bounded only by what the backend puts in them. A client
section carrying that name is dropped before sanitising, never merged with the
backend's own.

A content violation is any name that does not match the pattern or is one of
the reserved names, any value over a limit above, or - in the specified
sections `browser` and `os` - a value that is not an object, a key of the
wrong type, or a key outside the shape. Free-form sections accept any JSON
scalar and no key type is enforced. A section left with no keys after drops is
omitted rather than stored empty.

After sanitisation the stored value satisfies every limit; when a whole
payload is over a limit the sanitiser chooses which parts to drop, but the
warning names what was dropped and why. Dropped content is silent to reporters
and developers alike; the server log is its only record. Silent truncation is
intended behaviour, not an error.

## Callback transport

Callbacks are registered as functions via `window.Redline.onSystemData(fn)`.
`fn` is called with the selected element (`Element | null`) and returns an
object of sections. No `eval`, no `new Function`, and no element attribute
carrying code. A callback that throws, returns a non-object, or returns a
section it does not own is warned about and ignored; the report still files.

Two registration patterns are supported:

- **Listen for `redline-ready` before the widget boots** - a `<head>` script
  can install the listener early enough. The widget dispatches the event once
  its API is installed, with the API on `event.detail`:

  ```js
  addEventListener('redline-ready', e => e.detail.onSystemData(el => ({ my_section: 'value' })), { once: true })
  ```

- **Call the API after boot** - code that runs after the widget script can
  call `window.Redline.onSystemData(fn)` directly, when the API is present.

The event fires once, and `detail` carries `window.Redline` itself, nothing
extra. A listener added after boot never hears it, so a host that cannot know
which side of boot it runs on checks first and listens second:

```js
const register = () => window.Redline?.onSystemData?.(el => ({ my_section: 'value' }))
if (window.Redline?.onSystemData) register()
else window.addEventListener('redline-ready', register, { once: true })
```

## Runtime diagnostics

With the `diagnostics` feature on (see `bootstrap.md`), the widget records page
failures as free-form sections under the ownership rules above: the widget owns
`console` and `network`. Each of these sections is an array of flat
records - no nested object or array inside a record - chronological, newest
last, and every record key matches the section-name pattern. The shapes below
are what the producing side writes; the server sanitises the widget's sections
like any other client contribution and applies no shape of its own. A repeat
of the same console message, or of the same failed request (its method and
URL), replaces the earlier record rather than adding another, so a section
never holds two records with the same key.

### `console`

One record per captured failure - `console.error` calls, uncaught `error`
events and unhandled promise rejections sharing one buffer of the last 5
entries, the oldest dropped. A record has exactly:

- `timestamp` - ISO-8601 UTC
- `message` - the console text or error message, verbatim but truncated to
  256 characters; uncaught errors and rejections record the message only, no
  source position and no stack

### `network`

Failed requests only - non-2xx responses, network errors and timeouts - in a
buffer of the last 5 entries, the oldest dropped. Requests the host aborted
and Redline's own API calls are never recorded. A record has:

- `timestamp` - ISO-8601 UTC
- `method` - the HTTP method
- `url` - the URL, truncated to 256 characters after masking
- `status` - the response status, present when one arrived
- `duration_ms` - the request duration, present when known
- `error` - `network` or `timeout`, present when the request failed without a
  response

Records never carry headers or bodies. A query parameter whose name contains
`token`, `key`, `secret`, `password` or `signature` (case-insensitive) has its
value replaced before storage, and a URL with embedded userinfo
(`user:pass@host`) has the userinfo removed; over-masking is accepted.

### The capture window

Client capture instruments the host page from the moment the widget script
evaluates, so it records only what failed after that point; errors that ran
before the widget script evaluated are out of reach, and no reader may infer
them.

### The eager-capture marker

The backend renders `data-redline-capture` on the widget's production script
tag when the feature is on. The widget reads its own tag and installs capture
at script evaluation, ahead of the host's mount window. Without the marker
(other backends, direct embeds), capture installs only when bootstrap resolves
and its features list carries `diagnostics` - later, so load-time errors in
that window are missed. A static feature marker on Redline's own script tag is
injection configuration, like the version query string, not resolved page
context.

### Privacy limit

Captured console text is stored verbatim and may contain anything the host
logged, secrets included; `system` reaches developers only, never reporters.
