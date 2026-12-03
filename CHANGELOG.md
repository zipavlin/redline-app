# v0.3.0 (2026-12-03)
**contract version: 4**

## Added

- **Highlight a text change** - type `/`, pick Highlight and select text on page (or press Alt + H). Report hightlights are custom editor nodes and can be removed or replaced. Quoted text is highligted on hover and it's highlighted when element-border is toggled on.
- **First-run walkthrough** - signed-in users get a short "Do you want a short walkthrough?" prompt the first time the widget loads, then a guided tour. It only runs when the backend enables the `walkthrough` feature.
- **Attach your own data to reports** - register your app-specific info for developers to every report with a simple callback

  ```js
  addEventListener('redline-ready', e => e.detail.onSystemData(el => ({ my_section: 'value' })), { once: true })
  ```

- **Page failures travel with the report** - with the `diagnostics` feature on, a report carries the last five distinct console errors and the last five failed requests, never headers or bodies.
- **Back to your app** - a back arrow at the top of the dashboard sidebar
- **Turn off new-report emails** - a per-user "Receive emails" switch in the dashboard account menu.
- **Archived reports view** - an Archived toggle on the report list shows the reports that were archived, each with an Archived badge, and a Restore action returns one to the working list.

## Changed

- **The login-less guest flow is gone** - a guest now signs in like any other account, and the dashboard serves only their own reports without status, member, priority or due-date controls. Signed-out visitors get the sign-in button instead of an anonymous report form.
- **Everything the report captured, in one panel** - the report details panel now shows everything the report captured as an expandable tree.
- **Deleting now archives** - the dashboard's Delete action and the widget's remove action are now Archive: the report leaves the working list, stays readable with its comments and media, and can be restored later from the archived view.
- **Archived reports open read-only** - an archived report's body, status, priority, due date, members and comments can be read but not changed until it is restored.

## Fixed

- **Formatting survives saving** - bold, italic, underline, strikethrough and code now stay in place after a report is saved.
- **Every report opens** - a report saved with a fallback element selector no longer fails to open its panel; a selector that no longer matches just leaves the report unpinned.

# v0.2.1 (2026-11-02)
**contract version: 3**

## Fixed

- **Works on password-protected sites** - on hosts protected by server-side Basic Auth
- **Clear "session expired" notices** - when your session expires mid-edit

## Changed

- **Contract version 3** - the widget and dashboard speak contract version 3 with the paired backend release. See `contracts/` for changes.

# v0.2.0 (2026-10-14)
**contract version: 2**

## Added

- **Member assignment** - assign and remove members on a report, with a unified members control shared by the widget and dashboard.
- **@mentions** - typing `@` opens a member autocomplete in report text; mentioning a user offers to assign them to the report.
- **Priorities** - triage reports with a priority badge and priority popover.
- **Due dates** - set and view a report's due date alongside status.
- **Host-session authentication** - the widget and dashboard support Laravel host-session login (`login_mode: session`) alongside cookie/bearer auth.

## Changed

- **Wire contract v2** - the widget and dashboard speak contract version 2 with the paired backend release. See `contracts/` for changes.

## Fixed

- **Sortable columns restored** - dashboard table headers sort again
- **Stale session verification** fixed in the widget/dashboard auth store.
- **Status workflow and member edge cases** - refined status transitions; the author is excluded from member lists.
- **Component polish** - priority badges/popovers, due-date popover variants, progress divider fix, and aria-labels on member pickers.

# v0.1.0 (2026-08-11)
**contract version: 1**

Initial release.
