# v0.3.0 ()

## Added

- **Highlight a text change** - in a report, type `/` and pick Highlight: a
  quote block appears asking you to select text on the page, and the text you
  select fills it in. Alt+H does the same straight from the page: the report
  tool switches on, the pins step aside so the page is selectable, and the
  composer opens with the quote already in place. Add as many quotes as the
  report needs and write the proposed wording as normal text. A selection
  outside the report you are writing about is refused with a message, and
  Escape cancels the capture without closing the composer.
- **Spot the quotes on a page** - the element-border toggle now also outlines
  every quoted block in the report, and hovering a quote in the text outlines
  just that one. It only draws over the page; the page itself is never changed.
- **First-run walkthrough** - signed-in users get a short "Do you want a short
  walkthrough?" prompt the first time the widget loads, then a guided tour that
  highlights Pin a comment, the report filter and the account menu and carries
  through to describing and sending a first report. Answering either way is
  remembered, so it appears once per user, and guests are never prompted. It
  only runs when the backend enables the `walkthrough` feature.
- **Back to your app** - a back arrow at the top of the dashboard sidebar that
  takes you out of Redline and back to the host application, one click, in the
  same tab. Shows when the sidebar is expanded.
- **Turn off new-report emails** - a "Receive emails" switch in the dashboard
  account menu (click your name in the sidebar). Developers and admins can
  stop the per-report notification emails for themselves and turn them back
  on anytime. The switch only appears when the server can actually send mail,
  and if saving fails it snaps back with an error notice instead of silently
  lying about the state.

## Fixed

- **Formatting survives saving** - bold, italic, underline, strikethrough and
  code now stay in place after a report is saved.

# v0.2.1 (2026-11-02)

## Fixed

- Works on password-protected sites - on hosts protected by server-side
  Basic Auth, loading a page or opening and submitting a report while signed
  out no longer pops up the browser's native login prompt over and over. The
  widget now stays silent behind Basic Auth.
- Clear "session expired" notices - when your session expires mid-edit
  (for example while assigning members or setting a due date), the dashboard
  now tells you the session has expired and to sign in again, instead of a
  confusing permission error.

## Changed

- Contract version 3 - the widget and dashboard speak contract version 3
  with the paired backend release. See `contracts/` for what changed on the
  wire.

# v0.2.0 (2026-10-14)

## Added

- **Member assignment** - assign and remove members on a report, with a
  unified members control shared by the widget and dashboard.
- **@mentions** - typing `@` opens a member autocomplete in report text;
  mentioning a user offers to assign them to the report. Mention search, menu
  behavior, and chip rendering are solid.
- **Priorities** - triage reports with a priority badge and priority popover.
- **Due dates** - set and view a report's due date alongside status.
- **Host-session authentication** - the widget and dashboard support Laravel
  host-session login (`login_mode: session`) alongside cookie/bearer auth.

## Changed

- **Wire contract v2** - the frontend speaks contract version 2: member
  filter support, `has_media` replaced by `screenshot:exists` /
  `video:exists` filters, and session-login documented in the bundled
  contracts.

## Fixed

- **Sortable columns restored** - dashboard table headers sort again; sort
  keys were corrected to attributes the backend accepts (non-whitelisted keys
  surface the backend's 422 instead of failing silently).
- **Stale session verification** fixed in the widget/dashboard auth store.
- **Status workflow and member edge cases** - refined status transitions; the
  author is excluded from member lists.
- **Component polish** - priority badges/popovers, due-date popover variants,
  progress divider fix, and aria-labels on member pickers.

# v0.1.0 (2026-08-11)

Initial release.
