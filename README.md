# Academic Command Center

A calm, structured academic planner for a working college student — built for
predictability, one-step-at-a-time focus, and accountability without shame.
All data lives on your device (IndexedDB). Nothing is sent to a server.

**Status: Phase 4 — Assignment & Deadline Management.** The foundation
(Phase 1), the working dashboard (Phase 2), full course management (Phase 3),
and now the Assignment Tracker: list, calendar and Kanban views, step-by-step
breakdowns, explained priorities, repeating assignments, Quick add with an
Assignment Inbox, and a detail side panel that opens from anywhere. The
Course Manager, Assignment Tracker, Grade Tracker and Academic Resources pages
are working; the remaining module pages (Calendar, Weekly Schedule, Study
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

## What Phase 4 adds — assignments and deadlines

The **Assignment Tracker** (`#/assignments`) is the single place for every
assignment, built on the same records the dashboard, courses and semesters use,
so a change anywhere shows everywhere.

* **Views** — All, Due today, This week, Upcoming, Overdue, Completed, Inbox,
  By course, By semester, a month Calendar (an agenda of days with work due on
  phones) and a Kanban Board. Search, course, semester, category, priority and
  stage filters plus the sort order are kept when you switch views and after a
  refresh. On phones the filters fold behind “Filters & sort”.
* **Fields** — title; school, semester and course (courses are grouped by
  school and semester); category; instructions; available date; due date and
  time; your own earlier target date; estimated time; time already spent (study
  timer sessions are added on top); priority override; total points; weight
  (only if your syllabus states it — otherwise it is worked out from the
  grading categories, or left unknown); grading category; week or module;
  submission link and confirmation; rubric; files; notes; prerequisites (“must
  be finished first”); repeating schedule. Categories: discussion posts,
  discussion replies, quizzes, take-home or online exams, essays, research
  papers, projects, readings, seminars, homework, clinical paperwork, skills
  assessments, labs, general and other.
* **Kanban workflow** — Not started, Planning, In progress, Ready for review,
  Ready to submit, Submitted, Graded. Drag a card by its handle (mouse, pen or
  touch; the board and page scroll while you hold near an edge) or use the
  stage menu on each card (the keyboard and screen-reader route). Submitted
  and graded work stops counting as unfinished in every list, count and
  priority. Dropping on Graded without a grade offers to record one.
* **Steps** — each with optional minutes and deadline, a checkbox, reordering
  and inline renaming. Progress comes from ticked steps. Thirteen generic
  starting templates (the research paper one is: review instructions, review
  rubric, find sources, outline, introduction, body paragraphs, conclusion,
  verify citations, proofread, submit) carry **no time estimates**, so nothing
  is assumed; applying one twice adds nothing. Save any assignment's steps as
  your own reusable template.
* **Priority** — Critical, High, Medium or Low from time remaining, grade
  weight, estimated remaining work against the time left, progress, overdue
  status and prerequisites. Every level shows its reasons in plain words and
  says what is unknown (“No time estimate yet”). Overdue work and anything due
  within a day is always at least Critical. You can override the level; the
  suggestion stays visible beside your choice.
* **Detail side panel** — opens over any page (dashboard, course, tracker):
  overview with countdown, progress and stage; why this priority; steps and
  templates; every field with autosave and inline validation; instructions and
  rubric; files (stored on this device); study sessions (schedule one, or
  start a focus session); notes; grade (recorded into the course grade);
  submission; repeating schedule; archive (with undo) and delete (confirmed).
* **Repeating assignments** — weekly or every two weeks, due day and time, start
  and end date (the course or semester end is suggested), optional points,
  estimate and steps. Each due date becomes its own numbered assignment.
  Saving again never makes copies: untouched future ones follow schedule
  changes, ones past a shortened end date are archived (not deleted), started
  or finished work is never touched, a deleted occurrence is never re-created,
  and one you already entered by hand is skipped.
* **Deadline intelligence** — Overdue, Due today, Due tomorrow, Due in 2–3
  days, This week and Upcoming badges. Strong colours are kept for overdue and
  urgent work only. Workload warnings flag days in the next two weeks with two
  or more major assignments (a big kind of work, ≥10% of the grade, or an
  estimate of three hours or more) and say why each one counts.
* **Quick add** — in the header on every page (or Alt+N). Only a title is
  needed; without a course and due date it waits in the **Assignment Inbox**
  until you file it. Paste Canvas, Brightspace or syllabus text: it is kept
  word for word as the instructions, and any title, due date, available date
  and points written in it are offered as suggestions (with a note when, say,
  the year was not written) that you can untick.
* **Analytics** — active, overdue, still due this week, estimated work left
  (and how many have no estimate), weekly completion, on-time submission
  rate, workload by course, and estimated vs actual time on finished work —
  all from your own records, shown as “—” when there is nothing to measure.
* **Connected everywhere** — dashboard assignment rows show deadline badges,
  an Inbox reminder and a link to the tracker; the daily checklist on the
  dashboard lists assignments due today and steps whose deadline is today
  (tick them off there); course tabs show deadline badges and offer repeating
  assignments; each term card shows open, due-this-week and overdue counts
  with a link to the tracker filtered to that semester.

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
to avoid duplicates) and achievements; from schema version 4: recurrenceRules
(repeating assignments, with the occurrences you deleted on purpose) and
taskTemplates (your own step lists) — plus preferences and drafts. Version 4
also adds assignment fields (target date, time spent, priority override,
weight, rubric, submission confirmation, prerequisites, inbox flag, and the
occurrence key that stops a repeating assignment being generated twice).
Opening older saved data upgrades it in place without changing it.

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

* `npm test` — 106 unit tests. Phase 4: deadline bands and countdowns,
  target dates, smart priority (overdue floor, weight, tight workload,
  progress, prerequisites, overrides with reasons, unknowns stated),
  views/filters/sort/grouping, workload warnings, analytics, repeating dates,
  templates without duplicates, pasted-text suggestions, and database actions
  — validation, duplicates, inbox filing, stage moves, steps and templates,
  repeating generation that never duplicates and remembers deletions, and a
  schema v3 → v4 upgrade that keeps existing data. Phase 3: term timing with breaks and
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
* `npm run test:e2e` — 126 browser checks. Phase 4: every view with axe
  scans, filters and sort kept across views and refresh, dragging cards across
  the board (including columns that start off-screen) and the stage menu,
  dashboard sync after a move, Quick add (title only, Alt+N, duplicate
  refused), pasted Canvas text, panel autosave/validation/templates/progress/
  override surviving refresh, the dashboard due-today checklist, repeating
  assignments without duplicates, grade/submit/archive/undo from the panel,
  course and term integration, no console errors, and no sideways scrolling
  at all four widths. Phase 3: guided setup from an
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
* **Phase 4** ✓ Assignment & deadline management.
* **Next** — Weekly Schedule, Academic Calendar, Study Center and Exam Planner
  pages; reminders/notifications; CSV/Excel and .ics import/export; OCR for
  scanned syllabi; Goals, Automation Center, academic reset mode, LMS
  connectors (each only after it is built and tested).
