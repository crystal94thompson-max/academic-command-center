# Academic Command Center

A calm, structured academic planner for a working college student — built for
predictability, one-step-at-a-time focus, and accountability without shame.
All data lives on your device (IndexedDB). Nothing is sent to a server.

**Status: Phase 6 expansion — Bottom-Up Learning System.** The foundation
(Phase 1), the working dashboard (Phase 2), full course management (Phase 3),
the Assignment Tracker (Phase 4), the Academic Calendar and Weekly Schedule
(Phase 5), and now a working Study Center built for comprehension before
memorization: concepts organised from foundational terminology up to clinical
application, an interactive concept map with prerequisites, concept
workspaces with nursing templates, mastery levels you set yourself, practice
questions with knowledge-gap tracking, a question inbox, learning modes and
exam preparation. The Exam Planner, Goals and Automation pages are still
read-only previews.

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

## What Phase 5 adds — calendar and schedule

**Academic Calendar** (`/calendar`)

* Day, Week, Month, Semester (week-by-week table), Year (busyness heat map),
  Agenda and Timeline views, with previous / next / Today, a date jump and
  deep links (`#/calendar?view=day&date=2026-12-14`). The view, date, filters
  and hidden calendars are remembered.
* Thirteen built-in calendars (classes, deadlines, exams, clinicals, labs,
  study, appointments, holidays, registration, personal, work, military,
  milestones), each with a colour you can change, plus your own calendars.
  Course work always uses its course colour. Search, course and "show done"
  filters.
* Click or drag on the grid to create; drag to move; drag the bottom edge to
  resize; Alt + arrows (Alt + Shift + Up/Down to resize) from the keyboard.
  Moves show Undo. Moving study time never touches a deadline; moving an
  official deadline or exam always asks first; moving one class or shift
  becomes a one-day change.
* Events: all-day, overnight, repeating (daily, weekly on chosen days, every
  other week, monthly, yearly; until a date or a number of times), with
  "this occurrence / this and future / all" editing, cancel or restore one
  occurrence, duplicate, attachments, reminders, and single-event .ics export.
* Import .ics (preview, choose events, pick a calendar and course; importing
  the same file again adds nothing) and export what is shown or a whole term.
  Print the current view.

**Weekly Schedule** (`/schedule`)

* **Today** — focus mode (Now and Next), top 3 priorities, today's schedule,
  time blocks (Done / Later / Skip), due today, the next three days, work
  with no time scheduled ("Find time"), and what you finished. Unfinished
  blocks can be moved to new free time; deadlines stay the same.
* **This week** — scheduled vs free hours, workload, deadlines, exams,
  clinicals and commitments, weekly goals, and a five-step guided planning
  review on your chosen planning day.
* **Classes & commitments** — class meeting patterns (instructor, days,
  times, term dates, building/room, online link, format, materials, travel
  and prep time); sessions are generated only within the dates and skip
  breaks and holidays. Work, military and personal commitments; upcoming
  one-day changes; planning preferences (study hours, block length, breaks,
  daily maximum, overload threshold, exam prep).
* **Clinicals** — rotations (facility, unit, specialty, instructor, shift
  pattern, arrival time, required hours, travel, prep, documentation,
  post-clinical work). Logged hours are stored separately from scheduled
  hours. Text that looks like patient information (names, dates of birth,
  room/bed or record numbers) is flagged and must be confirmed before saving.
* **Conflicts & insights** — overlapping classes, conflicting commitments,
  too little travel time, double-booked study, overloaded days, too little
  exam prep and assignments with no work time, each with a suggestion and
  never an automatic change. Analytics from your own records only: this week
  vs last, this month vs last, study by course, busiest days, planned vs
  actual, how many blocks were done as planned, and clinical hours.

**Scheduling assistant** — suggests study blocks in free time before each
deadline (respecting your study hours, block length, breaks, daily maximum
and travel), which you accept, adjust or reject one at a time. It never
overwrites or moves anything already scheduled. It is also available from the
assignment panel ("Find time for this").

**Reminders** — the bell in the top bar lists in-app reminders for classes,
deadlines, exams, clinicals, study blocks, registration dates and weekly
planning, with several per item, quiet hours, a daily limit, snooze and
dismiss. **They work only while the app is open.** Phone, email and desktop
notifications need a notification service this app does not have, and the
app says so.

