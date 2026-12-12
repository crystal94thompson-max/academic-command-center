import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db } from '../db/database';
import type {
  AcademicDocument,
  Assignment,
  AssignmentSubtask,
  CalendarEvent,
  ClassSchedule,
  ClinicalLog,
  ClinicalRotation,
  Course,
  CustomCalendar,
  Exam,
  Instructor,
  LearningItem,
  PersonalSchedule,
  Reminder,
  ScheduleException,
  School,
  StudySession,
  Term,
  WeeklyPlan,
} from '../db/schema';
import type { CalendarData } from '../lib/calendar';

/** Everything the calendar, planner and reminders read — active records only, live. */
export interface ScheduleData extends CalendarData {
  schools: School[];
  instructors: Instructor[];
  learningItems: LearningItem[];
  rotations: ClinicalRotation[];
  logs: ClinicalLog[];
  calendars: CustomCalendar[];
  weeklyPlans: WeeklyPlan[];
  storedReminders: Reminder[];
  eventDocs: AcademicDocument[];
}

const active = <T,>(t: string) => db.table(t).where('archived').equals(0).toArray() as Promise<T[]>;

export function useScheduleData(): ScheduleData | undefined {
  return useLiveQuery(async () => {
    const [schools, courses, terms, instructors, classSchedules, personalSchedules, exceptions, events, sessions, assignments, steps, exams, learningItems, rotations, logs, calendars, weeklyPlans, storedReminders, docs] = await Promise.all([
      active<School>('schools'),
      active<Course>('courses'),
      active<Term>('terms'),
      active<Instructor>('instructors'),
      active<ClassSchedule>('classSchedules'),
      active<PersonalSchedule>('personalSchedules'),
      active<ScheduleException>('scheduleExceptions'),
      active<CalendarEvent>('calendarEvents'),
      active<StudySession>('studySessions'),
      active<Assignment>('assignments'),
      active<AssignmentSubtask>('assignmentSubtasks'),
      active<Exam>('exams'),
      active<LearningItem>('learningItems'),
      active<ClinicalRotation>('clinicalRotations'),
      active<ClinicalLog>('clinicalLogs'),
      active<CustomCalendar>('calendars'),
      active<WeeklyPlan>('weeklyPlans'),
      db.reminders.where('key').above('').toArray(),
      db.documents.where('eventId').above('').toArray(),
    ]);
    return { schools, courses, terms, instructors, classSchedules, personalSchedules, exceptions, events, sessions, assignments, steps, exams, learningItems, rotations, logs, calendars, weeklyPlans, storedReminders, eventDocs: docs.filter((d) => d.archived === 0) };
  }, []);
}

/** The current time, refreshed every minute (for "now" lines, reminders and the planner). */
export function useNow(intervalMs = 60000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return now;
}
