import { db } from './database';
import { updatePreferences } from './preferences';
import { RELATIONS } from './relations';
import { newId, nowISO } from './repository';
import { ENTITY_TABLES, type BaseRecord, type EntityTable, type ID, type Recurrence } from './schema';
import { occurrenceDates, occurrenceTitle } from '../lib/assignments';
import { templateSections } from '../lib/learning';
import type { Concept, ConceptLevel, MasteryLevel } from './schema';

/**
 * Optional demonstration data. Everything here is fictional, generated
 * relative to today's date, and marked isDemo = 1 so it can be removed
 * cleanly without touching anything you entered yourself.
 */

const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
};
const at = (offset: number, hh: number, mm = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  d.setHours(hh, mm, 0, 0);
  return d.toISOString();
};

function base(): BaseRecord {
  const ts = nowISO();
  return { id: newId(), createdAt: ts, updatedAt: ts, archived: 0, archivedAt: null, archiveBatchId: null, isDemo: 1, source: { kind: 'demo' } };
}

const weekly = (days: Recurrence['daysOfWeek'], startTime: string, endTime: string): Recurrence => ({
  frequency: 'weekly',
  daysOfWeek: days,
  startTime,
  endTime,
  startDate: day(-30),
  endDate: day(75),
});

export async function loadDemoData() {
  // Weekdays relative to today so the sample schedule always has something today.
  const t = new Date().getDay();
  const dow = (offset: number) => ((t + offset) % 7) as Recurrence['daysOfWeek'][number];
  const school = {
    ...base(), name: 'Example State University', shortName: 'ESU', kind: 'university' as const, lmsProvider: 'canvas' as const, color: '#D8A7B4',
    studentId: 'S0000000', enrollmentStatus: 'enrolled' as const, advisorName: 'Sample Advisor', advisorEmail: 'advising@example.edu', advisorContact: 'Book through the advising portal',
  };
  const online = { ...base(), name: 'Sample Online College', shortName: 'SOC', kind: 'online' as const, lmsProvider: 'brightspace' as const, color: '#B8C7B1' };
  const program = { ...base(), schoolId: school.id, name: 'B.S. Health Sciences (sample)', degreeType: 'bachelor' as const, structure: 'credit_hour' as const, status: 'active' as const, creditsRequired: 120 };
  const cbe = { ...base(), schoolId: online.id, name: 'Competency Certificate (sample)', degreeType: 'certificate' as const, structure: 'competency_based' as const, status: 'active' as const };
  const term = {
    ...base(), schoolId: school.id, programId: program.id, name: 'Sample Term', termType: 'semester' as const, startDate: day(-30), endDate: day(75), status: 'current' as const,
    withdrawalDeadline: day(20), tuitionDeadline: day(-25), breaks: [{ id: newId(), name: 'Mid-term break (sample)', startDate: day(30), endDate: day(36) }],
  };
  const pastTerm = { ...base(), schoolId: school.id, programId: program.id, name: 'Earlier Sample Term', termType: 'semester' as const, startDate: day(-160), endDate: day(-45), status: 'completed' as const };
  const term2 = { ...base(), schoolId: online.id, programId: cbe.id, name: 'Sample 8-Week Session', termType: 'accelerated' as const, startDate: day(-10), endDate: day(46), status: 'current' as const };
  const instructor = { ...base(), schoolId: school.id, name: 'Dr. Sample Instructor', email: 'instructor@example.edu', officeHours: 'Tue 2–4 pm', preferredContact: 'email' as const };

  const c1 = { ...base(), schoolId: school.id, termId: term.id, programId: program.id, instructorId: instructor.id, code: 'HSC 201', title: 'Anatomy & Physiology I (sample)', credits: 4, deliveryMode: 'in_person' as const, status: 'active' as const, color: '#EFC7D3', icon: 'microscope', unitLabel: 'week' as const, targetGrade: 'A-',
    description: 'A sample course used to show units, readings and a weighted grading structure.', objectives: 'Describe the levels of organisation in the body\nExplain how cells form tissues' };
  const c2 = { ...base(), schoolId: school.id, termId: term.id, programId: program.id, code: 'ENG 102', title: 'Academic Writing (sample)', credits: 3, deliveryMode: 'online_asynchronous' as const, status: 'active' as const, color: '#C9A96E' };
  const c3 = { ...base(), schoolId: online.id, termId: term2.id, programId: cbe.id, code: 'CBE 110', title: 'Foundations Competency (sample)', deliveryMode: 'competency_based' as const, status: 'active' as const, color: '#B8C7B1', startDate: day(-10), endDate: day(46) };

  const past = {
    ...base(), schoolId: school.id, termId: pastTerm.id, programId: program.id, code: 'BIO 101', title: 'Introductory Biology (sample)', credits: 3, deliveryMode: 'in_person' as const,
    status: 'completed' as const, color: '#B78FA3', finalGrade: 'B+', finalPercent: 88, creditEarned: 1 as const, completedAt: day(-45),
  };
  const units = ['Body organisation', 'Chemistry of life', 'Cells', 'Cells & tissues', 'Integumentary system', 'Skeletal system'].map((title, i) => ({
    ...base(), courseId: c1.id, number: i + 1, title, startDate: day(-30 + 7 * i), endDate: day(-24 + 7 * i), sortOrder: i,
  }));
  const readings = units.slice(0, 5).map((u, i) => ({
    ...base(), courseId: c1.id, unitId: u.id, kind: 'reading' as const, title: `Textbook chapter ${i + 1}`, required: 1 as const, done: (i < 4 ? 1 : 0) as 0 | 1,
  }));
  const seminar = { ...base(), courseId: c2.id, kind: 'seminar' as const, title: 'Live writing seminar (sample)', required: 1 as const, done: 0 as const, startsAt: at(2, 19), durationMinutes: 60, details: 'Online · link in the course portal' };
  const scale = [['A', 93, 4], ['A-', 90, 3.7], ['B+', 87, 3.3], ['B', 83, 3], ['B-', 80, 2.7], ['C+', 77, 2.3], ['C', 73, 2], ['C-', 70, 1.7], ['D', 60, 1], ['F', 0, 0]].map(([letter, min, points]) => ({ letter: letter as string, min: min as number, points: points as number }));
  const policies = [
    { ...base(), courseId: c1.id, method: 'weighted' as const, display: 'both' as const, scale, latePolicy: 'Sample: 10% off per day late.' },
    { ...base(), courseId: c2.id, method: 'weighted' as const, display: 'percent' as const, scale: [] },
    { ...base(), courseId: c3.id, method: 'pass_fail' as const, display: 'percent' as const, scale: [] },
    { ...base(), courseId: past.id, method: 'weighted' as const, display: 'both' as const, scale },
  ];
  const achievement = { ...base(), title: 'Dean’s List (sample)', date: day(-40), schoolId: school.id, termId: pastTerm.id };

  const cat1 = { ...base(), courseId: c1.id, name: 'Exams', weight: 50, sortOrder: 0 };
  const cat2 = { ...base(), courseId: c1.id, name: 'Labs', weight: 30, sortOrder: 1 };
  const cat3 = { ...base(), courseId: c1.id, name: 'Participation', weight: 20, sortOrder: 2 };
  const cat4 = { ...base(), courseId: c2.id, name: 'Discussions', weight: 30, sortOrder: 0 };
  const cat5 = { ...base(), courseId: c2.id, name: 'Essays', weight: 50, sortOrder: 1 };
  const cat6 = { ...base(), courseId: c2.id, name: 'Participation', weight: 20, sortOrder: 2 };

  const a1 = {
    ...base(), courseId: c1.id, categoryId: cat2.id, title: 'Lab report: cell structure', kind: 'lab' as const, dueAt: at(3, 23, 59), status: 'in_progress' as const, priority: 'high' as const, estimatedMinutes: 120, pointsPossible: 50, unitId: units[4].id,
    description: 'Describe the cell structures you observed in Lab 2. Include the completed data table, a labelled sketch, and a short discussion (300–400 words) comparing plant and animal cells. Submit as one PDF.',
  };
  const a2 = { ...base(), courseId: c2.id, categoryId: cat4.id, title: 'Discussion post: source evaluation', kind: 'discussion' as const, dueAt: at(1, 23, 59), status: 'not_started' as const, priority: 'normal' as const, estimatedMinutes: 45, pointsPossible: 20 };
  const a7 = { ...base(), courseId: c2.id, categoryId: cat5.id, title: 'Essay outline', kind: 'essay' as const, dueAt: at(5, 23, 59), status: 'planning' as const, priority: 'normal' as const, estimatedMinutes: 60 };
  // Your own earlier target date, and a dependency on the outline.
  const a3 = { ...base(), courseId: c2.id, categoryId: cat5.id, title: 'Essay draft', kind: 'paper' as const, dueAt: at(12, 23, 59), targetAt: at(10, 17), dependsOn: [a7.id], status: 'not_started' as const, priority: 'normal' as const, estimatedMinutes: 240, pointsPossible: 100 };
  const a4 = { ...base(), courseId: c1.id, categoryId: cat3.id, title: 'Reading quiz: chapter 3', kind: 'quiz' as const, dueAt: at(-1, 23, 59), status: 'not_started' as const, priority: 'normal' as const, pointsPossible: 10, unitId: units[4].id };
  const a5 = { ...base(), courseId: c2.id, categoryId: cat4.id, title: 'Discussion post: introductions', kind: 'discussion' as const, dueAt: at(-1, 23, 59), status: 'submitted' as const, submittedAt: at(-1, 20), priority: 'normal' as const, estimatedMinutes: 30, pointsPossible: 20 };
  const a6 = { ...base(), courseId: c3.id, title: 'Competency project: care plan', kind: 'project' as const, dueAt: at(9, 23, 59), status: 'not_started' as const, priority: 'normal' as const, estimatedMinutes: 600 };
  // A quick-captured item still waiting in the Assignment Inbox (no course or due date yet).
  const inboxItem = { ...base(), courseId: null, title: 'Library research workshop sign-up (sample)', kind: 'other' as const, status: 'not_started' as const, priority: 'normal' as const, inbox: 1 as const };
  // A weekly repeating discussion post, with its occurrences already created.
  const rule = {
    ...base(), courseId: c2.id, categoryId: cat4.id, title: 'Weekly reflection', kind: 'discussion' as const, frequency: 'weekly' as const,
    dueWeekday: new Date(`${day(3)}T12:00:00`).getDay(), dueTime: '23:59', startDate: day(1), endDate: day(45), estimatedMinutes: 45, pointsPossible: 10,
    steps: ['Do the week’s reading', 'Draft the post', 'Post it'], skippedKeys: [], paused: 0 as const,
  };
  const ruleItems = occurrenceDates(rule).map((o) => {
    const [y, m, d] = o.date.split('-').map(Number);
    return {
      ...base(), courseId: c2.id, categoryId: cat4.id, title: occurrenceTitle(rule, o.n), kind: 'discussion' as const, dueAt: new Date(y, m - 1, d, 23, 59).toISOString(),
      status: 'not_started' as const, priority: 'normal' as const, estimatedMinutes: 45, pointsPossible: 10, recurrenceId: rule.id, occurrenceKey: o.key, inbox: 0 as const,
    };
  });
  const ruleSteps = ruleItems.flatMap((a) => rule.steps.map((title, i) => ({ ...base(), assignmentId: a.id, title, sortOrder: i, done: 0 as const })));
  const steps = ['Re-read the lab handout', 'Fill in the data table', 'Write the discussion section', 'Proofread and submit'].map((title, i) => ({
    ...base(), assignmentId: a1.id, title, sortOrder: i, done: (i === 0 ? 1 : 0) as 0 | 1, estimatedMinutes: 30,
  }));

  const exam = { ...base(), courseId: c1.id, categoryId: cat1.id, title: 'Unit 1 exam', examType: 'midterm' as const, startsAt: at(9, 10), durationMinutes: 75, format: 'in_person' as const, location: 'Science Hall 120', status: 'upcoming' as const, pointsPossible: 100, unitId: units[5].id };
  const grade = { ...base(), courseId: c1.id, categoryId: cat2.id, label: 'Lab 1', pointsEarned: 46, pointsPossible: 50, gradedAt: day(-7), isProjection: 0 as const };
  const grade2 = { ...base(), courseId: c2.id, categoryId: cat6.id, label: 'Participation, weeks 1–4', pointsEarned: 18, pointsPossible: 20, gradedAt: day(-5), isProjection: 0 as const };

  const meeting = { ...base(), courseId: c1.id, meetingType: 'lecture' as const, recurrence: weekly([dow(0), dow(2)], '09:00', '10:15'), location: 'Science Hall 120' };
  const lab = { ...base(), courseId: c1.id, meetingType: 'lab' as const, recurrence: weekly([dow(1)], '13:00', '15:50'), location: 'Lab B' };
  const work = { ...base(), title: 'Work shift (sample)', category: 'work' as const, recurrence: weekly([dow(0), dow(1), dow(3)], '15:00', '21:00'), flexibility: 'fixed' as const };
  const drill = { ...base(), title: 'Drill weekend (sample)', category: 'military' as const, recurrence: { ...weekly([6, 0], '07:00', '17:00'), frequency: 'monthly' as const }, flexibility: 'fixed' as const };
  const gym = { ...base(), title: 'Walk or gym', category: 'exercise' as const, recurrence: weekly([dow(0), dow(2), dow(4)], '07:00', '07:45'), flexibility: 'flexible' as const };
  const rest = { ...base(), title: 'Rest & recharge', category: 'rest' as const, recurrence: weekly([dow(5)], '12:00', '18:00'), flexibility: 'flexible' as const };

  const study = { ...base(), courseId: c1.id, examId: exam.id, title: 'Review Unit 1 flashcards', plannedStart: at(2, 18), plannedEnd: at(2, 18, 50), method: 'pomodoro' as const, status: 'planned' as const };
  // Overlaps the start of today's shift on purpose, to show conflict detection.
  const study2 = { ...base(), courseId: c2.id, assignmentId: a2.id, title: 'Draft the discussion post', plannedStart: at(0, 14, 30), plannedEnd: at(0, 15, 30), method: 'deep_work' as const, status: 'planned' as const };
  const studied = { ...base(), courseId: c1.id, title: 'Lab prep reading', plannedStart: at(0, 6, 30), plannedEnd: at(0, 7), actualMinutes: 30, method: 'review' as const, status: 'completed' as const };
  const goal = { ...base(), title: 'Keep a steady weekly study rhythm', scope: 'habit' as const, measure: 'study hours per week', targetValue: 8, currentValue: 3, status: 'active' as const };
  const reminder = { ...base(), targetTable: 'assignments' as const, targetId: a1.id, title: 'Lab report due in 2 days', remindAt: at(1, 18), status: 'scheduled' as const };
  const doc = { ...base(), title: 'HSC 201 syllabus (sample link)', kind: 'syllabus' as const, courseId: c1.id, url: 'https://example.edu/syllabus', tags: ['syllabus'] };

  // A small bottom-up example in the Cells unit. Definitions are short, standard
  // introductory biology; everything else is left for you to fill in.
  const concept = (title: string, level: ConceptLevel, definition: string, mastery: MasteryLevel, prerequisites: string[] = [], i = 0): Concept => ({
    ...base(), courseId: c1.id, unitId: units[2].id, title, level, template: 'general', summary: definition, sortOrder: i,
    sections: templateSections('general').map((d) => ({ id: newId(), key: d.key, title: d.title, body: d.key === 'definition' ? definition : '', origin: 'user' as const, sources: [], role: d.role })),
    prerequisites, related: [], mastery, confused: 0,
    masteryHistory: mastery === 'not_introduced' ? [] : [{ at: at(-3, 20), level: mastery, via: 'self' as const }],
  });
  const kMembrane = concept('Selectively permeable membrane', 'terminology', 'A membrane that lets some substances pass through while blocking others.', 'understanding', [], 0);
  const kGradient = concept('Concentration gradient', 'terminology', 'A difference in the concentration of a substance between two areas.', 'understanding', [], 1);
  const kDiffusion = concept('Diffusion', 'concept', 'The net movement of particles from an area of higher concentration to an area of lower concentration. The cell does not use energy for it.', 'understanding', [kGradient.id], 2);
  const kOsmosis = concept('Osmosis', 'concept', 'The diffusion of water across a selectively permeable membrane.', 'recognizing', [kMembrane.id, kDiffusion.id], 3);
  const kTonicity = concept('Tonicity', 'relationship', 'How a surrounding solution affects a cell’s volume by making water move into or out of the cell by osmosis.', 'introduced', [kOsmosis.id], 4);
  const concepts = [kMembrane, kGradient, kDiffusion, kOsmosis, kTonicity];
  const practiceQ = {
    ...base(), conceptId: kOsmosis.id, courseId: c1.id, prompt: 'In osmosis, which way does water move across the membrane?',
    answer: 'Toward the side with the higher concentration of dissolved solutes (where there is relatively less free water).', rationale: 'Water diffuses down its own concentration gradient.', origin: 'user' as const, sources: [],
    attempts: [{ at: at(-2, 19), correct: false, gap: 'terminology' as const }],
  };
  const inboxQ = { ...base(), question: 'Why do red blood cells swell in a hypotonic solution?', courseId: c1.id, conceptId: kTonicity.id, capturedIn: 'lecture' as const, capturedDetail: 'Cells lecture (sample)', priority: 'normal' as const, answer: '', references: [], status: 'open' as const };
  (exam as typeof exam & { conceptIds: string[] }).conceptIds = [kDiffusion.id, kOsmosis.id, kTonicity.id];

  await db.transaction('rw', db.tables, async () => {
    await db.schools.bulkAdd([school, online]);
    await db.programs.bulkAdd([program, cbe]);
    await db.terms.bulkAdd([term, term2, pastTerm]);
    await db.instructors.add(instructor);
    await db.courses.bulkAdd([c1, c2, c3, past]);
    await db.units.bulkAdd(units);
    await db.learningItems.bulkAdd([...readings, seminar]);
    await db.gradingPolicies.bulkAdd(policies);
    await db.achievements.add(achievement);
    await db.gradingCategories.bulkAdd([cat1, cat2, cat3, cat4, cat5, cat6]);
    await db.recurrenceRules.add(rule);
    await db.assignments.bulkAdd([a1, a2, a3, a4, a5, a6, a7, inboxItem, ...ruleItems]);
    await db.assignmentSubtasks.bulkAdd([...steps, ...ruleSteps]);
    await db.exams.add(exam);
    await db.grades.bulkAdd([grade, grade2]);
    await db.classSchedules.bulkAdd([meeting, lab]);
    await db.personalSchedules.bulkAdd([work, drill, gym, rest]);
    await db.studySessions.bulkAdd([study, study2, studied]);
    await db.academicGoals.add(goal);
    await db.reminders.add(reminder);
    await db.documents.add(doc);
    await db.concepts.bulkAdd(concepts);
    await db.practiceQuestions.add(practiceQ);
    await db.learningQuestions.add(inboxQ);
  });
  await updatePreferences({ demoDataLoaded: true });
}

