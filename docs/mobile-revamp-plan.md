# Mobile UI revamp plan (staff and admin)

Checked at 390 × 844 on `/admin`, `/admin/setup/games`, `/admin/people/attendees`, `/admin/ledger`, `/kitchen`, `/desk`.
The attendee shell (`AttendeeShell`, bottom tab bar) is already phone first and is out of scope.

## What is wrong today

1. **Staff header is 349 px tall on a phone** (`StaffShell`, `client/src/pages/staff.tsx:56`). The nav is `flex-wrap`, so six links stack in a column beside the title, and "Log out" wraps to its own line. Over 40% of the screen goes before any content, on every staff page.
2. **Admin has two stacked sideways scrollers** (`AdminNav` and `SectionedTab`, `client/src/pages/admin.tsx:31,53`). At 390 px "Setup" is cut off in the first row and "Guide and map" in the second; nothing tells you there is more. A staff "Admin" link + admin tabs + section chips is three levels of nav on one screen.
3. **Wide tables scroll inside their card**: Attendees is 641 px in 316 px, Ledger 517 px in 356 px. Breaks T1/T3 (phone cards with Sort by) and makes row actions hard to reach.
4. **Nested cards on Setup › Games** (card inside `Section`) eat ~40 px of width on a phone.

## Plan

### 1. Staff shell: compact top bar + bottom tab bar on phones (biggest win)

- Below `md`: a 56 px sticky top bar with the app name, the current page title, and an account button (name + Log out in a small menu, P10).
- Below `md`: staff links move to a fixed bottom bar, the same pattern and styling as `AttendeeShell`'s nav (reuse its classes: `grid`, `min-h-14`, icon + label, `pb-safe`). Icons from `lucide-react` (already installed).
- Staff with more than 5 links (admin sees 6): first 4 + "More", which opens a bottom sheet listing the rest. Build the sheet from the existing `ui/dialog` (Radix) with bottom-anchored classes; no new dependency.
- `md` and up: keep today's header, but `flex-nowrap` and name/Log out pushed right, so it stays one row.
- `main` gets bottom padding for the bar on phones, as the attendee shell already does.

### 2. Admin: one nav level on phones

- `AdminNav` (Dashboard, People, Ledger, Messages, Setup) is hidden below `md`; on phones those five are the bottom bar while inside `/admin` (see Decided).
- `SectionedTab` on phones: replace the chip row with a full-width `<select>` ("Section: Games ▾") at 44 px, native, 16 px text (P7, P8). Native select is zero JS and shows every option. Keep the left sidebar from `md` up.

### 3. Tables → phone cards below `md`

- Attendees, Ledger, Kitchen menu, Dashboard games: render a `<ul>` of cards below `md` (`md:hidden` / `hidden md:table`), name + key numbers on top, actions in a row of 44 px buttons.
- One shared `PhoneSortBy` (select + direction button) above the cards, per T3. Search/filters stay where they are.
- Do the two worst first (Attendees, Ledger); the rest already fit at 356 px.

### 4. Spacing fixes

- Setup › Games and Guide and map: drop the inner card border/padding below `md` (`max-md:border-0 max-md:p-0`) so content gets the full width.
- Forms with a primary action (Settings, game edit, place edit): pin the action bar to the bottom on phones (P4).

## Order and size

| Step | Files | Size |
|---|---|---|
| 1. Staff shell | `staff.tsx` (+ small sheet in `components/`) | M |
| 2. Admin nav | `admin.tsx` | S |
| 3. Phone cards | `admin.tsx`, `kitchen.tsx` | M |
| 4. Spacing | `games.tsx`, `guide.tsx`, `admin.tsx` | S |

Each step is its own PR, checked at 390 px and 1280 px (P1), with before/after screenshots.

## Decided

On a phone, inside `/admin` the bottom bar shows the **admin tabs** (Dashboard, People, Ledger, Messages, Setup), and the staff areas (Desk, Orders, Menu, Games, Messages) move into the account menu. Outside `/admin` the bottom bar shows the staff areas. There is only ever one nav row. So step 2's "equal-width tab row" becomes "admin tabs feed the bottom bar", and `AdminNav` is hidden below `md`.
