# Life Dashboard — design

Date: 2026-12-13 · Status: draft for approval

## Intent and why

The user has many separate planners: this Academic Command Center, "My Finance
Planner" (a claude.ai page that syncs), "Crystal's Life Planner" (which holds her
real debt plan as hard-coded numbers), "Steady", and several abandoned repos.
She wants **one place to track her whole life**, split into areas (Home, Work,
School, Money, …) with sub-parts (Home → Cleaning, Decorating, Organizing). She
wants to **throw things in constantly** (tasks, notes, money items) and find
them later by area. She keeps a paper planner, so this is **not** a
day-by-day planner. It must **look the same on her phone and her computer**.
And it must include a **real debt payoff plan** that recalculates.

Success: she stops keeping things in her head and in five different apps. She
opens one page on either device, adds something in seconds, and sees what's
due this week across all of life, plus when she will be debt-free.

## Goals

1. **Life areas.** The home screen shows a card for each life area. School is
   one area and keeps everything already built. Areas and sub-parts can be
   added, renamed, reordered, archived and deleted by the user.
2. **Quick add** on every screen: one text box plus an area picker. It saves a
   task, a note, or a money item. Typing `$80` makes it money and typing a date
   word (`Friday`, `12/20`) sets a due date. Optional detail is shown only on
   request.
3. **Entry kinds:** Task (optional due date, done/undone), Note/Idea (text and
   an optional https link), and Money items (below).
4. **Money area**, ported from My Finance Planner:
   - Accounts and net worth.
   - Bills with mark-paid per month and "paid this month".
   - Income with pay frequency, and safe-to-spend until next payday.
   - Spending log by category.
   - Savings goals.
   - Subscriptions as a monthly equivalent.
5. **Debt payoff planner (new logic):**
   - Debts have a name, balance, APR, minimum payment and an optional due day.
   - The user picks an order: avalanche (highest APR first), snowball (smallest
     balance first), or **custom** (drag to order). Custom is the default, so
     her plan (line of credit → starter emergency fund → cards most-to-least
     expensive) can be entered as it is.
   - She can insert a **savings step** (e.g. "starter emergency fund $X") at
     any position in the order.
   - She sets an extra monthly amount. The plan simulates month by month:
     interest is added, minimums are paid, and extra goes to the current focus
     item; a paid-off minimum rolls forward to the next item.
   - Output: a debt-free date, total interest, the payoff date of each debt,
     and the interest saved compared with minimums only.
   - It warns when a payment doesn't cover the interest, and caps the
     simulation at 600 months with a clear message.
   - Logging a payment lowers the balance, and the plan recalculates.
6. **"This week" view** across all areas: what's due (tasks, bills, school
   deadlines/exams). It is not an hour-by-hour planner. School's existing
   calendar stays as it is.
7. **Sync across devices.** The app is published as a claude.ai page. When she
   is signed in, data is saved to her private space in that page's database and
   kept in sync on every device. Signed out, it still works on that device
   only and says so plainly ("Not syncing — sign in to claude.ai to sync").
8. **Bring old data in:** import My Finance Planner's JSON export (accounts,
   bills, income, spending, goals, debts, subs). For the Life Planner debt
   list, offer a one-time "copy my debt list" form she fills in, so no figures
   are hard-coded.

## Non-goals

- No day/hour planner that would replace the paper planner (School's existing
  calendar and weekly schedule stay; nothing new of that kind).
- No bank connections or automatic transaction import. CSV import can come later.
- No meals, wellness, habits or wedding modules in this round. They can be
  added later as areas with sub-parts.
- No sharing with other people.
- No AI features.

## Anti-goals (failure even if it "works")

- Losing or overwriting data between devices. A stale device must never wipe
  newer edits.
- A cluttered home screen that feels like another app to manage. Adding
  something must take one box and one click.
- Breaking or hiding any existing School feature (Phases 1–6).
- Showing made-up debt numbers or a payoff date that the math doesn't support.
- Hard-coding personal figures into the code or the repo.

## Constraints

- Build on this repo: Vite 8, React 19, TS, Dexie 4 + useLiveQuery, HashRouter,
  vitest, and the Playwright+axe e2e. Keep the existing visual design.
