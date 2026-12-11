# Academic Command Center

A calm, structured academic planner for a working college student — built for
predictability, one-step-at-a-time focus, and accountability without shame.
All data lives on your device (IndexedDB). Nothing is sent to a server.

**Status: Phase 3 — Course & Semester Management.** The foundation (Phase 1),
the working dashboard (Phase 2), and now full course management: schools,
programs, terms, courses with a workspace per course, units, instructors,
grading structures, syllabus import, documents and academic history. The
Course Manager, Grade Tracker and Academic Resources pages are working; the
remaining module pages (Calendar, Assignment Tracker, Weekly Schedule, Study
Center, Exam Planner, Goals, Automation) are still read-only previews.

## Run it

```bash
npm install
npm run dev          # development server
npm run build        # production build in dist/ (static files, host anywhere)
npm run preview      # serve the build on http://localhost:4173
npm test             # unit tests (database, calculations, dashboard actions)
npm run test:e2e     # browser tests — run `npm run preview` first
```

## What Phase 1 includes

| Area | What works now |
|---|---|
| Navigation | 12 modules in a fixed order; sidebar on desktop, menu drawer on tablet/phone; focus moves to each page heading; skip link; Escape closes menus |
| Design system | Palette tokens, serif headings (Cormorant Garamond), readable body (Inter or Atkinson Hyperlegible), cards, buttons, badges, progress bars, collapsible sections, dialogs, form fields — all in `src/components/ui` and `src/styles/app.css` |
| Database | 20 related tables + preferences, drafts and file storage (`src/db`) |
| Settings | Display & accessibility, time, reminder defaults, schools / programs / terms (add, edit, archive, restore, delete), backup & restore, sample data, erase-all, connection status |
| Accessibility | Simple / standard / detailed views, focus mode, text size, reading font, comfortable spacing, higher contrast, motion off, remembered collapsed sections, saved drafts |
| Dashboard | See “What Phase 2 adds” below |
| Module pages | Purpose, live read-only preview of connected records, planned features, and (detailed view) how the data links |

## What Phase 2 adds — the Academic Dashboard

Nine sections, each one can be moved, hidden or collapsed (**Customize**):

| Section | What it does |
|---|---|
| Today's priorities | Scores open work on due date, importance, grade weight, estimate vs. open time today, progress, upcoming exams and past-due status. Shows one main focus + up to 3 more, each with the reasons. Reorder, “Make main focus” or “Not now” — the override is saved for today only, then suggestions resume. |
| Today's schedule | Today / tomorrow timeline merging classes (with cancellations and moves), work, clinicals, personal blocks, events, study sessions, exams and deadlines. Marks **Fixed** vs **Flexible**, shows open study gaps, flags overlaps (never changes anything) and says when estimated work is more than the open time. |
| Upcoming assignments | Today / 7 days / 14 days / past due. Course, due, type, status, progress %, work left, grade weight. Open or update in place. |
| Academic overview | Current term, active courses, upcoming / past-due / completed work, exams, study hours, term progress and current grades. |
| Your courses | Collapsible cards: code, instructor, grade, week/unit, next assignment, remaining work, progress, custom colour. |
| Quick actions | Add course, assignment, calendar event; record grade; start study session; class notes; update progress; schedule study; upload document — all in dialogs, drafts saved. |
| This week | Finished vs remaining, planned (hatched) vs actual (solid) study hours, deadlines, per-course progress, goals. |
| Workload ahead | Estimated work vs open hours for 4 weeks, busy days, heavy weeks, and a separate count of items with **no estimate**. |
| Routines | Daily check-in and weekly review with your steps. Tick steps, pause, move to tomorrow / next week, resume — progress is kept per day/week. |

Also: school / term / course filters, view presets (Complete, Today, Planning),
simple mode (priorities, schedule, quick actions only), and **Focus mode**:
only the current priority, instructions, next step, work left, a study timer
and progress. Leaving focus mode pauses the timer; a banner lets you resume.

Rules the calculations follow (`src/lib/academics.ts`):

* **No invented numbers.** Missing estimates stay “No estimate” and are
  counted separately; they are never guessed.
* **Grades come only from recorded scores.** Submitted-but-ungraded work is
  left out of the grade, never counted as zero. Weighted categories are
  re-scaled across the categories that have grades; drop-lowest is honoured.
* **Estimates and actuals are kept apart** — planned/estimated time is drawn
  hatched gold, logged time solid.
* Conflicts are reported, never auto-fixed.

Your study window (From / Until / shortest useful block) is in Settings →
Time, and is what “open time” is measured against.

## What Phase 3 adds — courses and terms

**Course Manager** (`/courses`) has five sections: Courses (grouped by term,
with separate *Time*, *Coursework done* and *Grade* meters), Terms, Schools &
programs, Instructors, and Academic history. **Set up a course** is a guided,
five-step setup (school → term or no term → course → optional extras →
review); only a school and a course name or code are required, and answers are
kept as a draft if you leave.

* **Schools & programs** — student ID, portal, LMS, advisor and contact,
  enrollment status, notes. Programs: associate/bachelor/master/doctoral
  degrees, certificates, prerequisite coursework, professional certifications
  and continuing education.
