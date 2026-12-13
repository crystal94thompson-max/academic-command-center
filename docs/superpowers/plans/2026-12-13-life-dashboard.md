# Life Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Grow the Academic Command Center into one life dashboard. It adds life areas, quick add, This week, Money and a debt payoff planner, and syncs across devices through the claude.ai page database.

**Architecture:** Dexie stays the working store, so every existing screen keeps working. A sync layer mirrors entity tables to `data/users/<uid>/t/<table>` in the claude.ai `db` capability: outbound through Dexie hooks into an outbox, inbound through one `onSnapshot` per table, with last write wins on `updatedAt`. New features are new tables (schema v7) plus pure libraries (quick add, money, debt simulation), each unit-tested, with thin React pages on top.

**Tech Stack:** Vite 8, React 19, TypeScript, Dexie 4 + dexie-react-hooks, react-router-dom 7 (HashRouter), lucide-react, vitest (jsdom + fake-indexeddb), and the Playwright + axe e2e at `tests/e2e/run.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-13-life-dashboard-design.md`

## Global Constraints

- Money is stored as integer cents (`…Cents`). APR is stored in basis points (`aprBps`, so 24.99% = 2499).
- Never hard-code personal figures (balances, salaries, account names) in code, tests or the repo. Tests use made-up round numbers.
- Never seed data on load from the remote. A cached, empty or timed-out snapshot never means "nothing stored". Default areas are seeded only locally, only when the `areas` table is empty, and only after the first non-cache remote read has answered (or immediately when sync is unavailable).
- Demo rows (`isDemo: 1`) never sync.
- These are local-only and never sync: `documentBlobs`, `drafts`, `syncOutbox`, `devicePrefs`, and the syllabus raw-text field.
- Any record whose JSON is over 200 KB (`MAX_DOC_BYTES = 200_000`) stays local and is shown as "on this device only".
- Preserve every Phase 1–6 feature and all 163 existing e2e checks. The old dashboard moves to `/school` unchanged.
- The page declares the capabilities `db`, `user` and `downloads`. `claude.use(...)` may resolve `null` or take 60+ s, so first load has a 10 s timeout and the app never auto-reloads.
- Exact copy for the sync chip:
  - "Synced"
  - "Syncing… (N left)"
  - "Offline — changes saved here"
  - "Not syncing — sign in to claude.ai to sync"
  - "Nothing is being saved — sign in to claude.ai" (shown when there is no IndexedDB and no sync)
- The erase, restore and remove-sample-data confirm dialogs add: "This changes every device you're signed in on."
- Values from the remote or from imports are text: always render them as text, never as HTML.
- No patient info. No AI features. No outside network except the claude.ai runtime.
- Commits happen only when the user grants the exact command, so each "Commit" step below waits for that.

## Review Focus

1. **Two devices edit the same record offline, then both reconnect.** The newer `updatedAt` wins on both devices and the loser's change doesn't bounce back. Tested in Task 3: `converges after concurrent edits`.
2. **A stale device comes online after another device deleted a record.** The tombstone wins over the older local row, and the stale device doesn't resurrect it. Tested in Task 3: `tombstone beats older local row`.
3. **Quick add with ambiguous text** (`call mom 12/20`, `$80`, `rent $1,200 Friday`, `$` alone, `buy 2 lamps`). The parser never makes money from a bare `$` or a plain number. The preview shows the result before saving. Tested in Task 5.
4. **A debt whose payment doesn't cover interest, a 0% APR debt, and a debt with a $0 balance.** These give a clear warning, no infinite loop, and no NaN dates. Tested in Task 10.
5. **Importing an unexpected or partial My Finance Planner export.** Missing collections are skipped, bad rows are listed by reason, and nothing is half-written. Tested in Task 9: `reports bad rows and writes nothing on invalid JSON`.

---

## Milestone 1 — Sync (ships alone: School data syncs between devices)

### Task 1: Schema v7, new tables and the device-prefs split

**Files:**
- Modify: `src/db/schema.ts`, `src/db/database.ts`, `src/db/preferences.ts`, `src/db/relations.ts`
- Test: `src/db/migration.test.ts`, `src/db/preferences.test.ts` (create)

