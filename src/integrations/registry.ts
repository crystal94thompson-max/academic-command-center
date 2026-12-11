import type { LmsProviderId } from '../db/schema';

/**
 * Integration contracts. These describe what each connector must provide so
 * future phases can plug in without restructuring the app.
 *
 * Status is reported honestly: nothing here talks to an outside service yet.
 * A provider moves to 'available' only once it is implemented and tested.
 */
export type IntegrationStatus = 'planned' | 'in_development' | 'available';

/** What any LMS connector will implement. Records it returns are mapped into
 *  the app's own tables with `source: { kind: 'lms', provider, externalId }`
 *  so synced and hand-entered records can live side by side. */
export interface LmsAdapter {
  id: LmsProviderId;
  connect(baseUrl: string): Promise<void>;
  listCourses(): Promise<{ externalId: string; code: string; title: string }[]>;
  listAssignments(courseExternalId: string): Promise<{ externalId: string; title: string; dueAt?: string; points?: number }[]>;
  disconnect(): Promise<void>;
}

export interface ProviderInfo {
  id: string;
  name: string;
  kind: 'lms' | 'import' | 'export';
  status: IntegrationStatus;
  description: string;
}

export const LMS_PROVIDERS: ProviderInfo[] = [
  { id: 'brightspace', name: 'D2L Brightspace', kind: 'lms', status: 'planned', description: 'Courses, assignments and due dates from Brightspace.' },
  { id: 'canvas', name: 'Canvas', kind: 'lms', status: 'planned', description: 'Courses, assignments and due dates from Canvas.' },
  { id: 'blackboard', name: 'Blackboard', kind: 'lms', status: 'planned', description: 'Courses, assignments and due dates from Blackboard Learn.' },
];

export const DATA_TOOLS: ProviderInfo[] = [
  { id: 'backup', name: 'Backup & restore (JSON)', kind: 'export', status: 'available', description: 'Save everything to one file and restore it later, optionally passphrase-protected.' },
  { id: 'csv', name: 'CSV import', kind: 'import', status: 'planned', description: 'Bring in assignments or courses from a spreadsheet saved as CSV.' },
  { id: 'excel', name: 'Excel import', kind: 'import', status: 'planned', description: 'Bring in .xlsx files with a column-matching step.' },
  { id: 'syllabus', name: 'Syllabus upload', kind: 'import', status: 'planned', description: 'Attach a syllabus and pull out dates for you to review before saving.' },
  { id: 'ics-import', name: 'Academic calendar import (.ics)', kind: 'import', status: 'planned', description: 'Add school dates like add/drop and holidays.' },
  { id: 'ics-export', name: 'Calendar export (.ics)', kind: 'export', status: 'planned', description: 'Send deadlines and classes to Google, Apple or Outlook calendars.' },
];

export const STATUS_LABEL: Record<IntegrationStatus, string> = {
  planned: 'Planned — not connected',
  in_development: 'In development',
  available: 'Available',
};
