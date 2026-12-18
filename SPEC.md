# New Year Party App: Spec (draft v10)

Status: draft for discussion. Open questions are at the end.

## 1. Goal

One web app for the party, built around a **token wallet**:
- Attendees get tokens with their paid ticket and win more at carnival games.
- They spend tokens on food, ordered from their phones.
- The kitchen works a live order queue. Game managers award tokens to winners.

Expect around 100–300 people. The kitchen will be the busiest point.

## 2. Roles

| Role | Device | Does |
|---|---|---|
| Attendee | Own phone | Checks their balance, orders food, shows their player QR code at games |
| Desk staff | Laptop at registration | Finds the person, checks their identity, issues their login QR code |
| Kitchen | Tablet or laptop | Manages the menu, works the order queue |
| Game manager | Own phone | Runs the games assigned to them and awards tokens to winners |
| Admin | Any device | Sets everything up: Sparsh sync, staff, games, token amounts, adjustments, reports |
| Display board | TV at pickup | Shows "Preparing" and "Ready" order numbers (read-only) |

Staff log in with their own accounts. One person can hold several staff roles.

## 3. Who can attend: the Sparsh list, plus optional approval

### 3.1 Registrations from Sparsh
- **How it's fetched:** the food app reads the party's registrations with a Sparsh **response access grant**
  (issue #94) through `GET /api/v1/events/:eventId/responses` with `Authorization: Bearer <grant>`. The grant is
  limited to `fullName`, `mobile` and `createdAt` (the registration time, used for the early-bird bonus) and
  expires after the party. Sparsh needs no code change. The precondition is
  that Sparsh's `eventLiveSheet` flag is on globally.
- **When it syncs:** on startup, every 5 minutes, and from a "Sync now" button. The food app works from its own
  copy, so it keeps running if Sparsh is down. A sync never removes anyone.
- **Walk-ins:** desk staff can add a walk-in guest by hand (`source=manual`).
- **What's stored:** `responseId` (null if the person isn't in Sparsh), `fullName`, `mobileKey`, `registeredAt`,
  `source` (`sparsh`, `import` or `manual`), the approval fields in 3.2, and the login and wallet data below.
  Everything is deleted after the event.

### 3.2 Approved list (optional)

Sparsh records registration form responses only. It has no approval step. So approval lives **in this app**, and
it is optional.

- **Admin setting: Require approval (on or off, default off).**
  - **Off:** everyone registered in Sparsh, plus walk-ins, can be checked in.
  - **On:** only people on the approved list can be checked in.
- **Ways to approve someone:**
  1. **Import a file:** `.csv` or `.xlsx`. One library (SheetJS) reads both formats, so there's no custom CSV
     parser.
     - Install SheetJS from its own CDN tarball (0.20.x), **not** the `xlsx` package on npm. The npm package is
       stuck on 0.18.5, which has known security vulnerabilities.
     - Files are parsed on the server, with limits of **2 MB** and **5,000 rows**. Formulas are read as their
       stored values and never evaluated.
  2. **Add by hand:** an admin enters a name and mobile number. This also covers a walk-in at the desk, approved
     on the spot.
- **File format:** a downloadable template with columns `name` and `mobile`. Extra columns are ignored, and column
  names are matched without regard to case. Each mobile number is normalised with Sparsh's `mobileKey`.

**Import flow: upload, preview, confirm.** Nothing changes until the admin confirms. The preview shows:
- **Matched:** the row's number matches a Sparsh registration, so that person is marked approved.
- **New:** the number isn't in Sparsh, so a new attendee is created (`source=import`) and approved. They get no
  early-bird bonus, because there's no registration time.
- **Needs a decision:** the number matches several Sparsh registrations (a shared family phone) and the name
  doesn't settle which one. The admin picks the right person, or skips the row.
- **Rejected:** an invalid number, a missing name, or a row that duplicates another in the same file. Each is
  listed with its row number.