- Money in integer cents; APR in basis points (as in Steady's schema).
- Hosting: a multi-file static build published with the artifact tools
  (publish_files). The page declares capabilities `db` and `user`.
- claude.ai db rules: private data under `data/users/<userId>/…`; one document
  per record (documents are capped, so no single big blob); `set` replaces the
  whole doc; never seed data on load; a cached or empty snapshot does not mean
  "nothing stored"; `claude.use("db")` may resolve `null` (signed out) or take
  60+ s.
- Uploaded files (Blobs in `documentBlobs`) cannot go in db docs. They stay
  local-only in this round and are labelled "on this device only".
- The user's email and personal details never go to outside services. No
  patient info is stored.

## Approaches (chosen: 1)

1. **Grow this app into the life dashboard and sync through the claude.ai page
   database — chosen.** It keeps all of School's depth and adds areas, quick
   add, money, debt payoff and sync. The cost is a sync layer, and that is
   done first.
2. **Same app, local-only.** It is faster, but breaks "phone and computer stay
   in step". Rejected.
3. **Extend My Finance Planner.** It syncs already, but it is a 425-line
   single page. School and study would have to be rebuilt in it. Rejected.

## How it gets built (decided)

### Storage and sync

Dexie stays the app's working store, so every existing screen, query and test
keeps working, and the app keeps working offline and signed out. A **sync
layer** mirrors it to the claude.ai db:

- **Remote layout.** Collection `data/users/<uid>/t/<table>` and one document
  per record, keyed by the record id. A doc holds the record plus `updatedAt`,
  and `deleted: true` as a tombstone for deletes.
- **Outbound.** Dexie table hooks (creating/updating/deleting) queue a change
  in a local `syncOutbox` table. A single worker writes them one at a time,
  retries with backoff, and stays quiet while signed out.
- **Inbound.** One `onSnapshot` per synced table (subscribed once at startup,
  not in render). A remote doc is applied to Dexie only if its `updatedAt` is
  newer than the local row: last write wins per record. Applying remote
  changes must not re-queue them outbound (a flag on the transaction).
- **First sign-in on a device that already has local data.** Merge rather than
  replace: push local rows that are newer and pull remote rows that are newer.
  Demo rows (`isDemo`) are never synced.
- **Status chip** in the header: Synced / Syncing… / Offline — changes saved
  here / Not syncing (signed out). There's a 10 s timeout on first load, and
  it never auto-reloads.
- `preferences` sync as one doc. `documentBlobs`, `syncOutbox` and drafts are
  local-only.

### Data model additions (schema v7)

- `areas` {id, name, icon, color, order, parentId|null, archived}. Seeded on
  first run **only locally, only when there are no areas, and only after the
  first remote read has answered (not from cache)**. Defaults: Home (Cleaning,
  Organizing, Decorating), Work, School, Money.
- `items` {id, areaId, kind: task|note, title, notes, link, dueDate?, done,
  doneAt}.
- Money: `accounts`, `bills`, `billPayments`, `incomes`, `spending`,
  `savingsGoals`, `subscriptions`, `debts`, `debtPayments`, and `payoffPlan`
  (singleton: strategy, extraMonthlyCents, customOrder[] of debtId or
  {savingsStep: name, targetCents}). Field shapes follow My Finance
  Planner/Steady: cents, aprBps, dueDay, freq.
- Quick add with an amount (`$80`): no date, or a date of today or earlier,
  makes a `spending` entry on that date (category "Other", editable after).
  A future date makes a one-off `bill` (`frequency: once`, due that date).
  The preview under the box always says which it will be before saving.

### Screens

- **Home (new default route `/`)**: area cards with counts (open tasks,
  due this week), a quick-add bar, and the "This week" list. The current
  academic dashboard moves to `/school` and stays as it is. Nav gets a Life
  section (Home, This week, each area, Money, Debt) above the existing School
  links.
- **Area page** `/area/:id`: sub-part tabs, tasks (open/done), notes, add, and
  move to another area.
- **Money** `/money`: tabs for Overview (safe to spend, bills this month, net
  worth, spending donut), Bills, Income, Spending, Goals, Subscriptions and
  Accounts.
- **Debt** `/money/debt`: the list of debts, an order editor (strategy
  picker, drag for custom, add a savings step), extra amount, results (the
  debt-free date, a timeline per debt, interest saved) and logging a payment.
- **Settings**: Sync section (status, signed-in or not, "sync now"),
  Import (My Finance Planner JSON), and Areas manager.

### Debt math (pure functions, unit-tested)

`simulatePayoff(debts, plan, startMonth)` → per-month rows and a summary.
Monthly interest = balance × APR/12. Order: apply interest, pay minimums
(capped at the balance), then send extra plus freed minimums to the first
unpaid item in the order. A savings step absorbs extra until it reaches its
target, while minimums still get paid. The result reports `neverPaysOff` when a
balance grows. Cross-check single-debt results against the closed-form
`n = ceil(-ln(1 - iB/P)/ln(1+i))`.

### Testing

- Unit tests: debt simulation (snowball/avalanche/custom, savings step, rollover,
  non-amortizing guard, 600-month cap), quick-add parsing, sync merge rules
  (newer wins, tombstones, no echo, demo excluded), import mapping.
- e2e (existing harness): home, quick add, area page, money tabs, debt planner,
  import, and that the School routes still pass all 163 existing checks. Sync is
  tested with a fake `claude.use("db")` injected in the browser (two pages
  sharing one fake store), so the real service isn't needed in tests.

### Delivery order

1. Sync layer + schema v7 + the status chip (no new UI yet). Ship and verify
   that School data syncs between two devices.
2. Areas, items, Home, quick add, This week.
3. Money area + import.
4. Debt payoff planner.
5. Publish as a claude.ai page; she imports her finance data, enters debts,
   and loads the GW ABSN setup.

## Decisions from the builder review (marked as the designer's calls)

- **Erase all / Restore backup / Remove sample data** (designer's call): these
  apply on every device. They write delete markers (tombstones) for every row,
  rather than a bare `clear()`, which Dexie hooks don't see. Restore = erase
  everywhere, then import, then push. The confirm dialogs say "This changes
  every device you're signed in on."
- **IndexedDB missing in the claude.ai frame** (designer's call): at startup,
  probe for IndexedDB. If it's missing, run Dexie on an in-memory backend, so
  the cloud db is the only lasting store. When signed in, show "Saved to your
  account". When signed out, show a clear banner: "Nothing is being saved —
  sign in to claude.ai". The e2e covers both paths.
- **Preferences** (designer's call): split into synced settings and
  device-only settings.
  - Device-only: text size, interface mode, theme, focus mode and running
    timer, collapsed/open sections, dashboard filters and layout, last-viewed
    course/unit/concept.
  - Everything else syncs as one doc.
  - This is part of delivery step 1.
- **Debt math rules** (designer's call):
  - The minimum is the fixed monthly amount she enters. A note says card
    minimums usually shrink as the balance falls, so the real date may be a
    bit later if she pays only the minimum.
  - "Minimums only" baseline: each debt pays its own minimum, with no
    rollover and no extra.
  - The simulation starts next month, from today's balances. Payments logged
    this month lower today's balance.
- **Large records and write pacing** (designer's call):
  - A record whose JSON is over 200 KB doesn't sync. It's marked "on this
    device only", just like uploaded files. Syllabus raw text is the usual
    case, and only that field stays local; the rest of the record still syncs.
  - The first upload runs in the background, one write at a time, with a
    progress count in the sync chip.
  - If the service turns down a write for rate or size, the worker backs off
    and shows the reason.
- **My Finance Planner import** (builder task): before writing the mapping,
  read the My Finance Planner page's source (artifact
  c9d0c734-e604-42b1-bf0d-3e361bbc9428) for its exact export shape. Known so
  far: amounts are in cents; Debt {name, balance, apr, min}; Bill {name,
  amount, dueDay, paidFor}; Income {name, amount, nextDate, freq}; Sub {name,
  amount, cycle, nextDate}. Confirm whether `apr` is a percent. Import accepts
  a file **or pasted JSON**, because downloads/uploads can be blocked inside
  claude.ai frames. The new page declares the `downloads` capability so its
  own Backup export works there.

## School data (from the user, 2026-12-13)

- **No real data needs moving over.** Nothing in the Academic Command Center
  so far is hers, so there's no old-to-new step. The published page starts
  fresh, and sample data stays optional.
- **Her real school** is George Washington University's Accelerated BSN
  (ABSN), with a 2027 start. Her own earlier "GW ABSN Semester Plan (Spring
  2027 Start)" says Spring 2027.
- **Delivery step 2 adds a "GW ABSN" School setup.** It holds the program
  name, start term and courses by semester, taken **only from GW's published
  pages**. Every course stores its source URL and is badged "From source".
- **Anything GW doesn't publish is left blank** for her to fill in from her
  syllabi: grading rubrics, exact due dates, exam dates and clinical sites. It
  is never guessed.
- **If the GW pages can't be reached** from the build environment, the setup
  is skipped. In that case she enters her courses with the existing course
  wizard and syllabus import.
- **Builder task:** before writing the GW setup, check her earlier "GW ABSN
  Semester Plan" and "GW ABSN Planner" pages, then check each course against
  GW's current website.

## Left to the builder

- Icons and colours for areas, within the existing design tokens.
- The exact wording of empty states, following the app's calm tone.
- Whether "This week" is Monday–Sunday or the next seven days. Default:
  Monday–Sunday, matching her paper planner (changeable in Settings).