**Interfaces:**
- Produces these types in `schema.ts`, each `extends BaseRecord`:
  - `Area {name; icon: string; color: string; order: number; parentId: ID | null}`
  - `LifeItem {areaId: ID; kind: 'task' | 'note'; title; notes?: string; link?: string; dueDate?: ISODate | null; done: Flag; doneAt?: ISODateTime | null}`
  - `MoneyAccount {name; type: 'checking' | 'savings' | 'cash' | 'credit' | 'loan'; balanceCents: number}`
  - `Bill {name; amountCents; frequency: 'monthly' | 'once'; dueDay?: number; dueDate?: ISODate; autopay: Flag; areaId?: ID | null}`
  - `BillPayment {billId: ID; period: string /* 'YYYY-MM' or the once-date */; paidAt: ISODateTime; amountCents}`
  - `Income {name; amountCents; frequency: 'weekly' | 'biweekly' | 'semimonthly' | 'monthly'; nextDate: ISODate}`
  - `Spending {name; amountCents; category: string; date: ISODate; areaId?: ID | null}`
  - `SavingsGoal {name; targetCents; savedCents; targetDate?: ISODate | null}`
  - `Subscription {name; amountCents; cycle: 'monthly' | 'yearly'; nextDate?: ISODate | null}`
  - `Debt {name; kind: 'card' | 'loan' | 'line_of_credit' | 'other'; balanceCents; startingBalanceCents; aprBps; minPaymentCents; dueDay?: number}`
  - `DebtPayment {debtId: ID; date: ISODate; amountCents}`
  - `PayoffPlan {strategy: 'custom' | 'avalanche' | 'snowball'; extraMonthlyCents; order: PlanStep[]}`, with `PlanStep = {type: 'debt'; debtId: ID} | {type: 'savings'; id: ID; name: string; targetCents: number}`. Only one row, with id `'plan'`.
- Also produces `SyncOutboxRow {id: string /* table:id */; table: EntityTable; recordId: ID; op: 'put' | 'delete'; queuedAt: ISODateTime; tries: number; lastError?: string}`.
- Also produces `DevicePrefs` with id `'device'`, holding these fields moved off `UserPreferences`: `interfaceMode, textSize, bodyFont, reduceMotion, highContrast, comfortableSpacing, focusMode, focusSession, collapsed, dashboard, courseFocusId, calendarUI, assignmentsUI`, and the learning `courseId/unitId/lastConceptId/openSections`.
- Adds new `TableRecordMap` keys: `areas, lifeItems, moneyAccounts, bills, billPayments, incomes, spending, savingsGoals, subscriptions, debts, debtPayments, payoffPlans`. Each gets a `TABLE_LABELS` entry.
- Exports `DB_SCHEMA_VERSION = 7` from `database.ts`.
- Exports `getDevicePrefs()` and `updateDevicePrefs(patch)` from `preferences.ts`. `getPreferences()` returns the merged view, so existing callers don't change. `updatePreferences(patch)` routes each key to the right store.
- Relations:
  - Area → lifeItems: cascade.
  - Area → child areas: cascade.
  - Area → bills/spending `areaId`: nullify.
  - Bill → billPayments: cascade.
  - Debt → debtPayments: cascade.

- [ ] **Step 1: Write the failing tests.**
  - `migration.test.ts › upgrades v6 data to v7 without loss`: open a v6 db with one course and preferences with `textSize: 'large'`, then reopen as v7. Expect the course to be intact, the 12 new tables to exist and be empty, `devicePrefs.get('device').textSize === 'large'`, and `preferences` to have no `textSize`.
  - `preferences.test.ts › routes device keys to devicePrefs`: `updatePreferences({textSize:'larger', weekStartsOn:0})`. Expect `devicePrefs.textSize === 'larger'`, `preferences.weekStartsOn === 0`, and `getPreferences()` to return both.