Rules:
- **Imports only add approvals.** They never remove anyone. Importing the same file twice changes nothing.
- **Un-approving someone** is a per-person action, and it's allowed **only before they check in**. After check-in,
  an admin uses **Deactivate** instead (section 4), which ends that person's sessions.
- **Every import is recorded** with who, when, the file name and the counts. Each approval records its source
  (`import:<batchId>` or `manual`) and who made it.

## 4. Attendee login: a personal QR code from the desk

1. At the desk, staff look the person up by name or mobile number and check their identity in person. When
   **Require approval** is on, each result shows **Approved** or **Not approved**, and **Check in** is disabled for
   people who aren't approved. An admin can approve them on the spot (3.2).
2. Staff click **Check in & issue login**. The app creates a random 128-bit login secret for that attendee and
   stores **only its hash** on the server.
3. The screen shows a QR code for `https://<app>/l/<secret>`. The attendee scans it with their phone, and the
   app sets a long-lived session cookie.
4. The link keeps working, so the attendee can scan it again if they lose their cookie. If the phone is lost or
   the link leaks, staff click **Reissue**, which makes a new secret and invalidates the old one and every session
   it opened. **Deactivate** (admins only) ends every session for that person and blocks new ones. Their ledger
   is kept.
5. The first check-in also adds the **starting token grant** to the wallet (section 5).

Why this design:
- **No personal data in the URL.** The link holds only a random secret. A mobile number in a URL ends up in
  browser history, logs and screenshots.
- **A random secret instead of a signed `HMAC(secret, mobile)`:** a random secret can be reissued and revoked
  for one person, and it's no more code.
- **One person per session.** Scanning someone else's QR code switches the phone to that person. Nobody orders
  for another person.

The mobile-number-plus-name login from v2 is **dropped**. It was the weak part of the design.

## 5. Token wallet

Each attendee has one wallet. Every change to it is an **append-only ledger entry**. Nothing is edited or
deleted, and a correction is a new entry.

| Entry type | Created by | Amount |
|---|---|---|
| `ticket_grant` | Desk check-in (once per attendee) | + the base amount |
| `early_bird_bonus` | Desk check-in (once, if eligible) | + the early-bird bonus |
| `game_entry` | A game manager, **before** the play | − the game's entry cost |
| `game_award` | A game manager, after a win | + the game's prize |
| `food_order` | The attendee placing an order | − the order total |
| `refund` | A cancelled or rejected order, or an undone award | ± the reversed amount |
| `adjustment` | An admin only, with a required reason | ± any amount |

Starting tokens (admin settings):
- **Base amount:** the same for every ticket.
- **Early bird:** an attendee whose Sparsh registration time (`createdAt`) is before the **early-bird cutoff**
  also gets the **bonus**. The cutoff is stored as an exact date and time with a time zone.
- **Walk-ins** added at the desk get the base amount only. An admin can still give them the bonus as an
  `adjustment`.
- The desk screen shows the breakdown ("Base 50 + early bird 20") before check-in, so mistakes get caught on
  the spot.
- If the base amount or bonus is changed after check-ins have started, it applies **only to later check-ins**.
  Nothing is recalculated afterwards. An admin fixes earlier grants with adjustments.

Rules:
- **The balance can never go negative.** The wallet item holds the `balance`. Every spend is one DynamoDB
  transaction that combines a conditional update (`balance >= :cost`), the ledger entry and, for food, the order.
- **Each ledger entry records** who made it, when, why, and a link to the order or game.
- **Attendees can see their balance and history live.** No token transfers between attendees.
- **Tokens are digital only.** No physical tokens and no cashing out. Leftover tokens expire with the event.

## 6. Games

### Admin setup, without code changes
- **Each game has:** a name, a booth or location, a description, its assigned game manager(s), and an open or
  closed state.
- **Entry cost:** the number of tokens charged for each play.
- **Prize rule:** either a fixed prize per win, or prizes by placing (for example 1st 10, 2nd 5, 3rd 2).
- **Limits:**
  - **Per-player cap:** the most tokens one attendee can win at this game.
  - **Game budget:** the most tokens this game can award in total. This stops any single game from creating
    unlimited tokens.