/**
 * Removes every demo record. Your own records are never deleted: if one was
 * linked to a demo record, only that link is cleared.
 */
export async function removeDemoData(): Promise<number> {
  let removed = 0;
  await db.transaction('rw', db.tables, async () => {
    const demoIds = new Map<EntityTable, Set<ID>>();
    for (const t of ENTITY_TABLES) {
      demoIds.set(t, new Set(await db.table(t).where('isDemo').equals(1).primaryKeys() as ID[]));
    }
    const ts = nowISO();
    for (const rel of RELATIONS) {
      const parents = demoIds.get(rel.parent)!;
      if (!parents.size) continue;
      await db
        .table(rel.child)
        .where(rel.field)
        .anyOf([...parents])
        .filter((r: Record<string, unknown>) => r.isDemo === 0 && (!rel.when || r[rel.when.field] === rel.when.equals))
        .modify({ [rel.field]: null, updatedAt: ts });
    }
    for (const [t, ids] of demoIds) {
      removed += ids.size;
      await db.table(t).bulkDelete([...ids]);
      if (t === 'documents') await db.documentBlobs.bulkDelete([...ids]);
    }
  });
  await updatePreferences({ demoDataLoaded: false });
  return removed;
}

export async function hasDemoData() {
  for (const t of ENTITY_TABLES) if ((await db.table(t).where('isDemo').equals(1).count()) > 0) return true;
  return false;
}