- [ ] **Step 2:** Run `npx vitest run src/db/migration.test.ts src/db/preferences.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Add `this.version(7).stores({...})` with `${COMMON}` plus these indexes:
  - `areas: parentId, order`
  - `lifeItems: areaId, dueDate, done`
  - `bills: dueDay, dueDate`
  - `billPayments: billId, period, [billId+period]`
  - `incomes: nextDate`
  - `spending: date, category, areaId`
  - `debts: aprBps, balanceCents`
  - `debtPayments: debtId, date`
  - `payoffPlans`, `savingsGoals`, `subscriptions` and `moneyAccounts`: `${COMMON}` only
  - `syncOutbox: 'id, queuedAt'`
  - `devicePrefs: 'id'`

  Use `.upgrade(tx => …)` to move the device keys out of `preferences` into `devicePrefs`.
- [ ] **Step 4:** Run `npx vitest run && npx tsc -b`. Expected: all pass (the 171 existing tests plus the new ones).
- [ ] **Step 5: Commit** `schema v7: life, money and debt tables; device prefs split`.

### Task 2: Sync rules (pure functions)

**Files:**
- Create: `src/sync/rules.ts`
- Test: `src/sync/rules.test.ts`

**Interfaces:**
- Produces:
  - `SYNCED_TABLES: EntityTable[]`: every `ENTITY_TABLES` entry.
  - `RemoteDoc = Record<string, unknown> & {id: ID; updatedAt: ISODateTime; deleted?: true}`
  - `toRemote(table, record): {doc: RemoteDoc} | {skip: 'demo' | 'too_large'}`: drops `isDemo: 1` rows. Strips `LOCAL_ONLY_FIELDS: Partial<Record<EntityTable, string[]>>`, which starts with the syllabus raw-text field on `documents` (find the field name in `schema.ts`). Measures `new Blob([JSON.stringify(doc)]).size > MAX_DOC_BYTES`.
  - `tombstone(id, at): RemoteDoc`
  - `decide(local: {updatedAt; …} | undefined, remote: RemoteDoc): 'apply' | 'ignore' | 'delete'`: a newer remote applies or deletes; an equal or older one is ignored. Ties go to the remote only when the local row is missing.
  - `mergeLocalField(remoteRecord, localRecord, table)`: puts the local-only fields back on an inbound record.

- [ ] **Step 1: Write the failing tests.**
  - `skips demo rows`
  - `skips docs over 200 KB with reason too_large`
  - `strips local-only fields and mergeLocalField restores them`
  - `newer remote applies`
  - `older remote ignored`
  - `newer tombstone deletes`
  - `older tombstone ignored`
  - `missing local + tombstone ignored`
- [ ] **Step 2:** Run `npx vitest run src/sync/rules.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the functions as specified above.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5: Commit** `sync rules`.

### Task 3: Sync engine with a fake remote

**Files:**
- Create: `src/sync/remote.ts` (interface), `src/sync/fakeRemote.ts`, `src/sync/engine.ts`
- Test: `src/sync/engine.test.ts`

**Interfaces:**
- Consumes the Task 2 rules and the Task 1 `syncOutbox`.
- Produces, in `remote.ts`:
  ```ts
  export interface Remote {
    set(path: string, doc: RemoteDoc): Promise<void>;
    listen(collection: string, cb: (docs: RemoteDoc[], fromCache: boolean) => void, onError: (e: unknown) => void): () => void;
  }
  ```
  - Path for a record: `data/users/${uid}/t/${table}/${id}`.
  - Collection: `data/users/${uid}/t/${table}`.
- `fakeRemote.ts`: `createFakeRemote(): Remote & {docs: Map<string, RemoteDoc>; failNext(n): void}`. It runs in memory and notifies listeners on set. It is also used by the e2e browser shim in Task 13.
- `engine.ts`:
  - `startSync(db: AcademicDB, remote: Remote, uid: string): SyncHandle`
  - `SyncHandle = {status(): SyncStatus; subscribe(cb): () => void; flush(): Promise<void>; stop(): void; eraseEverywhere(): Promise<void>; firstReadDone: Promise<void>}`
  - `SyncStatus = {state: 'synced' | 'syncing' | 'offline' | 'signed_out' | 'unsaved'; pending: number; lastError?: string; localOnly: number}`
- Behaviour:
  - Dexie `creating/updating/deleting` hooks on `SYNCED_TABLES` add an outbox row, except inside `applyingRemote`. That flag is a module-level counter set around inbound writes, which also suppresses the hooks.
  - A single worker drains the outbox oldest first. Backoff is 1 s, 2 s, 4 s and so on up to 60 s. It records `lastError`.
  - Inbound: each table listener runs `decide()` per doc and writes inside `applyingRemote`.
  - First start: queue a `put` for every local non-demo row whose `updatedAt` is newer than the remote copy, or that has no remote copy. Do this only once every table's first non-cache snapshot has arrived, then resolve `firstReadDone`.
  - Delete: queue a tombstone.
  - `eraseEverywhere()`: tombstones every synced row, then clears local tables.

- [ ] **Step 1: Write the failing tests.** Each runs on two `AcademicDB` instances (with fake-indexeddb, distinct names) sharing one `createFakeRemote()`:
  - `local create reaches the other device`: create a course on A, then `flush()`. Expect B to have the course.
  - `does not echo inbound writes`: B's outbox stays empty after applying A's course.
  - `converges after concurrent edits`: A edits the title at t1 and B at t2 > t1, then both flush. Expect both to have B's title.
  - `tombstone beats older local row`: A deletes. B, stopped, had edited it with an older `updatedAt`, then restarts. Expect it deleted on both.
  - `first start pushes newer local rows and pulls newer remote rows`.
  - `demo rows never leave the device`.
  - `retries after a failed write`: `failNext(1)`. Expect status `syncing` with `lastError`, then `synced` after the retry.
  - `eraseEverywhere empties both devices`.
