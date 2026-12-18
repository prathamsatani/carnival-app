# Sparsh UX Rules

Every Sparsh UI change meets these rules, and every screen, action and feature meets the latency (Lt) and product analytics (An) rules. Read them before writing or reviewing a UI PR, and run the [review checklist](#review-checklist) on it.

- Cite a rule by its code in PRs and reviews (for example "L10: icon columns"), so a finding points to an agreed rule rather than taste.
- Codes are stable. A rule that moves keeps its code as a pointer to its new home (U1, U2).
- Each rule names its source. `client/src/AGENTS.md` holds the screen-level detail and the behavior contract holds product policy; this file collects the UX bar and points to them. If code and a rule disagree, raise the gap instead of copying the code into the rule (root `AGENTS.md`). A rule a PR changes is updated here in the same PR.
- "Known gaps" list code that does not follow the rule yet. Fix them when touching that code; never copy them.

## Layout and spacing (L)

- **L1. Use only the house tokens for color, radius and shadow.**
   - Colors come from the `sp-*` / theme tokens. Radii are sm 6, md 10, lg 14, xl 20, 2xl 28 px. Shadows are `shadow-sp-card` / `shadow-sp-raised`.
   - Known gaps: raw hex chart colors in `client/src/components/AnalyticsControls.tsx`; `rounded-[10px]` and `rounded-[14px]` duplicate `rounded-md` / `rounded-lg`.
   - Source: `client/src/index.css`.
- **L2. Every page sits in one frame.** The frame is `max-w-[1440px]` with gutters of 16 px on phones, 24 px from sm, 40 px from lg and 80 px from xl. Pages never set their own outer gutter.
   - Source: `client/src/components/layout/Layout.tsx`.
- **L3. Page rhythm.** Leave 32 px between the header and the first content (`<main>` `py-8`) and 24 px between the title block and its sections (`flex flex-col gap-6`). If a block is hidden on phones, its margin goes on the hidden element itself, never on a wrapper that stays visible.
   - Known gaps: uneven top gaps on phones (Activities, More); PR #691 fixes them.
   - Merge gate: each spacing audit PR (#688-#692, for L3-L7, P9 and C5) shows 390 px and 1280 px before and after screenshots before it merges.
   - Source: #686; product decision 2026-12-15 (spacing audit #683-#687 adopted).
- **L4. One card and one card padding.** Cards use `Section`, or one exported card class (`overflow-hidden rounded-[14px] border border-sp-border bg-white shadow-sp-card`). The body padding is `p-5` (20 px, on the 4 px grid). Exceptions: cards that hold other cards (Dashboard Trends), list bodies whose rows carry their own padding, and cards with popups, which add `overflow-visible`.
   - Source: #684; product decision 2026-12-15 (20 px; 18 px was rejected as off the grid).
- **L5. Narrow pages share one width and left edge.** Forms, settings and detail pages use one shared narrow width, `w-full max-w-2xl` (672 px), left-aligned under the page title. Activity results and the Bug report detail stay wider only if 390 px and 1280 px screenshots show them cramped at 672 px.
   - Source: #685; product decision 2026-12-15.
- **L6. One spacing scale: 4, 8, 12, 16, 20, 24 and 32 px.** The scale governs spacing (padding, margin, gap) only. Half steps (2.5, 3.5) are allowed only inside dense chips and badges. Sizing math (`calc`, `min-h`) is allowed with a one-line comment saying why. A label sits 8 px above its field. Normalize off-scale values only where they do the same job, never by blanket replace.
   - Known gaps: 30+ off-scale spacing values (`py-[18px]`, `gap-[7px]`, `py-[13px]` and others). PR #692 fixes them.
   - Source: #687; product decision 2026-12-15.
- **L7. Cards side by side share one height** (`auto-rows-fr`).
   - Why: the kind cards were ragged.
   - Known gaps: PR #692 fixes the kind cards.
   - Source: #687; product decision 2026-12-15.
- **L8. Status and error text never moves or covers its neighbours.** It renders as an in-flow, full-width line below the action row; an empty status line adds no gap.
   - Source: `client/src/AGENTS.md` (#386 Export CSV, `ExportButton`); review on PR #482.
- **L9. Table rows have a fixed height (56 px) and cells wrap to 2 lines.** Use `line-clamp-2` with a `title`, clamp an inner span rather than the padded tag, and never truncate mid-word.
   - Source: Participants table; review on PR #495.
- **L10. Icon and status columns line up across rows**, in a fixed-width slot or grid column.
    - Source: reviews on PR #465 and PR #486.
- **L11. Nothing shifts while loading.** Skeletons match the real number of cards; poster, header and button slots are reserved; counts keep their longest width.
    - Source: reviews on PR #475, PR #530 and PR #614.

## Phone first (P)

- **P1. Design and check at 390 px first, then at 1280 px. The page viewport never scrolls sideways at 390 px.** A contained control may scroll inside itself, such as the view-switch bar (P9) or a table inside its card (participant directory). See P12 for who uses phones.
   - Source: reviews on PR #465 and PR #475.
- **P2. The check-in fits on one phone screen.** The header, the whole poster, the prompt, the Mobile field and Continue are all visible at 390 px with no scrolling; holding a phone sideways may scroll. The poster is letterboxed, never cropped (`object-contain`, C6). The form panel reserves its height, so "Checking you in…" does not resize the poster.
   - Why: people check in at the door.
   - Checked by `tests/browser/check-in-one-screen.mjs`.
   - Source: #672.
- **P3. Phones get compact layouts, not stacked desktop tiles.** Summary tiles become a compact row, so the list starts within the first screen.
   - Source: reviews on PR #483 and PR #500.
- **P4. Create and edit forms pin Cancel and the primary button to the bottom on phones.** Put `MOBILE_ACTION_BAR` on the button group and pass `Layout bottomNav={false}`. The primary button sits on the right and fills the row; Cancel sits on the left.
   - Source: `client/src/components/layout/Layout.tsx`; `client/src/AGENTS.md` (#280 app shell, Action bar).
- **P5. On phones, the back app bar replaces the inline back link.** Pass `back={{ href, title }}`; the page's own back link gets `hidden md:inline-flex`.
   - Source: `client/src/AGENTS.md` (#280 app shell, Back app bar).
- **P6. A list's main create action is a FAB below md, and the FAB never covers a control.**
   - Source: `client/src/components/layout/Layout.tsx`; `client/src/AGENTS.md` (#280 app shell, FAB); review on PR #405.
- **P7. Tap targets: every tappable control is at least 44 × 44 px on phones** (below `md`), and at least 24 × 24 px (WCAG 2.2) on larger screens (`min-h-6` on text links). A checkbox's label counts toward its target.
   - Known gaps: the base `Button` sizes (`default` 36 px, `sm` 32 px, `icon` 36 px, `client/src/components/ui/button.tsx`), the 36 px icon buttons in phone rows, the 24 px InfoTip (i), text links at `min-h-6` and pagers.
   - Source: product decision 2026-12-15; `client/src/AGENTS.md` (target size); PR #457, PR #327, PR #486.
- **P8. Phone inputs stay at 16 px, so iOS does not zoom.** Don't override it.
   - Source: `client/src/index.css`; `client/src/AGENTS.md` (target size).
- **P9. View switch tabs fit at 390 px.** On phones the tabs share the bar equally and hide their icons below `sm`. Three tabs fit; past that, the bar scrolls sideways inside itself, never the page.
   - Known gaps: equal widths and hidden icons; PR #688 adds them.
   - Source: `client/src/components/ViewSwitch.tsx`; `client/src/AGENTS.md` (Settings); #683; product decision 2026-12-15.
- **P10. Long text wraps instead of being cut off.** Table cells are an exception: clamp to two lines, make the full value available in a `title`, and never cut mid-word (L9). The signed-in person's name in the top navigation and participant header is also truncated, with the full name in its tooltip and at the top of the account menu. Use `break-words`; badges drop below long names. Keep short fixed phrases together (`whitespace-nowrap` for "Week of Oct 26"). Only the greeting's tail (the name's last letter, honorific and emoji) stays together; an over-long name may break inside itself. Its wording and wrapping live in `shared/greeting.ts`.
    - Source: reviews on PR #465 and PR #486; `docs/behavior-contract.md` (check-in greeting honorific, #694).
- **P11. Fixed layers stay above maps and never cover the pinned Save bar.**
    - Source: PR #360; review on PR #479.
- **P12. The phone view must work well.** Participants mostly use phones, karyakartas use phones 60-80% of the time, and only admins use desktop more. Build and check every participant and karyakarta screen at 390 px as its main layout, not a squeezed desktop; admin screens still work at 390 px.
    - Source: product decision 2026-12-15.

## Components (C)

- **C1. Reuse the house components; never make a page-local copy.** `Section` for cards, `ViewSwitch` for tab views, `MobileShell` for the participant header, `MOBILE_ACTION_BAR`, `Fab`, `ConfirmDeleteDialog`, `InfoTip`, `Skeleton`, `ExportButton`, `AddressAutocomplete`, `DetailRow` and the `ui/` set (Button, Dialog, Select …).
   - Why: a fix made once then reaches every page.
   - Source: `client/src/AGENTS.md` (Section, #201 participant mobile, Settings, #363 InfoTip, #402/#433 AddressAutocomplete); reviews on PR #500 and PR #495.
- **C2. A new shared component lands with its spec.** Before adding one, check that no house component can take a prop for it; the PR adds its line to `client/src/AGENTS.md`. Where it lives is C10.
   - Why: specs stay with the code.
   - Source: root `AGENTS.md` (keep specs and code together); C10.
- **C3. Buttons come from `ui/button` or one shared class**, never a raw `<button>` restyled by hand.
   - Known gaps: 68 raw `<button>` elements across 24 files in `client/src/pages`.
   - Source: A3 (the focus ring varies with hand-styled buttons).
- **C4. Put explanations in an `InfoTip` (i) beside the heading as much as possible.** The rank-timing explanation stays inline on the own-rank and participant-detail cards (W5). An InfoTip holds at most about 3 lines. Hover or focus opens it; leave, blur or Esc closes it. On touch, a tap opens it and a tap elsewhere closes it. What else stays inline is W5; the wider rule is W13.
   - Source: `client/src/AGENTS.md` (#363 InfoTip); `docs/behavior-contract.md` (App Shell); PR #420.
- **C5. One dialog width.** Every dialog is `max-w-lg` (512 px), and phones get `w-[calc(100%-2rem)]`. Destructive confirms use `ConfirmDeleteDialog` (Fo3); other dialogs use `ui/dialog`.
   - Known gaps: `client/src/components/ConfirmDeleteDialog.tsx` (460 px), `client/src/components/participants/ChangeRole.tsx` (480 px) and `client/src/components/participants/ParticipantStatus.tsx` (520 px). PR #692 fixes them.
   - Source: #687; product decision 2026-12-15.
- **C6. Posters keep their own shape and are never cropped.** On phones, use the 9:16 portrait first, then the 16:9 landscape, then a text fallback. Never crop the landscape into the portrait slot.
   - Source: `docs/behavior-contract.md` (Parent Preparation And WoW, portrait poster); PR #353.
- **C7. Each action has one control in one place.** Don't add a second button that does the same thing.
   - Known gaps: Team detail has two buttons that open the same page (`COPY_PROPOSALS.md` section 5).
   - Source: product feedback on the create-with-preview prototype ("multiple buttons to do the same things").
- **C8. The Gujarati wordmark is the `Wordmark` outline component.** Never set Gujarati as live text in the shell (it caused a 118 KB font fetch on cold start).
   - Source: `client/src/AGENTS.md` (first visits).
- **C9. Work-in-progress UI ships behind a feature flag that is off by default** (as Teams, Usage and Settings are).
   - Source: `DEVELOPMENT.md` (Feature flags); `docs/behavior-contract.md` (App Shell).
- **C10. Reusable UI goes into the component library.** Build any control, card, row or layout piece another screen could use as a shared component in `client/src/components/` (generic primitives in `components/ui/`), not inside a page, and give it props instead of copies. Pages compose library components.
    - Source: product decision 2026-12-15.

## Tables (T)

- **T1. Every table offers filters and sorting, the way the admin Participants directory does (#517).** A table is a list of records in columns: a desktop `<table>` and the phone cards that stand in for it below `md`. Filter on the columns people narrow a list by (a status, role, inviter, location or timezone), with a search box over the names or numbers; sort on every value column whose order means something.
   - Exceptions: the Sabha snapshot report (R1.12, #723) prints the reference sample's layout, a Letter page per section with Total rows, so a sort or filter would change the printed report and hide rows from its totals; the Leaderboard ranking already filters by year and location, and its order is the server's rank with ties shown for an admin to decide (#79); the map popup on Pradesh is a key-value table for one place. Card and row lists that are not tables (the Unassigned queue, the attendance roster, My Participants, Home, Teams, Activities, the dashboard lists) are outside this rule.
   - Known gaps: Event live responses (sorted by time only, no sortable headers), the Bulk import preview (neither) and the ZIP coverage report on a location's settings page (#758: a ZIP search, a Zone select and Unzoned / Split chips instead of header funnels and pills, its state in the card rather than the URL, and a no-match message in place of the table).
   - Source: product decision 2026-12-17; `client/src/pages/Participants.tsx`.
- **T2. Filter from the column headers.** A search box (`FilterSearch`) sits above the table with the matching count (`FilterSummary`) and, while a filter or search is on, Clear filters. Each filterable header holds a funnel beside its sort (`ColumnFilter`): its menu has the column's ↑ ↓ sort and a "Show only" checklist where ticking applies at once, several values in a column show any of them, and each value shows how many rows it would match under the search and the other columns' filters. A blank is a value of its own ("No timezone", "Unzoned"); a small fixed set (a status) lists every value, even at 0; a ticked value no row has any more stays so it can be unticked. A filtered column's header and funnel turn accent. Under the search, every active filter is a pill that clears it (`FilterPills`); with none, desktop says how to filter and sort.
   - Source: `client/src/components/ColumnFilters.tsx`, `client/src/components/TableFilters.tsx`; `client/src/components/participants/DirectoryFilters.tsx`; #517.
- **T3. Sort from the headers on desktop, and from Sort by and the Filter sheet on phones.** Every sortable desktop header is a `SortableHeader`: a button in the `<th>` with `aria-sort`, where a click sorts ascending and a second click reverses. The phone cards have no headers, so `SortBy` sits above them: a "Sort by" select of the same columns (a new column starts ascending, as a header click does), a direction button and the Filter button, which opens the Filter sheet with each filterable column's sort arrows and checklist and a "Show N <things>" button. Every phone control is at least 44 px tall (P7). An empty value sorts last in both directions, and ties go by name ascending.
   - Source: `client/src/components/SortableHeader.tsx`, `client/src/components/SortBy.tsx`, `client/src/components/ColumnFilters.tsx` (`FilterSheet`), `client/src/lib/tableSort.ts` (`sortRows`); #370, #517.
- **T4. Where the state lives.** A page's table keeps its search (`?q=`), filters (each column under its own name, repeated per value) and sort (`?sort=&dir=`) in the URL beside parameters such as `?view=`, so a link or a refresh keeps them; the default sort stays out of the URL, and changing tab starts without filters. Participants and Archived keep their sort when switching between them; switching to or from Invites drops it. A table inside a card on a page whose URL belongs to another table keeps them in its own state. A paged list filters, counts and sorts on the server, inside its page-read budgets (Lt6, Lt18); a list that loads whole does it on the client, with no extra read.
   - Source: `client/src/lib/tableFilters.ts` (`tableFiltersFrom`, `withTableFilters`), `client/src/lib/tableSort.ts` (`sortFromUrl`, `withUrlSort`); `client/src/features/participants/directorySort.ts`.
- **T5. Empty and no-match states.** When filters leave nothing, the table body says so in one line ("No invites match your filters."), on desktop and phone, and the search, funnels and pills stay with Clear filters (W11). An unfiltered empty table says what is empty and what to do next. On desktop the count reserves the width of its longest text; on phones Clear filters stays at the right edge as the count changes (#530). Only one count renders, for the layout the screen shows, since it is a live region.
   - Source: W11; `client/src/pages/Participants.tsx`.

## Copy and wording (W)

- **W1. Use plain, short words with one noun per concept.** "Participant", never "yuvak", in the UI. A control and its pill/label use the same words ("Angat excluded" in both).
   - Source: PR #394; PR #513.
- **W2. Participant-facing copy** never says "attendance" (say "check in" / "checked in"), never uses staff words (host, admin, attempt, record; say "the activity closes"), and is polite ("Please", "Sorry, we couldn't…").
   - Source: `client/src/AGENTS.md` (#201 participant mobile, user decision 2026-10-28); PR #353.
- **W3. No em dashes in UI text; use a hyphen, comma or colon.**
   - Known gaps: `client/src/components/AnalyticsControls.tsx` (between "participants" and the count) and `client/src/components/layout/BrandPanel.tsx`.
   - Empty values are never an em dash. Detail views and settings say "Not set" (or "None" where nothing is the normal answer). Dense tables and number cards show an en dash "–" with an accessible "None" label (`aria-label`, or visually hidden text). A value that is really zero shows "0".
   - Known gaps (em dash placeholders): `client/src/components/DetailRow.tsx`, `client/src/components/AnalyticsControls.tsx`, `client/src/pages/ViewSabha.tsx`, `client/src/pages/Dashboard.tsx`, `client/src/pages/EventLive.tsx`, `client/src/pages/ActivityForm.tsx`, `client/src/pages/ActivityHost.tsx`, `client/src/pages/Signup.tsx`, `client/src/pages/Pradesh.tsx`, `client/src/pages/ParticipantDetail.tsx` (stat cards), `client/src/pages/Participants.tsx` and `client/src/pages/BulkImport.tsx`.
   - Source: `client/src/AGENTS.md` (#201 participant mobile); PR #682; product decision 2026-12-15 (empty values).
- **W4. Server error text is for staff and never reaches participants.** Every check-in code a participant can hit has its own copy; technical failures say "please try again". Never show "Failed to fetch". Name the real cause ("The server could not be reached. Check your connection and try again.", not "invite invalid").
   - Source: `client/src/AGENTS.md` (#201 participant mobile, `checkInMessage.ts`); PR #530; PR #631.
- **W5. Inline text is limited to** one line of status, error or empty state, a section subtitle, the required-fields legend, disclosures the reader must act on ("This browser will remember you for 30 days", "You can't change your answers after submitting"), and the rank-timing explanation on the own-rank and participant-detail cards. Put other descriptions in an InfoTip as much as possible (C4, W13).
   - Source: `client/src/AGENTS.md` (#201 participant mobile, #363 InfoTip); PR #466.
- **W6. Copy never contradicts the screen.** Don't show "No need to refresh" above a Refresh button. A chart and a card that say "on time" use the same rule. A pending state that says it updates itself actually updates.
   - Source: reviews on PR #466, PR #475 and PR #491.
- **W7. Link and button text says what happens** ("view who missed", not "view"), wherever text is needed (W12).
   - Source: PR #515.
- **W8. Error lines are short and say what to do** ("CSV download failed. Try again.").
   - Source: review on PR #482.
- **W9. Phone numbers are always shown formatted, never as raw E.164.** Shared desks mask a number to its last 4 digits.
   - Source: PR #499; PR #708.
- **W10. English UI, with Gujarati phrases kept as they are.** The greeting uses "bhai" for male, "ben" for female, and no honorific or emoji when gender is missing or unrecognized; it has no "!". Its wording lives only in `shared/greeting.ts`, following `docs/behavior-contract.md` (check-in greeting honorific, #694). Gujarati script is split by grapheme (`Intl.Segmenter`), never by code unit.
    - Source: `docs/behavior-contract.md` (check-in greeting honorific, #694, product decisions 2026-12-13); PR #700.
- **W11. Empty states say what is empty and what to do next, in one line.** A filtered list keeps its filters visible, so the person can change them.
    - Source: `client/src/AGENTS.md` (Teams #91, Loading #324).
- **W12. Prefer icons without text.** Use a clear icon alone wherever its meaning is obvious, and add a text label only where the icon alone would be ambiguous or the action is the screen's main one. An icon-only control still has an accessible name and a tooltip (A5).
    - Source: product decision 2026-12-15.
- **W13. The UI explains itself.** Make the layout, icons and labels clear enough that a screen needs little or no description; put remaining descriptions into an (i) `InfoTip` as much as possible (C4). The rank-timing explanation stays inline on the own-rank and participant-detail cards, alongside the other exceptions in W5.
    - Source: product decision 2026-12-15.

## Feedback and states (F)

- **F1. Loading uses skeletons shaped like the content, inside one `role="status"` with an `aria-label`. Never show the empty state while loading.** Spinners are only for buttons, small inline waits, uploads, Presentation mode, the map and the Leaderboard generator.
   - Known gaps: a few pages still show "Loading…" text.
   - Source: `client/src/AGENTS.md` (Loading, #324); PR #326.
- **F2. Every failed load offers Try again; nothing spins forever.** Hide Try again when retrying can't help (an ended sabha, the wrong side). A transient refresh failure keeps the data already shown; a 401 or 403 clears it.
   - Source: PR #326; PR #457; reviews on PR #338 and PR #340; `client/src/AGENTS.md` (#377 Live, envelope reads).
- **F3. No flashes.** Show "Verifying…" or "Checking your invite…" only after about 400 ms. No blank or spinner-only frame between steps. Show cached data at once, then refresh it in the background.
   - Source: PR #584; PR #528; reviews on PR #616 and PR #603; `client/src/AGENTS.md` (heavy staff screens).
- **F4. No optimistic updates.** Every change waits for the server before the screen shows it: check-in shows "checked in" only after the server confirms, and deletes, Start/Stop, attempts, form saves and bug-report triage status do the same. Gift rows update in place once the server confirms, without a reload.
   - Why: an optimistic change would show something that may not be true.
   - Known gaps: bug-report triage status changes before the server answers (`onMutate` in `client/src/pages/BugReports.tsx`).
   - Source: product decision 2026-12-15 (no exceptions); `docs/behavior-contract.md` (Transport And Retry Contract, check-in success states); `client/src/AGENTS.md` (optimistic updates); PR #486.
- **F5. Success shows where the change is visible.** When the change is on screen (a row updates, a confirmation line appears), that is the feedback. Use a toast only when the action leaves the screen or its effect is off-screen. A single action never gets both a toast and an inline line.
   - Known gaps: the toasts in `client/src` (about 66 calls) have not been checked against this rule.
   - Source: product decision 2026-12-15.
- **F6. Busy buttons keep their width and set `aria-busy`.** Text buttons show a pending label ("Deleting…"); icon-only controls show a spinner in place of the icon and keep their accessible name, as in the gift action. Use `disabled`, except for controls that keep focus through phases: use `aria-disabled` as in A4.
   - Source: `client/src/components/ConfirmDeleteDialog.tsx`; `client/src/AGENTS.md` (#79 gift action); PR #482.
- **F7. Live screens update on their own, so nobody needs a Refresh button.** Each uses the mechanism its contract specifies, with polling as the fallback where push is wired. See `docs/behavior-contract.md` (participant live state) and `client/src/AGENTS.md` (activity attempt page) for screens that poll.
   - Source: `client/src/AGENTS.md` (#201 Quiz, live push); `docs/behavior-contract.md` (participant live state).
- **F8. Motion respects reduced motion.** CSS animation ends in 0.01 ms; script-driven motion checks the media query itself; charts don't animate.
   - Source: `client/src/index.css`; `client/src/AGENTS.md` (Motion).

## Forms and flows (Fo)

- **Fo1. Field errors.** Each error sits under its field, with `aria-invalid` and `aria-describedby`. On submit, show every error at once and focus the first invalid field. A top banner is only for errors no field owns. `client/src/pages/TeamForm.tsx` is the reference.
   - Source: `client/src/AGENTS.md` (form errors, user decision 2026-10-23).
- **Fo2. Required fields are marked `*`, with a visible "Fields marked * are required" legend.**
   - Source: `client/src/pages/SabhaForm.tsx`; `client/src/AGENTS.md` (#363 InfoTip).
- **Fo3. Irreversible or destructive actions go through `ConfirmDeleteDialog`.** The dialog states exact counts ("Archive and unassign 4") and the consequence. Confirm is the only button that writes; Cancel, Esc and the scrim dismiss. It stays open while pending. Never use `window.confirm`. Archiving an ordinary person is immediate; archiving an assigned karyakarta needs confirmation (Fo5).
   - Known gaps: `window.confirm` in `client/src/pages/TeamDetail.tsx`, `client/src/pages/Activities.tsx` and `client/src/pages/BulkImport.tsx`.
   - Source: `client/src/components/ConfirmDeleteDialog.tsx`; `client/src/AGENTS.md` (participant archive rule); review on PR #405.
- **Fo4. Final, one-way submits disclose it before the press** ("You can't change your answers after submitting").
   - Source: review on PR #466.
- **Fo5. Reversible state changes still confirm when they affect other people** (for example archiving an assigned karyakarta). Close registration confirms too: it is final, and no one can register through that form again (decision 2026-12-10). Archiving an ordinary person is immediate.
   - Source: PR #682; `client/src/AGENTS.md` (participant archive rule).
- **Fo6. A refused submit keeps what was typed.** A double submit is ignored (idempotency key). A stale edit (412) offers "Reload to see their change", never a silent overwrite.
   - Source: PR #530; PR #614; `client/src/AGENTS.md` (Teams, #91).
- **Fo7. Skip steps that have nothing to do, and never trap someone on a form they can't use.**
   - Source: reviews on PR #335 and PR #510.
- **Fo8. A page someone may not use redirects to their home, with no access-denied screen.** An admin whose Dashboard overview read is refused goes to `/sabhas` instead, so the refused read does not repeat. Refused actions such as upload and Start/Stop explain why. Write buttons are hidden when `can()` / `canWriteTarget` says no.
   - Source: `client/src/AGENTS.md` (redirects and `can()`, user decision 2026-10-15).
- **Fo9. No autofocus on phone entry screens that show content above the field** (check-in, register): the keyboard would hide the poster. Form-only screens such as Staff sign in keep it.
    - Source: #672; PR #510 (Staff sign in); product decision 2026-12-15.
- **Fo10. Count the clicks and minimise them.** When building or reviewing a flow, count the taps from the screen a person starts on to the task done, and remove every one that is not needed: skip steps with nothing to do (Fo7), prefill known values, and put the common action on the first screen. A PR that adds or changes a flow states its click count.
    - Source: product decision 2026-12-15.

## Accessibility (A)

- **A1. Text contrast is at least 4.5:1.** The tokens pass on white and canvas (muted `#7a6e60` is 4.97:1 on white and 4.81:1 on canvas; primary is 5.18:1). Put muted text only on white or canvas, or use `sp-text-secondary`.
   - Known gaps: muted text on `sp-inset` (`#f1eadc`) is 4.15:1, as in the inactive `ViewSwitch` tab (`client/src/components/ViewSwitch.tsx`) and about 9 other files.
   - Source: WCAG 2.2 AA; ratios computed from `client/src/index.css`.
- **A2. Non-text marks (chart series, borders that carry meaning) are at least 3:1.**
   - Known gaps: chart color `#b8ab98` is 2.25:1 on white (`client/src/components/AnalyticsControls.tsx`).
   - Source: WCAG 2.2 AA.
- **A3. A visible focus ring on every house control: `focus-visible:ring-2 ring-sp-border-focus ring-offset-2`.**
   - Known gap: the base `Button` uses `ring-1` (`client/src/components/ui/button.tsx`).
- **A4. Focus never drops to `<body>`.** Closing a dialog returns focus to the control that opened it. Use `aria-disabled`, not `disabled`, for a control that keeps focus through phases. A state change (Stop, a closed quiz) moves focus to its heading or primary action.
   - Source: PR #455; PR #486; PR #530; `client/src/AGENTS.md` (#201 Quiz closed).
- **A5. Every control has a name, and screen readers hear each thing once.** Icon-only buttons get `aria-label` and a tooltip. Don't add an `id` or `aria-describedby` to InfoTip content. Tabs use `role="tab"` with `aria-selected`; toggles use `aria-pressed`.
   - Source: `client/src/AGENTS.md` (#363 InfoTip); PR #420; PR #495; `client/src/components/ViewSwitch.tsx`; #683.
- **A6. Full keyboard use.** Comboboxes take arrows, Enter and Esc, and Tab moves on. Tooltips open on focus.
   - Source: review on PR #479; `client/src/AGENTS.md` (#363 InfoTip).
- **A7. Reduced motion and target size:** see F8 and P7.

## Latency (Lt)

- **Lt1. Every screen and action is usable within 200 ms on the user's side, unless a row in the [Latency exceptions](behavior-contract.md#latency-exceptions) table allows more.** The cold open of a phone is one such row (500 ms p75); everything after the first screen keeps 200 ms.
   - Known gaps: most screens have not been shown to meet it; cold opens, in-app navigation to a screen whose data is not prefetched, and the first Dashboard load for a location were over it in November 2026 samples.
   - Source: product decision 2026-12-15.
- **Lt2. User-side latency runs from the person's input to the first paint where the result can be used.**
   - Input is a tap, click or key; for a cold open it is the page's navigation start.
   - A screen is usable when the content the person came for is on screen and responds to input. A skeleton, a spinner, "Verifying your identity…" or the app shell alone does not count. Below-the-fold sections may settle later, each in a stable skeleton (L11).
   - An action (save, check-in, Start/Stop, submit) is usable when its confirmed outcome shows: success, or a refusal or error that names the problem (F4).
   - Instrumented actions are measured this way as `ActionMs`: from the input event's time (a QR check-in from the page's navigation start) to the first paint after the result shows, through every request and local step between, cached screens included. A refusal or error that names the problem ends the action too, with `Outcome` `error` on its log line (`ok` for a result), so error timings are counted in the p75 and can be read apart. Each is one of the fixed names in `ACTION_NAMES` (`shared/client-metrics.ts`): `check_in`, `quiz_answer`, `sabha_open`, `event_open` and `participant_search`. A new action is added there, started with `startAction` at its input and ended with `useActionResult` where its result shows (`client/src/lib/clientMetrics.ts`).
   - `participant_search` includes the 250 ms typing pause (`useDebounced`) before the search is sent, because the person waits for it, so its p75 cannot be under 200 ms until that pause shrinks or an Lt4 exception row covers it.
   - For screens and actions not instrumented yet, the proxies stand in: navigation to first content (`ScreenTiming.firstContentMs`) and per-request time from fetch (`ClientTotalMs`). They do not capture local work before fetch, multi-request actions or cached screens.
   - Known gap: every other action is not instrumented yet and is follow-up work; planned alarms and Usage will show the proxies for them under their real names (Lt16, An7). Among them: a host's activity Start and Stop, starting a quiz, opening a participant, creating or editing a sabha, event or participant, invites and role changes, exports, and a check-in from an activity's or event form's QR, which shows its result in place. A check-in's registration form is timed from its submit handler, after the form's validation, not from the tap.
   - Source: product decision 2026-12-15.
- **Lt3. The budget is judged at p75 of real users, per screen and per action, over 28 days, with phone and desktop judged separately.** Local runs (Lt17) gate PRs at the same number; production real-user numbers decide whether a screen or action is in budget.
   - Why: one run proves little, p95 is too noisy at Sparsh's traffic, and p50 hides half the people.
   - `ActionMs` is dimensioned by `Device` (`phone` below 768 px wide, as P7, or `desktop`) and `Load` (`cold` for a check-in timed from the page's start, so the cold-open exception is judged apart).
   - Known gaps: the screen and request proxies carry no phone or desktop dimension (only a network class in the log line). Actions not instrumented yet (Lt2) cannot be judged against the budget in production; the alarms and Usage proxies do not decide it.
   - Source: product decision 2026-12-15.
- **Lt4. A documented exception is a row in the one [Latency exceptions](behavior-contract.md#latency-exceptions) table in the behavior contract**, and nowhere else. The row names the screen or action, why 200 ms is impossible, the budget it meets instead with its measured p75, what the user sees meanwhile, who decided it, and what would remove it.
   - A reason is physical or a product decision: a network round trip the product needs, password hashing, an external service, or generating a file. "The query is slow" is never a reason.
   - A PR that adds or widens an exception changes the table in the same PR.
   - Source: product decision 2026-12-15.
- **Lt5. Make the app itself fast, with no caching tricks and no device copies.** The browser keeps API answers only in memory within one tab; the one persisted exception is the last verified session snapshot, which holds no mobile or email. The edge caches only app files and shared non-personal data. A slow screen is fixed with fewer, leaner requests and a faster server, never a longer cache.
   - Source: `docs/behavior-contract.md` (Page Reads, client latency).
- **Lt6. Each screen's endpoint returns exactly what the screen shows.** No whole roster is sent just to fill a card or pick a default.
   - Source: `docs/behavior-contract.md` (Page Reads); `docs/dynamodb-design.md` (stored answers).
- **Lt7. One round of requests per screen, started as early as possible.** The page code starts beside the session read, the opening screen's reads start from the last session, visible navigation targets preload after the screen settles, and a press or touch starts the target's code and first reads. Pages never suspend (React 19 adds a 300 ms reveal delay). A new screen exports its first-read query options so they can be prefetched.
   - Why: every serial round trip costs a phone about 57-130 ms.
   - Source: `client/src/AGENTS.md` (`lazyPage()` routes, first visits); `docs/behavior-contract.md` (Page Reads, client latency).
- **Lt8. Read live; store an answer only where the live read cannot meet the target, with numbers in the PR.** A stored answer is prebuilt when its data changes, never computed on a first read. Data that stops changing is counted once, on write.
   - Source: `server/AGENTS.md` (Stored answers); `docs/dynamodb-design.md` (stored answers).
- **Lt9. Freshness comes from triggers, never timers.** The write starts the rebuild (DynamoDB Streams) and pushes the change to open screens. No every-minute, nightly or daily job.
   - Source: `docs/behavior-contract.md` (Continuity, decisions 2026-11-14).
- **Lt10. Writes are confirmed by the server and kept short.** Nothing is optimistic (F4). A check-in request writes only the mark; the board, log, points, counters and pushes run from the change feed. Any new write that fans out does the same: it writes the minimum in the request and moves the rest to the stream.
   - Source: F4; `docs/behavior-contract.md` (check-in success states); product decision 2026-12-15.
- **Lt11. No artificial waits.** No minimum spinner time, no fixed delay before showing data, and no throttle that holds a ready answer. Delaying only a progress label, so it does not flash (F3), is not a wait.
   - Why: a 900 ms hold on the leaderboard was one of the largest single costs found in November 2026.
   - Source: product decision 2026-12-15.
- **Lt12. Each read route's server handler time is at most 50 ms at p95**, from the `Latency` field of its measurement record (`script/measure.sh routes`, only for the Lt21 server-testing cases).
   - Why: the phone's network alone takes 57-130 ms a call, so the server must leave room for it inside 200 ms.
   - Known gaps: routes have not been checked against 50 ms one by one; November 2026 production handlers ran at p50 12-91 ms, so some read routes are likely over.
   - Source: product decision 2026-12-15; `DEVELOPMENT.md` (Measurements).
- **Lt13. Every request and screen is measured automatically, and new code never escapes it.** API calls go through `fetch` on the app origin, so `clientMetrics` times them. New pages are registered in `shared/client-routes.ts`, or they are labelled `other`. Server calls to other services are wrapped with `timeCall` or `timeCommands`, and background work runs under `timedJob` or `timedStreamBatch`.
   - Source: `client/src/lib/clientMetrics.ts`; `server/lib/metrics.ts`; `client/src/AGENTS.md` (`lazyPage()` routes); `docs/behavior-contract.md` (failure metrics).
- **Lt14. Recording never slows the user.** No extra request or database write on the user's request path. Timings are read from clocks and Resource Timing after the paint, and sent in a batched beacon when the browser is idle or the tab is hidden.
   - Source: `docs/behavior-contract.md` (failure metrics).
- **Lt15. A PR that changes what a screen loads, or a write path, states before and after numbers** (p50 and p95) for the screens and routes it touches, from local runs using the production build, staging-sized data, throttling and calibrated factors (Lt17-Lt19). Server-side measurements, including `script/measure.sh routes`, are reserved for the Lt21 cases. A PR on the check-in or quiz path also runs the load tests (Lt21). Other PRs need no numbers. Once a month, someone reviews the Usage Latency section (An7) for proxies over the corresponding budgets.
   - Source: product decision 2026-12-15; `server/AGENTS.md` (Stored answers).
- **Lt16. Latency shows in the app and alarms.** The Usage page shows per-action tap-to-result time (`ActionMs`) for the instrumented actions and the existing proxies under their real names for the rest (An7). A production alarm fires when an instrumented action's daily p75 `ActionMs`, per device, is over its budget, and, for screens and actions not instrumented yet, when daily p75 navigation-to-first-content per screen or per-request time from fetch per route is over the corresponding budget; these proxies do not measure complete actions (Lt2).
   - Known gaps: no latency alarm exists yet (the deployed alarms cover failures only; alarms live in the infrastructure repository, `DEVELOPMENT.md`), and the `ActionMs` alarms are follow-up work there; Usage has no Latency section.
   - Source: product decision 2026-12-15.
- **Lt17. Local latency checks run like production.** Run the production build (`npm run build`, `npm start`), not the dev server, against a staging-sized copy of the data in DynamoDB Local, on a quiet machine, with the browser throttled to 4G and a 2.5x CPU slowdown.
   - Why (measured in November 2026, lab against staging): data size dominates (the Dashboard took 100 ms on fixture data and 812 ms on staging, at 2.3 times the people and Lambda's CPU); the dev server loads about 130 unbundled modules while production serves one bundle from the CDN; and a busy host inflates local times.
   - Known gaps: no tool copies a staging DynamoDB table into DynamoDB Local yet (`npm run store-copy` copies only from PostgreSQL).
   - Source: product decision 2026-12-15.
- **Lt18. PRs gate on structural counts**, which are the same locally and on the server for the same data: requests per screen or action, serial depth (requests that wait on one another), items and KB read, and response bytes. Each screen and action stays within count budgets that make 200 ms reachable; for example, its serial depth times the phone's 57-130 ms round trip must fit the budget.
   - `tests/latency-budgets.json` holds these count budgets for every API route and every screen, checked by the HTTP suites and `npm run test:browser:page-reads` (`DEVELOPMENT.md`, Latency budgets).
   - Source: product decision 2026-12-15.
- **Lt19. Estimate server and user-side latency from local runs with calibrated factors kept in one file in the repo.** Server time is about local CPU time times a CPU factor (2.5 to start) plus database time from real per-operation times, never DynamoDB Local's write times. User-side time is about server time plus the phone round trip times serial depth, plus the bundle on a cold open.
   - Why (measured in November 2026, lab against staging): a Mac runs app code about 2-2.6 times faster than Lambda; DynamoDB Local reads (1-5 ms) are close to real, but its `TransactWriteItems` takes about 80 ms against about 12 ms on DynamoDB (a check-in took 113 ms locally and 84 ms on staging); the phone's network adds 57-130 ms per serial round trip.
   - The starting factors come from a few calibrations only; the first calibration run (Lt20) sets the real values.
   - The factors, server-side and the round trip per screen width, are the `estimate` block of `tests/latency-budgets.json` (`DEVELOPMENT.md`, Latency budgets). Known gap: a screen's user-side estimate leaves out the bundle on a cold open.
   - Source: product decision 2026-12-15.
- **Lt20. Calibrate monthly, and investigate every outlier.** Each month the factors are checked against production real-user p75 per screen and action: `ActionMs` per action and device for the instrumented actions (Lt2), and the screen proxies for the rest. An outlier is a screen or action whose production p75 differs from its local estimate by more than 30%, or that misses its budget while its local estimate passes. Each outlier is investigated and then either fixed or the factors are updated.
   - Known gaps: actions not instrumented yet (Lt2) have no real-user p75, so calibrating their factors waits on them (follow-up work).
   - Source: product decision 2026-12-15.
- **Lt21. Testing on servers is reserved for calibration (Lt20), load tests on the hot write paths (check-in and quiz, at the largest scale already proven) and investigating outliers.** Day-to-day PR checks are local (Lt17-Lt19).
   - Why: server runs cost money and time.
   - Source: product decision 2026-12-15.

## Product analytics (An)

- **An1. Every new feature ships with its usage and latency analytics in the same PR, and they show on the Usage page** (behind the `usagePage` feature flag), aggregate only, within each viewer's scope.
   - Usage follows An2-An6 and appears as its own feature section (An9), served by `GET /api/v1/analytics/product` (`server/modules/product-metrics`) and shown in `client/src/pages/Usage.tsx`.
   - Latency is its key actions' tap-to-result timing: each new key action gets a fixed `ACTION_NAMES` entry, a start at its input and an end where its result shows (Lt2). Its screens use the existing proxies. The feature lists its screens and key actions for the Latency section (An7).
   - Update the Usage entry in `docs/behavior-contract.md` (App Shell) in the same PR.
   - Source: product decision 2026-12-15.
- **An2. What a feature records.**
   - How often: the count of its key action over the last 28 days, such as sabhas created, forms submitted or exports downloaded.
   - Who: distinct people, and people by role.
   - Completion: for any flow with a start and an end, both counts from one cohort, so the rate never goes over 100% (as activity attempts do).
   - Drop-off: for a multi-step flow, the count reaching each step.
   - Latency: its key actions' tap-to-result timings (`ActionMs`) and its screens' proxy timings (Lt2, An7).
   - Known gaps: only `screen.view` exists as an event, so there are no action events, flow steps or drop-off yet.
   - Source: product decision 2026-12-15; `docs/behavior-contract.md` (Usage).
- **An3. Count records the feature already writes; add an event only for what no record shows.** If an attempt, response or mark exists, count it rather than recording the action twice. An event is for things with no record: opening a dialog, starting a flow and leaving it, using a filter.
   - Source: `docs/behavior-contract.md` (Usage: "derived from records the app already writes").
- **An4. Event names are `<feature>.<action>`**, lower case, matching `^[a-z][a-z0-9_.]{2,63}$` (as `screen.view` does), for example `quiz.start` or `export.download`. Each name is added to `PRODUCT_EVENT_NAMES` (`shared/product-events.ts`); anything else is dropped. Labels are route templates only. Measurement metric names are PascalCase with a unit suffix: `...Ms` for times, a bare noun for counts (`ClientTotalMs`, `JobMs`, `StoredAnswerBuildFailed`).
   - Source: `shared/product-events.ts`; `server/lib/metrics.ts`; product decision 2026-12-15.
- **An5. Counts, never member data.** Events carry a name, a route template and a time. The server stamps identity, role, mandal and side from the session participant, or the attendee-cookie participant when there is no session participant, never from the body, and never stores props. Query strings, hashes, ids and tokens never leave the browser. Usage shows aggregates inside the viewer's mandal and side scope, and latency records carry no user id. The one named list on Usage, refused check-ins, is a decided exception and hides titles the viewer can't see.
   - Source: `docs/behavior-contract.md` (Usage, failure metrics).
- **An6. A feature's analytics follow its flag.** A work-in-progress feature ships behind a flag that is off by default (C9), and its analytics ship with it. While the feature's flag is off for the viewer, its Usage section is hidden. Recording follows the `productEvents` flag, like screen views.
   - Source: C9; `docs/behavior-contract.md` (Usage).
- **An7. Usage has a Latency section.** It shows p50 and p75 over the last 28 days, phone and desktop, against the 200 ms budget or its Lt4 exception. Each feature's section links to its relevant rows. The section loads on its own, so it never slows the rest of Usage. It reads `ActionMs` (tap to result, by action and device) for the instrumented actions, and for screens and actions not instrumented yet it reads and labels the existing CloudWatch proxies: `ScreenFirstContentMs` is navigation-to-first-content per screen, and `ClientTotalMs` is per-request time from fetch per route; neither captures local work before fetch, multi-request actions or cached screens (Lt2).
   - Known gaps: the section does not exist; the actions Lt2 lists are not instrumented yet; the proxies have no phone or desktop dimension (Lt3).
   - Source: product decision 2026-12-15.
- **An8. Usage reads stored counts, not raw records.** Feature counts and summaries are counted on write, or rolled up by the write's trigger (Lt8, Lt9), so the Usage read meets Lt1 itself.
   - Known gaps: every Usage load recounts raw records (`server/dynamo/productMetrics.ts`, its own "shortcut" comment).
   - Source: Lt8; product decision 2026-12-15.
- **An9. A feature section follows one shape:** a heading with the feature's name, then rows for count, people, by role, completion and drop-off where they apply, and links to its latency rows. It has the same loading, empty and error states as the rest of Usage (F1, F2, W11). Every metric's definition goes into the Usage entry of `docs/behavior-contract.md` in the same PR.
   - Source: `client/src/pages/Usage.tsx` (feature rows); product decision 2026-12-15.
- **An10. Usage shows "used the app" (anyone with a screen view) beside "checked in".** The check-in measure of an active person stays as it is.
   - Known gaps: Usage counts a person as active only through a check-in.
   - Source: product decision 2026-12-15.

## Usage analytics (U)

- **U1.** Moved to An1 (usage) and An7 (latency on Usage).
- **U2.** Moved to Lt1-Lt4 (the 200 ms budget, how it is measured and judged, and where exceptions are documented) and Lt15 (numbers in PRs). Exceptions now go in the behavior contract's Latency exceptions table, not on a line in `client/src/AGENTS.md`.

## Review checklist

Run on every UI PR, and cite the codes in findings. Items 18-24 also apply to any PR that adds or changes a screen, an action, a route or a feature.

1. Checked at 390 px and 1280 px: the page viewport does not scroll sideways at 390 px, though contained controls may scroll inside themselves; long text wraps, except table cells clamp to two lines with the full value in a `title` and never cut mid-word, and the top navigation and participant header truncate the signed-in person's name with the full name in its tooltip and account menu. Participant and karyakarta screens are built phone first, and the check-in fits one phone screen (L9, P1, P2, P9, P10, P12).
2. Only tokens: no raw hex, spacing on the scale (half steps only in chips and badges, sizing math with a why comment), and dialogs at the one width (L1, L6, C5).
3. Cards use `Section` or the card class with `p-5`, cards side by side share one height, narrow pages use the shared width and left edge, and the page rhythm is 32/24 px (L3-L5, L7). Spacing audit PRs carry 390 px and 1280 px before/after screenshots (L3).
4. House components and `ui/button` are reused, reusable UI lives in the component library with its spec line, and each action has one control (C1-C3, C7, C10).
5. On phones, forms pin the action bar, the back app bar shows, and the FAB covers nothing (P4-P6).
6. Tap targets are at least 44 px on phones and 24 px elsewhere, and phone inputs are 16 px (P7, P8).
7. Loading is a skeleton shaped like the content: no empty-state flash, no layout shift, no endless spinner (F1, F3, L11).
8. Every failed load has Try again, unless retrying can't help; an empty state says what is empty and what to do next (F2, W11).
9. Nothing is optimistic: every change, including check-in and bug-report triage, shows only after the server confirms (F4).
10. Success shows inline where the change is visible, a toast only when the effect is off-screen, never both (F5).
11. Destructive or irreversible actions and reversible changes affecting other people are confirmed; use `ConfirmDeleteDialog` with exact counts, never `window.confirm`. Archiving an ordinary person is immediate; archiving an assigned karyakarta needs confirmation (Fo3, Fo5).
12. Field errors sit under their fields with `aria-invalid`, and the first one gets focus; phone entry screens with content above the field don't autofocus (Fo1, Fo9).
13. Copy uses plain words and one noun per concept. Participant screens say no "attendance" and no staff words, there are no em dashes, and empty values follow W3 ("Not set" or "None", an en dash with a "None" label in dense tables and number cards, "0" for zero) (W1-W3).
14. Icons stand alone where their meaning is clear, each with an accessible name and tooltip; text appears only where needed (W12, A5).
15. The screen explains itself, descriptions go in an InfoTip as much as possible, and the copy never contradicts the screen. The rank-timing explanation stays inline on the own-rank and participant-detail cards (C4, W5, W6, W13).
16. The clicks for each task were counted and every unneeded one removed; the PR states the count for a new or changed flow (Fo10).
17. Text contrast is at least 4.5:1 and marks 3:1; focus is visible and never drops to body (A1-A4).
18. Every screen or action the PR adds or changes is usable within 200 ms at p75 (phone over 4G and desktop), or the PR adds its row to the behavior contract's Latency exceptions table (Lt1-Lt4).
19. A PR that changes what a screen loads or a write path gives before and after p50/p95 from local runs set up like production; a check-in or quiz path PR also runs the load tests (Lt15, Lt17, Lt19, Lt21).
20. Structural counts stay within budget: requests, serial depth, items and KB read, response bytes; the screen makes one round of requests and its endpoint returns only what it shows; a new page is registered in `shared/client-routes.ts` and exports its first-read query options (Lt6, Lt7, Lt13, Lt18).
21. Read routes stay at or under 50 ms handler p95; no device copy of per-person data, fan-out work runs from the stream, no artificial waits, and nothing is counted on read that could be counted on write, with numbers for a stored answer (Lt5, Lt8, Lt10-Lt12, An8).
22. A new feature records its usage (count, people, by role, plus completion and drop-off for flows), shows it in its own Usage section with its latency rows, and defines its metrics in the behavior contract (An1, An2, An7, An9).
23. New events reuse existing records where possible, are named `<feature>.<action>` and allowlisted, carry no member data, ids or free text, and follow the feature's flag (An3-An6).
24. Specs are updated in the same PR (this file, `client/src/AGENTS.md`, the behavior contract) for any rule the PR changes.
25. Every table filters and sorts like Participants: a search with the count and Clear filters, header funnels with counted values and pills, sortable headers on desktop, Sort by and the Filter sheet on phones, the state in the URL, server-side for paged lists, and a no-match line that keeps the filters (T1-T5).
