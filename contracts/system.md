# System Data - the report's `system` field (v4)

v4 replaces the report's `browser` field with `system`. This is a breaking
rename: the contract version, the bootstrap wire `version` and every
implementation move together (see the versioning policy in `README.md`).
Reports that existed before the change keep their former `browser` data inside
`system` after the backend's migration.

`system` is one column holding a report's context: a map of named **sections**
that several contributors each write parts of. The widget contributes
`browser` and `os`; the serving backend contributes `server` (the route name
and controller action of the reported page, resolved server-side from the
report's own URL); a host application can attach arbitrary further sections
through registered callbacks. Only `browser` and `os` have contract-specified
shapes; every other section is free-form.

## The map

`system` is a JSON object whose keys are section names. Exactly two section
shapes are specified:

- `browser` - exactly the keys `name` and `version` (strings),
  `viewport_width` and `viewport_height` (numbers), and optionally
  `device_pixel_ratio` (a number), omitted when unknown.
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

The widget owns `browser` and `os`; a Laravel backend owns `server`.

Among same-side contributors to a free-form section the order is: the
widget's own sections, then the configured callback (under the reference
backend, `config('redline.callback.frontend')`; any other backend documents
the equivalent it provides), then page-registered callbacks in registration
order. The last writer wins the **whole** section, never key by key, and the
value it displaced is logged as a `[redline]` warning. A section therefore has
exactly one producer in the final payload.

Ownership is enforced on both sides of the wire: the client drops the sections
it owns from callback output before sending, and the backend drops a received
`server` section before writing its own. A payload therefore cannot pre-claim
the backend's section, and the report still files when it tries.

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
carrying code. A queue stub is emitted before the widget script so
registrations made before boot survive; the widget drains the stub and
replaces it. A callback that throws, returns a non-object, or returns a
section it does not own is warned about and ignored; the report still files.