- [ ] **Step 2:** Run `npx vitest run src/sync/engine.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the behaviour above.
- [ ] **Step 4:** Run `npx vitest run`. Expected: all pass.
- [ ] **Step 5: Commit** `sync engine`.

### Task 4: claude.ai adapter, storage fallback, status chip, and sync-aware erase/restore

**Files:**
- Create: `src/sync/claudeRemote.ts`, `src/sync/boot.ts`, `src/sync/SyncContext.tsx`, `src/components/layout/SyncChip.tsx`
- Modify: `src/main.tsx`, `src/components/layout/AppShell.tsx`, `src/pages/Settings.tsx`, `src/db/backup.ts`, `src/db/demoData.ts`, `src/db/database.ts`, `vite.config.ts`
- Test: `src/sync/boot.test.ts`, `tests/e2e/run.mjs`

**Interfaces:**
- Consumes `startSync` and `Remote`.
- Produces:
  - `claudeRemote(): Promise<{remote: Remote; uid: string} | null>`. It wraps `window.claude?.use('db')` and `use('user')`, with `await user.id()`. It returns `null` if either is `null`, if `window.claude` is absent, or after 10 s. `listen` maps `onSnapshot` to `(snap.docs.map(d => d.data()), snap.metadata.fromCache)`.
  - `bootStorage(): Promise<{persistent: boolean}>`: probes `indexedDB.open('probe')`. If that fails, it constructs `db` with fake-indexeddb's in-memory `indexedDB` and `IDBKeyRange` (move `fake-indexeddb` to `dependencies`).
  - `useSync(): SyncStatus & {syncNow(): void}` from `SyncContext`.
- Behaviour:
  - `eraseAllData()`, `restoreBackup()` and `removeDemoData()` go through the handle when sync is running: erase means `eraseEverywhere`, and restore means erase everywhere and then bulk-add (the hooks queue it).
  - The confirm copy gains "This changes every device you're signed in on." when sync is running.
  - Before editing the CSP in `vite.config.ts`, read the artifact `guide` topic `pages`. Make the CSP allow whatever the claude.ai runtime needs.

- [ ] **Step 1: Write the failing tests.**
  - `boot.test.ts › falls back to memory when indexedDB.open throws`: expect `persistent: false`, and a `db` write and read that works.
  - `boot.test.ts › claudeRemote resolves null without window.claude`.
- [ ] **Step 2: Add the e2e block "Sync".** Use an init script that defines `window.claude.use` backed by a `BroadcastChannel` fake store, sharing `fakeRemote` semantics.
  - Two pages: add a course on page 1, and expect it to appear on page 2 within 3 s.
  - The chip reads "Synced".
  - Signed out (`use` returns null): the chip reads "Not syncing — sign in to claude.ai to sync".
  - Erase on page 1 empties page 2.
- [ ] **Step 3:** Run `npx vitest run src/sync/boot.test.ts`. Expected: FAIL.
- [ ] **Step 4:** Implement the adapter, boot, context and chip. The chip goes in the AppShell header. Add a Settings "Sync" section showing status, the local-only count, and a "Sync now" button.
- [ ] **Step 5:** Run `npx vitest run && npx tsc -b && npm run build`. Start the preview, then run `node tests/e2e/run.mjs`. Expected: everything passes, including the 163 earlier checks.
- [ ] **Step 6: Commit** `sync with claude.ai page database`.

---

## Milestone 2 — Life areas, quick add, This week

### Task 5: Quick-add parser

**Files:**
- Create: `src/lib/quickAdd.ts`
- Test: `src/lib/quickAdd.test.ts`

**Interfaces:**
- Produces `parseQuickAdd(text: string, today: ISODate, weekStartsOn: 0 | 1): QuickAddResult`, where:
  ```ts
  QuickAddResult = {
    title: string;
    amountCents: number | null;
    date: ISODate | null;
    link: string | null;
    kind: 'task' | 'note' | 'spending' | 'bill';
    preview: string;
  }
  ```
- Rules:
  - Amounts match `/\$\s?(\d{1,3}(,\d{3})*|\d+)(\.\d{1,2})?/`. A bare `$` or a plain number is not an amount.
  - Dates come from a weekday word (the next occurrence, so today's weekday means +7), `today`, `tomorrow`, `M/D` or `M/D/YY(YY)` (past M/D rolls to next year), or `Dec 20`.
  - An `https://` URL becomes the link and makes the entry a note unless an amount or date is present.
  - Kind:
    - With an amount, a date of today or earlier (or no date) makes `spending`, and a future date makes `bill`.
    - Without an amount, it's `task`.
  - The title is the text with the matched amount, date and link removed and trimmed.
  - The preview is plain English, for example "Spending · $80.00 · today" or "Bill · $1,200.00 · due Fri, Dec 18".