### Game manager flow
1. Open the game. Only the games assigned to this manager are shown.
2. **Scan the player's QR code.** The attendee opens **Play** in their app, which shows their **player QR code**.
   The manager scans it with the scanner built into the app. Scanning **starts the play straight away**: the entry
   cost is charged and the manager's screen shows "Ring Toss: Priya S., −5 tokens, play started". The entry is
   charged **before** the game, so a player who loses can't walk away without paying. If the balance is too low,
   the play is refused.
   - **Fallback:** a 5-character player code under the QR code, which the manager can type if the camera fails.
   - **No double charges:** if the player already has an open play at this game, scanning again shows that play
     and charges nothing.
   - The attendee's phone shows each charge live ("−5 tokens, Ring Toss"), so a wrong charge gets noticed at the
     booth and undone.
3. After the game, tap **Won** (or pick a placing) or **Lost**. Each choice closes that play, so a play pays out at
   most once. A loss records nothing more: the entry cost is already gone. Win or lose, the player's balance
   updates live on their phone.
4. **Undo** is available for 5 minutes after an action. It writes a reversing entry. After that, only an admin
   can correct it with an adjustment.

### Why the player QR code is not the login link
The login link gives **full access to an account**. If it were also shown at game booths:
- anyone standing nearby could photograph it, log in as that person and spend their tokens
- every game manager's phone would collect the login secrets of every player it scanned

So the player QR code carries **identity only, never a login**:
- It holds `attendeeId` plus a server-signed timestamp, and **changes every 30 seconds**.
- The server accepts a code no more than 60 seconds old.
- A screenshot can't be used to charge someone else's wallet later.
- Scanning it in a normal phone camera logs nobody in.

The login link is shown once at the desk and is never displayed in the app again.

**Scanner:** the camera scanner uses a small QR decoding library (for example `qr-scanner`). The browser's built-in
`BarcodeDetector` isn't supported in iOS Safari. The scanner needs HTTPS and camera permission, which game managers
grant once during the rehearsal.

### Admin view (per game)
Each game shows the tokens awarded, the remaining budget, the number of plays, and the per-manager history. This
is how unusual awarding stands out.

## 7. Food ordering