**Calendar sync** — Google Calendar and Outlook have a defined adapter
contract (`CalendarSyncAdapter`) and are shown as **Not connected** in
Settings → Connections. Live sync stays off until OAuth sign-in and the
provider API connection are built and configured; nothing is sent anywhere.

**Integration** — one source of truth: assignments, exams, study sessions,
class patterns, terms and learning items are read live, never copied into
events, so nothing is duplicated. The dashboard schedule includes clinical
shifts and links to the calendar and planner; the assignment panel shows
planned vs actual study time and asks before an official due date changes;
term forms gain an add/drop deadline.

## What Phase 6 adds — the bottom-up learning system

This covers sections 12–22 of the Phase 6 brief (the "expansion"). Sections
1–11 of Phase 6 were not received; the Study Center here is a working first
version that a fuller Study Center and Exam Prep Center can build on.

**Study Center** (`/study`), with six tabs: Learn, Concept map, Question
inbox, Practice & gaps, Exam prep and Progress.

* **Learning architecture.** Course → unit or module → seven levels, always in
  this order: foundational terminology, individual concepts, mechanisms &
  processes, concept relationships, integrated understanding, clinical
  application, knowledge assessment. Breadcrumbs show where you are; the app
  remembers your course, unit, the last concept you opened and which sections
  were open.
* **Knowledge dependency map.** Each concept lists the concepts it builds on
  (prerequisites) and related concepts (both ways). The map lays foundations
  on the left and application on the right, with arrows from foundation to
  what builds on it. Every concept is a button: selecting one highlights what
  it rests on and what builds on it, marks missing foundations and concepts
  you flagged as confusing, and opens a detail panel. A recommended learning
  sequence orders every concept after its foundations; loops are refused when
  you link, and any found in older data are named.
* **Struggling → step back.** "I'm struggling with this", or two of your last
  three practice answers wrong, switches the concept to a review of its
  foundations (weakest first) instead of repeating the advanced material.
  Recommendations do the same.
* **Concept workspace** (`/study/concept/:id`). Short, foldable sections:
  definition, terminology (linked terms with their definitions one click
  away), foundational knowledge, how it works, why it works, step-by-step
  mechanism, related concepts, visual explanation, real-world examples,
  clinical applications, misconceptions, personal notes and practice
  questions. Add, reorder, hide and remove sections; save
  any layout as your own template. Terms from the course that appear in a
  section are listed under it with their definitions.
* **Nursing templates** (customizable): disease process (normal anatomy and
  physiology first, then pathophysiology … complications), pharmacology
  (classification, relevant A&P, mechanism of action … patient education) and
  clinical skill (purpose, foundations, equipment … documentation, with a
  rationale section). Switching template keeps everything you wrote.
* **Mastery levels**: Not introduced, Introduced, Recognizing, Understanding,
  Connecting, Applying, Mastered. Tracked separately from assignment
  completion and study time. It changes only by your self-assessment,
  understanding you demonstrated, or a practice suggestion you accept.
  Finishing a study or focus session never changes it, practice alone can
  never mark a concept Mastered, and choosing Mastered asks you to confirm.
  Every change is kept in a history.
* **Gap detection.** After a wrong practice answer you name what made it hard:
  missing terminology, missing foundational knowledge, misunderstood
  mechanism, difficulty connecting concepts, difficulty applying knowledge,
  memory or recall, or misinterpreted question. Practice & gaps groups the
  last 30 days by difficulty and links to a targeted review that opens the
  right sections (for missing foundations, the foundation itself).
* **Question & curiosity inbox.** Question, course, related concept, where it
  came up (lecture, reading, clinical, independent), priority, answer,
  supporting references and status (open, researching, answered). Unanswered
  questions appear in your recommended study sessions.
* **Learning modes**: bottom-up (the default), top-down overview, sequential,
  concept map, clinical application, quick review and exam preparation. Each
  course can use its own mode; the mode changes the order of concepts and
  sections and what is shown.
* **Cognitive load.** At most three study suggestions at once (adjustable in
  Settings → Study Center); sections fold away; advanced sections in
  bottom-up mode wait behind "Show them now" until the basics are understood;
  "Hide nonessential sections" and quick review show only the core.
* **Materials.** Link documents you already have, or upload slides, textbook
  chapters, study guides or notes (stored on this device), with where in them
  ("Chapter 4, pp. 110–118"). "Import terms" copies "Term: definition" lines
  from your own pasted material word for word, requires a citation, marks
  them "From source", and links rather than duplicates terms you already have.