- [ ] **Step 1: Write the failing tests.** With `today = '2026-12-13'` (a Sunday):
  - `'pay electric $80 Friday'` gives `{title:'pay electric', amountCents:8000, date:'2026-12-18', kind:'bill'}`.
  - `'coffee $4.50'` gives a `spending` dated today with 450.
  - `'rent $1,200 12/1'` gives a 2027-12-01 `bill`, because past M/D rolls over.
  - `'buy 2 lamps'` gives a `task` with `amountCents: null`.
  - `'$'` gives a `task` titled `'$'`.
  - `'call mom 12/20'` gives a `task` with date 2026-12-20.
  - `'paint ideas https://x.com/a'` gives a `note` with the link.
  - `'sunday'` gives 2026-12-20.
- [ ] **Step 2:** Run `npx vitest run src/lib/quickAdd.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the parser.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5: Commit** `quick-add parser`.

### Task 6: Area and item actions, default areas, This-week query

**Files:**
- Create: `src/db/lifeActions.ts`, `src/lib/week.ts`
- Test: `src/db/lifeActions.test.ts`, `src/lib/week.test.ts`

**Interfaces:**
- Consumes `parseQuickAdd`, `createRecord` and `updateRecord`.
- Produces:
  - `DEFAULT_AREAS`:
    - Home (Cleaning, Organizing, Decorating)
    - Work
    - School
    - Money

    Each has a lucide icon name and an existing design-token colour.
  - `seedAreasIfEmpty(): Promise<boolean>`
  - `saveQuickAdd(result: QuickAddResult, areaId: ID): Promise<{table: EntityTable; id: ID}>`. It creates a `LifeItem` for task/note, `Spending` (category `'Other'`), or a `Bill` (`frequency: 'once'`, `dueDate`).
  - `toggleItem(id)`
  - `moveItem(id, areaId)`
  - `saveArea(input)`, `reorderAreas(ids)`, `archiveArea(id)`
  - `weekRange(today, weekStartsOn): {start: ISODate; end: ISODate}`, Monday–Sunday by default.
  - `weekEntries(range, data): WeekEntry[]`, with `WeekEntry = {date; title; source: 'item' | 'bill' | 'assignment' | 'exam'; areaId?: ID; href: string; done: boolean}`, sorted by date then title. Monthly bills appear on `dueDay` within the range; bills already paid for that period show `done: true`.

- [ ] **Step 1: Write the failing tests.**
  - `seeds defaults once and never re-seeds after the user deletes them`: use a `prefs.areasSeeded` flag in synced prefs.
  - `saveQuickAdd routes each kind`.
  - `archiving an area hides its items from weekEntries`.
  - `weekRange Monday start for 2026-12-13 is 12-07..12-13`.
  - `weekEntries includes a monthly bill due on the 15th in the week of 12-14`.
- [ ] **Step 2:** Run `npx vitest run src/db/lifeActions.test.ts src/lib/week.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Call `seedAreasIfEmpty` from `boot.ts` after `firstReadDone`, or straight away when there's no sync.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5: Commit** `life areas and items`.

### Task 7: Home, Area page, Quick add bar, This week, and navigation

**Files:**
- Create: `src/pages/Home.tsx`, `src/pages/Area.tsx`, `src/pages/Week.tsx`, `src/components/life/QuickAdd.tsx`, `src/components/life/AreaCard.tsx`, `src/hooks/useLifeData.ts`
- Modify: `src/App.tsx`, `src/modules/registry.ts`, `src/components/layout/AppShell.tsx`, `src/styles/app.css`, `src/pages/Settings.tsx` (Areas manager)
- Test: `tests/e2e/run.mjs`

**Interfaces:**
- Consumes the Task 5 and Task 6 functions.
- Routes:
  - `/` → Home
  - `/school` → the existing `Dashboard`
  - `/area/:areaId` → Area
  - `/week` → Week
- Nav has a "Life" group at the top (Home, This week, then each active top-level area), above the existing School links. The School area card links to `/school`. The Money area card links to `/money` once Task 9 exists; until then it goes to its own area page.
- `QuickAdd` is rendered in the AppShell header on every page. It has an area `<select>`, defaulting to the area in the current URL or else the last area used. The live `preview` is shown under the box with `aria-live="polite"`. Enter saves and shows a toast with an "Open" action.