1. Browse the menu, priced in **tokens**. Items show dietary and allergen tags, and sold-out items grey out live.
2. Place the order. Tokens are deducted and stock is reserved in the same transaction. The order number appears
   straight away (for example **#042**).
3. Watch the status update live: `Received → Preparing → Ready → Picked up`. When it's ready, the phone vibrates
   and shows "Ready for pickup".
4. The guest can cancel only while the order is `Received`, and the tokens are refunded automatically. Once the
   kitchen accepts it (`Preparing`), it can't be cancelled. The kitchen can reject an order with a reason; that
   always refunds.
5. At pickup, staff check the **number and name**.

**Kitchen:** menu management (name, photo, category, tags, token price, optional stock), a sold-out toggle, an
automatic sell-out when stock reaches 0, a live order queue with sound, pause all ordering, a per-person limit
(for example 1 open order), and item totals.

### Kitchen batch view
A panel next to the order queue that shows **how many of each item are waiting**, so the kitchen cooks in
batches rather than one order at a time.

| Item | Received | Preparing | Total |
|---|---|---|---|
| Fries | 9 | 5 | **14** |
| Samosa | 6 | 3 | **9** |

- Counts cover open orders only (`Received` and `Preparing`) and update live as orders arrive or move on.
- Items are sorted by total, largest first.
- Tapping an item **highlights every order in the queue that contains it**, so the batch can be handed out.
- Orders still move through their statuses one at a time. There's no "batch ready" action, because one order can
  hold items from several batches.

## 8. Broadcasts: announcements and staff messages

Announcements to attendees and messages to staff are **one feature with two audiences**: one table, one screen
to write them, and the same live push.

| | Announcements | Staff messages |
|---|---|---|
| Sent by | Admins | Admins |
| Goes to | Every attendee | All staff, or one role: Desk, Kitchen, or Game managers |
| Example | "Raffle draw at 9 PM at the stage" | "Kitchen closes in 15 min, push the last orders" |
| Read receipts | No | Yes: "Got it" button, and the admin sees "12 of 15 acknowledged" |

- **Message:** plain text up to 280 characters. No images and no formatting.
- **Priority:**
  - **Normal:** shows in the feed and a small banner.
  - **Urgent:** sound, vibration, and a full-width banner that stays until it's dismissed. Use for safety or
    change-of-plan messages.
- **Feed:** attendees have an **Announcements** tab, and staff screens have a **Messages** tab. Messages are
  listed newest first. A phone that reconnects or opens the app late still sees everything sent so far, because
  each feed reloads from the database.
- **Corrections:** a sent message can be **retracted**. It disappears from feeds, and a retraction notice goes out
  live. It can't be edited after sending. To change a message, retract it and send a new one, so nobody reads a
  different version than everyone else.
- Messages are sent immediately. There's no scheduling, so admins send each one at the right moment.
- Every broadcast records who sent it and when.

## 9. Event guide and map

A **Guide** tab for attendees that answers "where is it, and is it open?"

- **Places** are managed by admins without code changes. Each place has a name, a type (game, food, desk, stage,
  restrooms, first aid, other), a short description, a location label, and optional opening hours.
- **Games are listed automatically** from the game setup. Their **Open** or **Closed** status follows the game's
  live state. Other places have a manual open or closed toggle.
- Status changes reach phones live.
- The list is grouped by type, with a filter to show **only what's open now**.
- **Map:** admins upload **one venue map image** (PNG or JPG, up to 5 MB).
  - The image is stored in Postgres, so there's no S3 bucket to set up, and backups already cover it.
  - Each place's **location label** matches a marker drawn on the map image (for example "B4" or "Booth 7").
  - The map has no interactive pins. Attendees pinch to zoom on the image.
  - Draw the markers when the map is made. That's a design task for the organizers, not the app.

## 10. Admin live dashboard

One screen for admins. The server recomputes the figures **every 10 seconds** and pushes them over the admin
WebSocket channel. At this scale these are a few cheap SQL aggregates, so no extra infrastructure is needed.

| Panel | Shows |
|---|---|
| **People** | Checked in vs registered (and vs approved, when Require approval is on), plus walk-ins added |
| **Tokens** | Issued (ticket grants, early-bird bonuses, game prizes, adjustments), spent (game entries, food), and in circulation (the sum of all balances). The circulation figure must equal issued minus spent, and the panel shows a **red warning** if it doesn't |
| **Kitchen** | Orders by status, the **oldest order still waiting** and how long it has waited, orders in the last 15 minutes, and items sold out |
| **Games** | For each game: plays in the last 15 minutes, open or closed, tokens awarded vs budget, and win rate per manager |
| **Broadcasts** | The last message sent, and acknowledgements for the latest staff message |

- Each panel links to its detail screen (the order queue, the game's admin view, the ledger).
- The dashboard is read-only. Every action stays on its own screen, so a stray tap here changes nothing.

## 10a. Screens and target devices

**Mobile first** means it's designed for a phone held in one hand (about 360–430 px wide), and it still works on
larger screens. **Desktop first** means it's designed for a laptop or tablet in landscape, and it only needs to be
usable on a phone.

### Mobile first

| Screen | Who | Notes |
|---|---|---|
| Login landing (`/l/<secret>`) | Attendee | Opened from the desk QR code. Shows "Welcome, Priya" and goes to Home |
| Home | Attendee | Big balance, latest announcement, current order status, shortcuts to Menu, Play and Guide |
| Menu and cart | Attendee | Categories, tags, sold-out items greyed out live, one-thumb "Place order" |
| My order(s) | Attendee | Live status, a cancel button only while `Received`, a full-screen "Ready for pickup" alert |
| Play (player QR code) | Attendee | A large QR code that changes every 30 s, plus the 5-character fallback code. Keeps the screen bright, and the code stays readable in sunlight or at night |
| Wallet history | Attendee | The ledger: grants, entries, prizes, orders, refunds |
| Announcements feed | Attendee | Newest first. Urgent messages show as a full-width banner |
| Guide and map | Attendee | Places grouped by type, an "Open now" filter, and a pinch-to-zoom map image |
| Game manager: my games | Game manager | Only their assigned games, each with an open or closed toggle |
| Game manager: scanner | Game manager | Full-screen camera, a confirmation card ("Priya S., −5 tokens, play started") and a typed-code fallback |
| Game manager: open plays | Game manager | **Won**, placing, and **Lost** buttons, large enough to tap quickly at a busy booth. Undo for 5 minutes |
| Staff messages | All staff | A banner on every staff screen, a **Got it** button, and the feed |
| Send broadcast | Admin | Admins walk the venue, so they need to send an urgent announcement from their phone |
| Staff login | All staff | |

### Desktop or tablet first

| Screen | Who | Notes |
|---|---|---|
| Desk: search, check-in, login QR code | Desk staff | A laptop. The QR code is shown large on screen for the attendee to scan |
| Kitchen order queue and batch view | Kitchen | A tablet or laptop in landscape: the queue on the left, batch counts on the right, large tap targets |
| Kitchen menu management | Kitchen | Forms and photo upload |
| Admin live dashboard | Admin | A grid of panels on a laptop. On a phone, the panels stack into one column for a quick check |
| Admin setup: games, places and map, token settings, staff accounts | Admin | Forms and tables |
| Approved list import (preview and confirm) | Admin | A wide preview table of matched, new, needs a decision, and rejected rows |
| Ledger and adjustments | Admin | Filterable tables |

### Rules for every screen
- Tap targets are **at least 44 × 44 px**. Text is at least 16 px, which also stops iOS Safari from zooming into
  inputs.
- **No hover-only controls**, because phones and tablets have no hover.
- Layouts respect the iPhone notch and home bar (`env(safe-area-inset-*)`).
- Contrast meets WCAG AA. The venue may be dark and bright in different spots.
- Live updates never shift what the user is about to tap. New items animate in above or below, and no button moves
  under a thumb.
- Test on **iPhone Safari and Android Chrome** at the rehearsal.

## 10b. UI design: adapted from Sparsh

The app looks and behaves like Sparsh, so it feels familiar to the same people and staff. Sparsh's design system
is copied in, not rebuilt.

### What to copy from `sparsh/`, and how
These files are **copied into this repo**, not shared as a package. This is a one-off event app, so a shared
library isn't worth building for 7 days of work. If the copies drift from Sparsh afterwards, that's fine.

| Copy | From | Notes |
|---|---|---|
| Theme tokens (colours, radii, shadows, fonts) | `client/src/index.css` | Copied whole: the saffron accent `#c2410c`, the cream canvas `#fdfbf7`, the `sp-*` status colours, `shadow-sp-card` and `shadow-sp-raised`, and the radius scale (6/10/14/20/28). Also the 16 px phone-input rule and the reduced-motion block |
| Fonts | `@fontsource-variable/inter`, `@fontsource-variable/source-serif-4` | Inter for body text, Source Serif 4 for headings, as in Sparsh |
| UI primitives | `client/src/components/ui/` | Only what's needed: button, card, badge, dialog, alert-dialog, input, label, select, switch, textarea, toast, skeleton, tooltip, phone-input, info-tip |
| House components | `client/src/components/` | `Section` / `CARD` (cards), `MobileShell` (phone header), `ViewSwitch` (tabs), `ConfirmDeleteDialog`, `ErrorBoundary`, `SortableHeader` |
| App shell | `client/src/components/layout/Layout.tsx` | The page frame (`max-w-[1440px]`, gutters 16/24/40/80), the phone bottom nav, the back app bar and `MOBILE_ACTION_BAR` |
| Helpers | `client/src/lib/utils.ts` (`cn`), `client/src/lib/csrf.ts`, `client/src/lib/queryClient.ts` | Adapted to this app's API |

Copy only what a screen in section 10a uses. Remove Sparsh-specific parts (mandal switch, roles badge, Gujarati
`Wordmark`, analytics hooks) instead of carrying them along unused.

### Sparsh's UX rules apply here
**`sparsh/docs/ux-rules.md` is this app's UX bar too.** Copy it into `docs/ux-rules.md` and cite rules by their
codes in reviews (for example "P7"). The rules that matter most here:

| Rule | Meaning in this app |
|---|---|
| **P1, P12** Phone first at 390 px | Every attendee and game manager screen in 10a is designed at 390 px first, then checked at 1280 px |
| **P7** 44 × 44 px tap targets on phones | **Fix Sparsh's known gap here:** the copied `Button` gets 44 px heights below `md`. Sparsh's are 36 px |
| **P4** Pinned action bar | "Place order" and the game manager's Won / Lost buttons pin to the bottom of the screen on phones |
| **L1** House tokens only | No raw hex colours or custom radii |
| **L4** One card style | `Section` / `CARD` with `p-5` everywhere |
| **L11** Nothing shifts while loading | Skeletons shaped like the content. The balance keeps its width as digits change |
| **F4** No optimistic updates | This matches the money-safety rules exactly. A balance, order or play changes on screen **only after the server confirms** |
| **F6** Busy buttons keep their width | "Placing order…", "Starting play…" |
| **F7** Live screens update on their own | No Refresh buttons. Live updates arrive over WebSockets (section 11) |
| **Fo3** Destructive actions confirm | Cancel order, Reissue login, Deactivate, Retract message, Undo award, and confirming an import, each with exact counts and consequences |
| **Fo6** A refused submit keeps the input | Double submits are ignored through idempotency keys (section 11) |
| **Fo10** Count the taps | Ordering is at most 3 taps from Home (item, Add, Place order). Starting a play is 1 scan |
| **W2, W3** Copy style | Attendee wording is polite and plain. No staff words such as "ledger" or "adjustment" on attendee screens ("History", "Correction"). No em dashes in UI text |
| **A1–A6** Accessibility | 4.5:1 text contrast (the tokens already pass), visible focus rings, labelled icon buttons, full keyboard use on staff screens |

**Exception:** rule **T1** (filters and sorting on every table) applies to the attendee list, the ledger and the
approved-list import preview. Small fixed tables (batch counts, dashboard panels) don't need filters.

### What's new for this app (in the same style)
| Element | Design |
|---|---|
| **Balance** | A large number in Source Serif 4, with a "tokens" label beneath. A change animates briefly in `sp-success` (gain) or `sp-accent` (spend), with no animation under reduced motion |
| **Player QR code** | Black on pure white inside a `CARD`, at least 240 px square, with the 5-character code below in a large monospace font. Keeps the screen awake (Wake Lock API, where supported) |
| **Order status** | A 4-step progress bar using `sp-*` status colours: Received (info), Preparing (warning), Ready (success), Picked up (muted) |
| **Urgent banner** | A full-width `sp-danger-subtle` bar with `sp-danger` text and an icon, which stays until dismissed |
| **Ledger rows** | A + or − amount in `sp-success` or `sp-text`, with the reason and time. Corrections are labelled clearly |
| **Bottom nav (attendee)** | Home, Menu, Play, Guide, plus More (history, announcements). This uses Sparsh's bottom nav component |

### App name and logo
The app uses **its own name**, set as text in Source Serif 4. It doesn't use the Sparsh Gujarati wordmark, so
nobody confuses the two apps. See open question Q2.

## 11. Technical rules

- **Hosting: our own AWS account**, separate from Sparsh. One CDK stack in TypeScript (the same tool Sparsh's
  `sparsh-cdk` uses), so the whole setup can be rebuilt or torn down with one command.

  | Piece | AWS service | Notes |
  |---|---|---|
  | App | **ECS Fargate**, **2 tasks** (0.5 vCPU, 1 GB each), image in ECR | Two tasks, so a crash or a deploy never takes the app down |
  | Load balancer | **ALB** with HTTPS (ACM certificate) | Supports WebSockets. Idle timeout 300 s, and the app pings every 30 s |
  | Database | **RDS Postgres**, `db.t4g.small`, **Multi-AZ** | Automated backups and point-in-time recovery. Failover takes about 1–2 minutes |
  | Secrets | **Secrets Manager** | Database password, session secret, Sparsh grant token |
  | Domain | **Route 53** record on an existing domain | For example `party.<our-domain>` |
  | Monitoring | **CloudWatch** logs and alarms | Alarms for 5xx rate, unhealthy tasks and database CPU |

  - **Two tasks need a way to share live updates.** Each task publishes changes with Postgres `LISTEN/NOTIFY`, then
    pushes them to its own WebSocket clients. That's about 20 lines of code, with no Redis.
  - **No sticky sessions:** sessions are stored in Postgres, so any task can serve any request.
  - **No NAT gateway:** the tasks run in public subnets with a security group that allows traffic only from the ALB.
    RDS runs in private subnets and accepts connections only from the tasks.
  - **Deploys freeze on party day.** A rolling deploy drops WebSocket connections, and clients reconnect and reload
    their state, but there's no reason to take that risk during the party.
  - **Cost:** about **$4.30 a day** (about $130 a month) with everything running. Budget: **$150 in AWS credits**.

    | Item | Per month |
    |---|---|
    | Fargate, 2 tasks | $36 |
    | ALB | $22 |
    | RDS `db.t4g.small` Multi-AZ, plus 20 GB of storage | $51 |
    | Public IPv4 addresses (2 tasks, 2 for the ALB) | $15 |
    | Secrets Manager, Route 53 zone, logs, ECR | about $7 |

    - **Plan:** run the stack from **Mon Dec 21 to Sun Dec 27**, about **$30**. Even a whole month (about $130)
      fits within the credits.
    - **Before deploying:**
      - Create an **AWS Budget alert at $50**, to catch a forgotten resource early.
      - Check that the credits haven't expired and that they cover these services.
      - Promotional credits usually **don't cover domain registration**. Use a domain you already own, or pay for
        it separately (about $15 a year).
    - **After the carnival:** take a final RDS snapshot, then `cdk destroy`. A stored snapshot costs
      cents a month. Delete it once the data-deletion rule applies.
  - Rate limits are counted in memory per task, so with 2 tasks the real limit is about twice the configured one.
    That's acceptable at this scale.
- **Stack:** TypeScript, Express, Postgres and `ws` on the server. The client uses the **same front-end stack as
  Sparsh**: React with Vite, Tailwind CSS 4, shadcn/Radix UI ("new-york" style), Wouter, TanStack Query, lucide
  icons and `qrcode`. The server uses Postgres instead of DynamoDB, because ledger rules are simplest as database
  constraints. Copy Sparsh's `shared/phone.ts` (`mobileKey`) for desk lookups. The UI follows section 10b.
- **Live updates:** WebSockets push balance, order, menu and stock changes. Every change goes over HTTP, and a
  phone that reconnects reloads the full current state.
- **Money safety:**
  - The database itself refuses a negative balance: `CHECK (balance >= 0)` on wallets and
    `CHECK (stock >= 0)` on menu items.
  - Each token movement is one transaction that updates the balance and inserts the ledger entry. A unique
    constraint stops a second ticket grant or early-bird bonus for the same attendee.
  - Every spend or award carries an **idempotency key** (a unique column), so a double tap or a retry never charges
    or awards twice.
  - Order numbers come from a Postgres sequence.
  - Each play is a row with a status (`open → won | lost | undone`). Awarding is a conditional update
    `WHERE status = 'open'`, so a play can't pay out twice.
- **Access:** role-based checks happen on the server. An attendee can only see their own wallet and orders. A game
  manager can only act on their own games. Only admins make adjustments.
- **Rate limits** on login links and player-code lookups.
- **Before the party:** a load test with 300 simulated users, a check of the venue Wi-Fi, and a paper fallback for
  food (desk staff can still see every balance).

## 12. What ships, and when

The carnival is on the **evening of Fri Dec 25** (confirmed), which is **7 days away**. Dec 24 is Christmas Eve,
so confirm early that staff can attend the rehearsal. Working back from that date:

| Date | Milestone |
|---|---|
| Fri Dec 18 | Spec frozen |
| Mon Dec 21 | Core works end to end: sync, check-in, wallet, ordering, kitchen queue and batch view |
| Tue Dec 22 | Games, admin settings, admin dashboard, broadcasts |
| Wed Dec 23 (morning) | Event guide and map. **First item to drop** if Tuesday slips |
| Wed Dec 23 (noon) | **Feature freeze.** Deploy to production hosting and load-test with 300 simulated users |
| Thu Dec 24 | **Rehearsal** with real staff on real phones: desk, kitchen and two game booths. Fixes only |
| Fri Dec 25 (noon) | **Code freeze.** Last deploy. Then check the venue Wi-Fi and print the paper fallback |
| Fri Dec 25 (evening) | Carnival. No deploys |

Build order (everything below the line waits until after the party):

1. Sparsh sync, approved list (CSV and Excel import, manual add), desk check-in, login QR codes
2. Wallet and ledger: base grant plus early-bird bonus
3. Menu, ordering, the kitchen queue, the kitchen batch view and pickup
4. Games: setup, scanning player QR codes to start a play (typed code as fallback), win and lose, caps, budgets and undo
5. Admin: settings, adjustments, balances, and the live dashboard (section 10)
6. Broadcasts: announcements and staff messages
7. Event guide and map

--- cut line ---

- **TV display board.** The phone's vibration alert and the order screen cover it, so add the board if the pickup
  area gets crowded.
- A leaderboard of top winners.
- Ideas considered but not chosen for now: prize counter, live wait times, raffle, carnival passport, virtual
  queue, ratings, "Need help" button, low-stock alerts, suspicious-award flags, booth shifts, post-event export.
- Token transfers between attendees, cash-out.
- Multi-day events, ratings, delivery to tables, multiple languages, a native app.

## 13. Decisions so far

- **Approval:** optional, handled in this app. An admin turns on Require approval and fills the list by importing
  a CSV or Excel file or adding people by hand.
- **Login:** a personal QR link from the desk. One person per session, with no family accounts.
- **Starting tokens:** a base amount for everyone, plus a bonus for registering before the early-bird cutoff.
- **Games:** charge tokens per play, with the entry paid before playing. Scanning the player's QR code starts the play.
  The player QR code is separate from the login link and changes every 30 seconds.
- **Tokens** are digital only.
- **Hosting:** our own AWS account (ECS Fargate, ALB, RDS Postgres, CDK).
- **Date:** Friday, December 25, 2026, in the evening.
- **Hosting budget:** $150 in AWS credits. Expected spend is about $30 (section 11).
- **Token amounts** are entered by admins in the app. They aren't needed from the organizers before the rehearsal.
- **Everyone has a phone.** No printed player cards.
- **Added in v8:** announcements, staff messages, event guide and map, admin live dashboard, kitchen batch view.

## 14. Open questions

- **Q1. AWS details:** which region, and which domain (or subdomain) should the app use? Who will run the deploy?
  I need these by **Tue Dec 22**, so the stack is up for the Dec 23 load test.
- **Q2. App name:** what should the app be called on screen? For example "New Year Carnival". Or should it carry
  Sparsh branding, as a Sparsh event app?