* **Terms** — academic year, start/end, registration open/close, withdrawal
  and tuition deadlines (they appear on the dashboard schedule), breaks, and
  registered credits worked out from the term's courses. Semesters,
  quarters, accelerated sessions, rolling enrollment and self-paced terms
  (no end date needed). Overlapping terms are allowed and explained. Elapsed
  and remaining days (excluding breaks) are calculated.
* **Course workspace** (`/courses/:id/...`) — the same 14 tabs in the same
  order for every course: Overview, Units, Assignments, Discussions, Quizzes,
  Exams, Seminars & lectures, Readings, Grades, Study notes, Resources,
  Announcements, Syllabus, Instructor. Formats: online, asynchronous,
  synchronous, hybrid, in-person, laboratory, clinical, competency-based and
  self-paced. Each course has its own colour, icon, textbooks and target grade.
* **Units** — weeks, units, modules, chapters or your own sections, with dates,
  objectives, readings, assignments, discussion posts and responses, quizzes,
  seminars, materials, files and notes. Progress comes from the unit's
  required items; status can be set by hand. The current unit is found from
  the dates unless you pick one. Weekly units can be generated from the
  course dates (existing weeks are never duplicated). Completed units start
  collapsed and can be hidden.
* **Grading** — per course: weighted categories, total points or pass/fail;
  percent, letter or both; your own letter scale with grade points;
  extra credit; drop-lowest; late, attendance and extra-credit policies.
  There is no shared default scale: without a scale, no letter is shown.
  The Grade Tracker shows every course's standing and target gap.
* **Syllabus import** — PDF (read with pdf.js, on this device), Word .docx,
  RTF and text. The original is saved first. A review screen lists everything
  found (course details, instructor, objectives, textbooks, categories and
  weights, scale, policies, units, dated assignments and exams) with the line
  it came from. Dates without a year, day/month ambiguity, missing times and
  weights that do not total 100% must be confirmed before importing. Nothing
  missing is filled in. Re-importing the same file reuses the saved original
  and skips everything already in the course. Scanned (image-only) PDFs are
  reported as unreadable rather than guessed at.
* **Instructors** — one directory reused across courses (matched by name at
  the same school, or by email), with office hours, preferred contact and links.
* **Documents** — syllabi, rubrics, slides, seminar transcripts, textbooks,
  study guides, instructions, announcements, completed work and notes; link
  to a course and unit (a course is only *suggested* from the file name);
  search, category, course, unit and tag filters; previews for text, images
  and PDFs.
* **History** — completed, withdrawn, incomplete and repeated courses, final
  grades, credits earned (only when you confirm credit was earned), term GPA
  (only when every graded course has grade points in its own scale) and
  achievements. Archiving a course or term keeps its assignments, grades,
  documents and study history, and can be undone.
* **Accessibility** — one-course focus (narrows the course list and
  dashboard), “hide finished work” everywhere, predictable tabs, heading focus
  on page change (but not when switching tabs inside a course), drafts in
  every form, and instructions one tap away from each assignment.

## Architecture

```
src/
  db/
    schema.ts        Types for every table (single source of truth)
    database.ts      Dexie/IndexedDB schema + versioning
    relations.ts     Every foreign key and what happens on delete/archive
    repository.ts    create / update / archive / restore / delete / impact preview
    preferences.ts   User preferences with forward-compatible defaults
    drafts.ts        Auto-saved incomplete form work
    backup.ts        JSON backup/restore, optional AES-GCM passphrase encryption
    demoData.ts      Removable sample data (isDemo = 1)
  integrations/      LMS adapter contract + honest status registry
  lib/conflicts.ts   Recurrence expansion + overlap detection (reports only)
  modules/registry.ts  Module list: route, icon, purpose, tables, planned features
  components/        App shell, UI kit, reusable RecordManager
  pages/             Dashboard, Settings, generic ModulePage, NotFound
  state/             Preferences (optimistic, live) and toast messages
```

### Data model

Every record has a UUID `id`, `createdAt`/`updatedAt`, `archived` +
`archivedAt` + `archiveBatchId`, `isDemo`, and a `source` (manual, csv, excel,
ics, syllabus, lms, backup, demo — with `externalId` for future syncing).

Tables: schools, programs (degree programs, credit-hour or competency-based),
terms, instructors, courses, gradingCategories, assignments,
assignmentSubtasks, exams, grades, classSchedules, personalSchedules,
scheduleExceptions (one-off changes to recurring patterns), calendarEvents,
studySessions, documents (+ documentBlobs for file bytes), academicGoals,
reminders, routineTemplates, routineRuns (progress of a routine for one day or
week; added in schema version 2), integrationConnections, and from schema
version 3: gradingPolicies (one per course), units, learningItems (readings,
seminars, lectures, materials), syllabusImports (fingerprint of each import,
to avoid duplicates) and achievements — plus preferences and drafts.