* **Where text comes from** is always shown: "Your notes", "From source" (with
  the citation) or "AI-generated — check it". Editing source text turns it
  into your notes and keeps the citation.
* **Exam prep.** Each upcoming exam lists the concepts it covers (linked ones,
  plus the concepts in its unit), weakest first and in foundation order, with
  a progress bar and "Schedule prep".
* **Progress.** Concepts by mastery and level, concepts that moved up this
  week, practice accuracy over 30 days, the difficulties you named, open
  questions and time studied on concepts.

**Connected to the rest of the app.** "Study in focus mode" starts a focus
session linked to the concept (the focus view shows the concept and reminds
you that finishing does not change mastery); "Schedule review" creates a time
block linked to the concept, which the block dialog shows; the dashboard has a
"Study next" section; each course page has "Study concepts"; the assignment
panel has "Related concepts"; exams on the calendar have "Review concepts";
Settings has a Study Center section (default mode, number of suggestions,
your templates) and lists AI learning support as not configured. Sample data
includes a small bottom-up example in HSC 201 › Cells (five concepts with
short standard definitions, one practice question and one open question).

**AI processing is not set up.** `integrations/registry.ts` defines a
`LearningAiAdapter` contract for terminology extraction, concept
identification, suggested prerequisites, step-by-step explanations, practice
question generation and gap identification, with the rule that anything it
returns is saved as `origin: 'ai'` with its sources and never overwrites your
own or source text. No provider is connected, nothing is generated, and no
material leaves the device.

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
  lib/learning.ts    Phase 6: levels, mastery, templates, modes, dependency
                     graph, gaps, recommendations, term extraction, map layout
  db/learningActions.ts  Phase 6: concepts, sections, links, mastery,
                     materials, practice and the question inbox
  components/study/  Phase 6: Learn, Concept map, inbox, practice, exam prep,
                     progress, linked-concepts and shared forms
  modules/registry.ts  Module list: route, icon, purpose, tables, planned features
  components/        App shell, UI kit, reusable RecordManager
  pages/             Dashboard, Settings, Study, ConceptWorkspace, generic
                     ModulePage, NotFound (and one page per built module)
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
taskTemplates (your own step lists); from schema version 5: calendars (your
own calendars), clinicalRotations, clinicalLogs (hours you completed) and
weeklyPlans (goals and planning steps per week); from schema version 6:
concepts (sections, prerequisites, related concepts, mastery and its
history), conceptMaterials (documents linked to a concept, with location),
practiceQuestions (with each attempt and the difficulty you named) and
learningQuestions (the question inbox) — plus preferences and drafts.
Version 6 also adds `conceptIds` to assignments and exams and `conceptId` to
study sessions.
Version 5 also adds event repetition and per-occurrence changes, class format,
building/room, travel and prep time, time-block types, reminder keys and the
term add/drop deadline. Version 4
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
monthly drill weekends, overnight shifts) and reports overlaps. Phase 5's
`lib/calendar.ts` turns every source (events, classes, clinicals,
commitments, blocks, deadlines, exams, term dates) into calendar occurrences
on the fly, and `lib/scheduling.ts` finds free time, suggests blocks and
detects conflicts. None of them change a commitment — deciding is left to you.

### Integrations

`integrations/registry.ts` defines the `LmsAdapter` contract for Brightspace,
Canvas and Blackboard, and `CalendarSyncAdapter` for Google Calendar and
Outlook. **None are connected or functional yet**; the app says so in
Settings → Connections. `LearningAiAdapter` (Phase 6) describes AI help for
the Study Center; it is not configured either. Working data tools: JSON backup/restore and .ics
import/export (`lib/ics.ts`). CSV and Excel import are planned.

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