- [ ] **Step 1: Write the failing e2e block "Life".**
  - Home shows 4 area cards.
  - Quick add `pay electric $80 Friday` in Home shows the preview "Bill · $80.00 · due Fri, …" before saving, and the bill appears in This week.
  - Quick add `vacuum stairs` in Home → Cleaning appears on the area page and toggles done.
  - Renaming an area in Settings updates the nav.
  - `/school` shows the old dashboard's "Study next" section.
  - axe reports no violations on Home, Area and Week at phone, tablet and laptop sizes.
  - No horizontal overflow.
- [ ] **Step 2:** Build, run the e2e, and confirm the new block FAILS.
- [ ] **Step 3:** Implement the pages and components. Update the existing dashboard e2e paths from `/` to `/school`.
- [ ] **Step 4:** Run `npx tsc -b && npx vitest run && npm run build`, then the full e2e. Expected: everything passes.
- [ ] **Step 5: Commit** `life dashboard home, areas, quick add, this week`.

---

## Milestone 3 — Money

### Task 8: Money calculations and actions

**Files:**
- Create: `src/lib/money.ts`, `src/db/moneyActions.ts`
- Test: `src/lib/money.test.ts`, `src/db/moneyActions.test.ts`

**Interfaces:**
- Produces:
  - `formatCents(c): string` (`$1,234.56`, negatives as `−$12.00`)
  - `parseDollars(s): number | null`
  - `nextPayday(incomes, today): ISODate | null`
  - `safeToSpend({accounts, bills, billPayments, incomes, today}): {amountCents; perDayCents; days; billsBeforePayday: Bill[]}`. It is checking plus cash balances, minus unpaid bills due from today up to the day before the next payday. With no income it uses the end of the month.
  - `billPeriod(bill, date): string`
  - `isPaid(bill, period, payments): boolean`
  - `paidThisMonth(...)`: `{paidCents; totalCents}`
  - `monthlyEquivalent(sub)`: a yearly amount divided by 12, rounded to the nearest cent
  - `netWorth(accounts)`: assets minus `credit`/`loan` balances
  - `spendingByCategory(spending, month)`
  - Actions: `markBillPaid(billId, period)`, `unmarkBillPaid`, `logDebtPayment(debtId, amountCents, date)`. The last one lowers `balanceCents`, never below 0, in one transaction.

- [ ] **Step 1: Write the failing tests.** Use made-up numbers:
  - `safeToSpend subtracts only unpaid bills before payday`
  - `semimonthly payday on 1st/15th`
  - `no income uses month end`
  - `yearly $120 sub = $10.00/mo`
  - `logDebtPayment floors at zero`
  - `markBillPaid twice is idempotent`
  - `formatCents negative`
- [ ] **Step 2:** Run the two test files. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the same files. Expected: PASS.
- [ ] **Step 5: Commit** `money calculations`.

### Task 9: Money pages and My Finance Planner import

**Files:**
- Create: `src/pages/Money.tsx`, `src/components/money/*.tsx` (Overview, Bills, Income, Spending, Goals, Subscriptions, Accounts), `src/lib/import/financePlanner.ts`, `src/hooks/useMoneyData.ts`
- Modify: `src/App.tsx`, `src/pages/Settings.tsx` (Import section), the nav
- Test: `src/lib/import/financePlanner.test.ts`, `tests/e2e/run.mjs`

**Interfaces:**
- Consumes the Task 8 functions.
- Route: `/money/:tab?`, where tab is one of `overview|bills|income|spending|goals|subscriptions|accounts`.
- Produces `mapFinancePlannerExport(json: unknown): {records: Partial<Record<EntityTable, NewRecord<any>[]>>; problems: string[]}` and `importFinancePlanner(text: string): Promise<{created: number; problems: string[]}>`. The import writes everything in one transaction, or nothing if the JSON is invalid.
- **Before Step 1:** read the My Finance Planner artifact source (`read_artifact` c9d0c734-e604-42b1-bf0d-3e361bbc9428) and copy its export shape into the test fixture with made-up values. Confirm whether `apr` is a percent: if it is a percent, `aprBps = Math.round(apr * 100)`.
- Expected mapping:
  - accounts → `moneyAccounts`
  - bills → `bills` (monthly, `dueDay`); `paidFor` → a `billPayment` for that period
  - income → `incomes`
  - spending → `spending`
  - goals → `savingsGoals`
  - debts → `debts` (`startingBalanceCents = balanceCents`)
  - subs → `subscriptions`