Duplicates are refused at the source (`lib/courses.ts` finders,
`DuplicateError`): the same course code in the same term, the same instructor
at a school, the same assignment/exam title and date in a course, the same
calendar event, unit or reading.

### How modules stay connected

* **One source of truth.** Deadlines live on assignments, exam times on exams,
  class times on class schedules. The calendar, dashboard and reminders read
  these records rather than copying them, so an edit anywhere shows everywhere.
* **Live queries.** Pages use `useLiveQuery`, so any change re-renders every
  page that depends on it immediately.
* **Relationship rules** (`relations.ts`): `cascade` for records that only
  make sense with their parent (a course's assignments), `nullify` for records
  with their own value (grades, documents, study logs, goals). Deletes show a
  plain-language impact summary first; deleting a record that would remove
  other important records needs the word “delete” typed.
* **Archive, don't lose.** Archiving a term archives its courses and
  coursework as one batch; restoring brings the whole batch back.

### Schedule conflicts

`lib/conflicts.ts` expands recurring patterns (weekly, every other week,
monthly drill weekends, overnight shifts) and reports overlaps. It never
changes a commitment — deciding is left to you.

### Integrations

`integrations/registry.ts` defines the `LmsAdapter` contract for Brightspace,
Canvas and Blackboard. **None are connected or functional yet**; the app says
so in Settings → Connections. CSV, Excel, syllabus, and .ics import/export are
listed as planned. JSON backup/restore is the only working data tool.

### Security & privacy

* Data stays in this browser's IndexedDB; the built app ships a strict
  Content-Security-Policy that blocks all outside network access.
* Fonts are bundled locally (no Google Fonts requests).
* Backups can be encrypted with a passphrase (PBKDF2-SHA-256 → AES-GCM-256).
* Backup files are validated before anything is replaced, and restores run in
  one transaction (all or nothing).
* Settings → Your data can ask the browser to protect storage from automatic
  cleanup.

### Adding to the schema later

Add fields freely (IndexedDB stores whole objects). To add a table or an
index, add a new `this.version(n).stores({...})` in `database.ts` — never edit
version 1 — then add the type to `schema.ts`, the table to `ENTITY_TABLES`,
and any links to `relations.ts`. Backups, demo removal, archive and delete
pick the new table up automatically.

## Tests

* `npm test` — 77 unit tests. Phase 3: term timing with breaks and
  open-ended terms, overlaps, registered credits, unit progress and current
  unit (by date and manual), weekly unit plans, letter scales and standings
  (weighted, points, pass/fail, extra credit, drop-lowest, no scale → no
  letter), history and GPA rules, duplicate finders, syllabus parsing (text,
  .docx, RTF, ambiguous dates and years, categories, scale, textbooks,
  schedule lines), and database actions — course creation with minimal
  fields, overlapping and self-paced terms, syllabus import and re-import with
  no duplicates, category edits, finishing, repeating and archiving with
  history kept. Earlier phases: CRUD, cascade/nullify deletes, batch archive and
  restore, preferences defaults, drafts, demo data removal that keeps your own
  records, plain and encrypted backups, schedule conflicts, and the dashboard
  maths — progress, remaining work, grade weights, course grades (ungraded ≠
  zero, drop-lowest), priority scoring and overrides, day building with
  overnight shifts and exceptions, week summary, forecast, routine periods,
  focus timer, grade recording and routine pause/reschedule.
* `npm run test:e2e` — 110 browser checks. Phase 3: guided setup from an
  empty app, wizard drafts, overlapping and self-paced terms, syllabus import
  from text and PDF with required confirmations, re-import without
  duplicates, weekly units, current-unit override, hiding completed units,
  grading structure changes, all 14 course tabs (order + axe), persistence
  after reload, archive and restore keeping grades/units/documents,
  one-course focus, history, axe scans of every Course Manager section, Grade
  Tracker and Resources, and no sideways scrolling at all four widths.
  Phase 2: empty-state setup, every
  quick action, priority override, schedule conflict notice, assignment
  filters and updates, course colours, customize (hide/move/collapse/presets)
  surviving reload, routines, focus mode timer exit/resume, filters, axe scans
  of the dashboard and its dialogs, no sideways scrolling at all four widths.
  Phase 1: every route, current-page marking,
  heading focus, skip link, axe-core WCAG 2.1 AA + best-practice scans of all
  12 pages in standard and detailed views plus high-contrast/large-text,
  no sideways scrolling at 375 / 768 / 1280 / 1680 px, 44px tap targets,
  mobile drawer keyboard behaviour, persistence across reloads, drafts,
  archive/undo, delete confirmation, sample data, backup → erase → restore,
  and focus mode.

## Roadmap

* **Phase 2** ✓ Academic Dashboard.
* **Phase 3** ✓ Course & semester management, Grade Tracker, Academic
  Resources, syllabus import.
* **Next** — Assignment Tracker, Weekly Schedule, Academic Calendar, Study
  Center and Exam Planner pages; CSV/Excel and .ics import/export; OCR for
  scanned syllabi.
* **Phase 4** — Goals, Automation Center (routines, capped reminders),
  academic reset mode, LMS connectors (each only after it is built and tested).