* `npm test` — 171 unit tests. Phase 6: templates and custom templates,
  section order and progressive reveal per learning mode, the dependency
  graph (foundations, dependents, loops refused, learning sequence, missing
  foundations, readiness), gap summaries, struggle review that steps back to
  foundations, practice suggestions that never reach Mastered, capped and
  de-duplicated recommendations (including open questions and exams), term
  extraction that copies source text exactly, learning analytics, the map
  layout, and database actions — concepts with duplicate refusal and the
  patient-information guard, template switching that keeps your text,
  section editing that keeps citations, prerequisite cycles refused, two-way
  related links, mastery history, deleting a concept and every link to it,
  materials, term import with citations and no duplicates, practice attempts
  and classification, the question inbox, and a schema v5 → v6 upgrade that
  keeps existing data. Phase 5: recurrence (weekly, every other
  week, monthly, until/count), per-occurrence overrides, class sessions
  within term dates skipping breaks and holidays, one-day exceptions, layout
  of overlapping items, free-time windows with breaks and travel, study
  suggestions that never overlap, conflict kinds (class overlap, travel,
  double-booked, overloaded, exam prep, unscheduled work), clinical hours
  (scheduled vs logged), patient-information detection, analytics, the
  semester timeline, .ics parsing and writing (folding, time zones, RRULE,
  EXDATE, RECURRENCE-ID), reminders (offsets, quiet hours, daily limit,
  weekly planning), and database actions — this/future/all edits, moving
  blocks without touching deadlines, import without duplicates, weekly
  goals, and a schema v4 → v5 upgrade that keeps existing data. Phase 4: deadline bands and countdowns,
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
* `npm run test:e2e` — 163 browser checks. Phase 6: the Study Center with
  bottom-up as the default, concepts added level by level starting at "Not
  introduced", prerequisites and refused loops, advanced sections held back
  then revealed, a section saved as source text only with a citation and kept
  after reload, custom sections added/hidden/restored, mastery unchanged by a
  focus session and Mastered asking first, a wrong answer classified and
  driving a targeted review of the foundation, "I'm struggling" stepping
  back, the question inbox (answer required, references saved), term import
  with citation and no duplicates, the concept map and learning sequence,
  per-course learning modes and quick review, exam prep and progress, honest
  AI status, deleting a concept and its links, the dashboard, course page,
  assignment panel and calendar integrations, axe scans of every tab and the
  workspace, no console errors, and no sideways scrolling at all four widths.
  Phase 5: all seven calendar
  views and navigation with axe scans, hiding a calendar (remembered after
  reload), creating a weekly event and changing one occurrence only, deleting
  a series, dragging a study block to a new time with the deadline unchanged,
  moving a deadline asking first, the assignment panel's due-date
  confirmation and Find time, a class schedule that skips a break, a clinical
  rotation with logged hours and the patient-information guard, .ics import
  twice without duplicates and export, honest reminder and sync wording,
  weekly planning saved across reload, no console errors, and no sideways
  scrolling of any calendar view or schedule tab at all four widths. Phase 4: every view with axe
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

## Known limitations (Phase 6)

* Sections 1–11 of the Phase 6 brief were not received; this release builds
  sections 12–22 inside a working Study Center. The Exam Planner page
  (`/exams`) is still a preview; exam preparation lives in Study Center →
  Exam prep.
* AI processing is not configured: nothing is extracted, explained or
  generated automatically. "Import terms" only copies "Term: definition"
  lines you paste from your own material.
* Uploaded files are stored and linked, but their contents are not read; link
  the page or slide range yourself.
* The concept map is laid out automatically by level and order; you cannot
  drag nodes. Very large courses scroll inside the map, and the learning
  sequence list beneath it carries the same information.
* Mastery is self-reported by design; the app suggests changes from practice
  but never decides for you.

* Reminders appear only in the app while it is open; nothing reaches a phone,
  email or desktop.
* Google Calendar and Outlook live sync are not connected (adapter contract
  only). Use .ics files for a one-time copy.
* .ics import supports the common repetition rules (daily, weekly on chosen
  days, every other week, monthly, yearly, until, count, excluded dates and
  changed occurrences). Rules the app cannot represent — such as "second
  Tuesday of the month" or "every 3 weeks" — are approximated (for example as
  the same date each month) and listed as a warning before you import.
* Times are shown in this device's time zone; imported times with a named
  zone are converted on import.
* The patient-information check is a pattern check, not a guarantee: you are
  asked to confirm, and it cannot catch everything.

## Roadmap

* **Phase 2** ✓ Academic Dashboard.
* **Phase 3** ✓ Course & semester management, Grade Tracker, Academic
  Resources, syllabus import.
* **Phase 4** ✓ Assignment & deadline management.
* **Phase 5** ✓ Academic calendar & schedule management.
* **Phase 6 expansion** ✓ Bottom-up learning system in the Study Center.
* **Next** — the rest of Phase 6 (sections 1–11, once received) and a full
  Exam Planner page; AI learning support (needs a configured provider); phone/email/desktop
  notifications (needs a notification service); live Google/Outlook sync
  (needs OAuth and API setup); CSV/Excel import; OCR for scanned syllabi; Goals, Automation Center, academic reset mode, LMS
  connectors (each only after it is built and tested).