- `source.kind` is `'backup'` with `provider: 'my-finance-planner'`.
- The Import UI has a file input and a "paste JSON" textarea. It shows the counts and lists the problems.

- [ ] **Step 1: Write the failing tests.**
  - `maps every collection`
  - `percent APR to bps`
  - `paidFor becomes a payment`
  - `reports bad rows and writes nothing on invalid JSON`
  - `skips missing collections`
- [ ] **Step 2: Add the e2e block "Money".**
  - Add an account, a bill and an income, and expect the Overview to show the safe-to-spend figure.
  - Marking the bill paid updates the paid ring.
  - Pasted import JSON (the fixture) shows the created counts.
  - axe and overflow checks on every tab.
- [ ] **Step 3:** Run the tests. Expected: FAIL.
- [ ] **Step 4:** Implement. The Money area card and its nav entry go to `/money`.
- [ ] **Step 5:** Run `npx tsc -b && npx vitest run && npm run build`, then the full e2e. Expected: everything passes.
- [ ] **Step 6: Commit** `money area and finance planner import`.

---

## Milestone 4 — Debt payoff

### Task 10: Debt payoff simulation

**Files:**
- Create: `src/lib/payoff.ts`
- Test: `src/lib/payoff.test.ts`

**Interfaces:**
- Produces:
  - `orderSteps(plan: PayoffPlan, debts: Debt[]): PlanStep[]`:
    - avalanche sorts by `aprBps` descending, ties broken by the smaller balance;
    - snowball sorts by `balanceCents` ascending;
    - custom uses `plan.order` and appends any debt missing from it at the end.

    Savings steps keep their positions in custom. In the other strategies they keep their index.
  - `simulatePayoff(debts, plan, startMonth: 'YYYY-MM'): PayoffResult`, with:
    ```ts
    PayoffResult = {
      months: number;
      debtFreeMonth: string | null;
      totalInterestCents: number;
      perDebt: {debtId; payoffMonth: string | null; interestCents}[];
      savingsSteps: {id; reachedMonth: string | null}[];
      neverPaysOff: ID[];
      capped: boolean;
    }
    ```
  - `minimumsOnly(debts, startMonth): PayoffResult`: no extra and no rollover.
  - `interestSaved(plan, baseline): number`
  - `closedFormMonths(balanceCents, aprBps, paymentCents): number | null`
- The algorithm, per month from `startMonth`, up to `MAX_MONTHS = 600`:
  1. Add interest to each open debt: `round(balance × aprBps / 120000)`.
  2. Pay each debt `min(minPayment, balance)`. Leftover minimum from debts that are paid off joins the pool.
  3. The pool is `extraMonthlyCents` plus freed minimums. Send it to the first unfinished step in order: a debt (capped at its balance, overflow moving to the next step) or a savings step (capped at the remaining target).
  4. Record the payoff month when a balance reaches 0.

  A debt goes in `neverPaysOff` if its minimum is at most its first month's interest and no pool money ever reaches it. Set `capped` when 600 months run out.

- [ ] **Step 1: Write the failing tests.** Made-up debts: A $1,000 at 24% with min $50, B $3,000 at 18% with min $90, C $500 at 0% with min $25.
  - `single debt matches closed form`: A alone with no extra; `months === closedFormMonths(100000, 2400, 5000)`.
  - `avalanche order is A,B,C`
  - `snowball order is C,A,B`
  - `custom keeps user order and appends missing debts`
  - `extra goes to the first debt and rolls freed minimums forward`: A's payoff month comes earlier than under minimumsOnly, and B speeds up after A is paid off.
  - `savings step absorbs pool until target then continues`
  - `0% APR debt pays off in ceil(balance/min) months`
  - `$0 balance debt is ignored`
  - `minimum below interest → neverPaysOff and no infinite loop`
  - `600-month cap sets capped`
  - `interestSaved > 0 with extra`
- [ ] **Step 2:** Run `npx vitest run src/lib/payoff.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5: Commit** `debt payoff simulation`.

### Task 11: Debt planner page

**Files:**
- Create: `src/pages/Debt.tsx`, `src/components/money/DebtForm.tsx`, `src/components/money/PlanOrder.tsx`, `src/components/money/PayoffResults.tsx`
- Modify: `src/App.tsx`, the nav, `src/pages/Money.tsx` (Overview card linking to Debt)
- Test: `tests/e2e/run.mjs`

**Interfaces:**
- Consumes the Task 10 functions and `logDebtPayment`.
- Route: `/debt`.
- Page sections:
  - The debts list, with add/edit and "Log a payment".
  - "Your order": a strategy radio (Custom default). In Custom, up/down buttons and drag reorder the steps, with keyboard support. There's "Add a savings step" with a name and target.
  - Extra per month.
  - Results:
    - debt-free month (e.g. "March 2029");
    - total interest;
    - interest saved compared with minimums only;
    - a per-debt row with its payoff month and progress against `startingBalanceCents`.
  - Warnings for `neverPaysOff` ("This payment doesn't cover the interest on X") and `capped`.
  - A fixed note: "Card minimums usually shrink as the balance falls, so paying only the minimum can take longer than shown."
- The plan saves to the `payoffPlans` row `'plan'` on change, debounced by 500 ms.

- [ ] **Step 1: Write the failing e2e block "Debt".**
  - Add two made-up debts and set extra to $100. A debt-free month shows.
  - Switching to Avalanche reorders the list.
  - Add a savings step at position 2; it shows a reached month.
  - Log a $50 payment; the balance drops and the results recalculate.
  - A min below interest shows the warning.
  - axe and overflow checks.
- [ ] **Step 2:** Build and run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the full unit suite, the build and the full e2e. Expected: everything passes.
- [ ] **Step 5: Commit** `debt payoff planner`.

---

## Milestone 5 — GW ABSN setup and publishing

### Task 12: GW ABSN School setup (source-backed only)

**Files:**
- Create: `src/data/gwAbsn.ts`, `src/data/gwAbsn.test.ts`
- Modify: `src/pages/CourseManager.tsx` (a "Set up GW ABSN" button shown when no school exists), `src/db/courseActions.ts` (if a bulk-create helper is needed)

**Interfaces:**
- Produces `GW_ABSN: {school: {name; website}; program: {name; startTerm: string}; terms: {name; courses: {code; title; credits?: number; sourceUrl: string}[]}[]; retrievedAt: ISODate}` and `applyGwAbsnSetup(): Promise<{courses: number}>`.
- Every course gets `source = {kind: 'syllabus' /* closest existing kind */, provider: 'gwu.edu', externalId: sourceUrl}` and an "From source" note.
- Rubrics, due dates, exams and clinical sites are left empty.

- [ ] **Step 1: Research.**
  - Read her "GW ABSN Semester Plan (Spring 2027 Start)" (artifact 3dfe436e-…, a Docs type: use the Docs `read` tool) and the "GW ABSN Planner" artifact (8375dfcf-…).
  - Then fetch GW's ABSN curriculum pages with the `web-fetch` agent.
  - Keep only courses confirmed on a gwu.edu page, recording the exact URL and the retrieval date.
  - **If gwu.edu can't be reached, stop this task**: don't ship the button, and tell the user.
- [ ] **Step 2: Write the failing test** `every course has an https://*.gwu.edu sourceUrl and no due dates`, plus `applyGwAbsnSetup is idempotent (second run creates 0)`.
- [ ] **Step 3:** Implement the data file and the setup function.
- [ ] **Step 4:** Run `npx vitest run src/data/gwAbsn.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `GW ABSN setup from published curriculum`.

### Task 13: Publish as a claude.ai page and update the README

**Files:**
- Modify: `README.md` (Life Dashboard section, schema v7, sync, limitations, test counts)
- Create: `scripts/publish-list.mjs`, which prints the `dist/` file list as `{as, path}` JSON for `publish_files`

**Interfaces:**
- Consumes the `dist/` build from `npm run build`.

- [ ] **Step 1:** Read the artifact `guide` topics `pages` and `design`, and fix anything in the build they rule out (CSP, asset paths, fonts).
- [ ] **Step 2:** Run the full gate: `npx tsc -b && npx vitest run && npm run build`, then the preview and `node tests/e2e/run.mjs`. Expected: all green. Record the counts in the README.
- [ ] **Step 3:** Publish the files with `publish_files` (new artifact titled "Life Dashboard", icon `home`, with every `dist/` file).
- [ ] **Step 4:** Run `declare_capabilities` with `{db: {}, user: {}, downloads: true}`.
- [ ] **Step 5:** Open the page with the artifact-emulator skill.
  - Check that the sync chip reaches "Synced" when signed in.
  - Add an item, and confirm with `db_list` that the doc exists under the expected path.
  - Take screenshots of Home, Money and Debt at phone and laptop sizes, and send them to the user.
- [ ] **Step 6: Commit** `publish life dashboard`, then give the user:
  - the page link;
  - the import steps (export from My Finance Planner, then Settings → Import, then paste);
  - the "enter your debts and order" steps;
  - the "Set up GW ABSN" button.
