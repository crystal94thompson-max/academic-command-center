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
  { id: 'ics-import', name: 'Calendar import (.ics)', kind: 'import', status: 'available', description: 'Bring in school dates, holidays or another calendar from an .ics file, without duplicates. Academic Calendar › Import, export & print.' },
  { id: 'ics-export', name: 'Calendar export (.ics)', kind: 'export', status: 'available', description: 'Save one event, the visible range or a whole term as an .ics file to open in Google, Apple or Outlook calendars. This is a one-time copy, not a live sync.' },
];

export const STATUS_LABEL: Record<IntegrationStatus, string> = {
  planned: 'Planned — not connected',
  in_development: 'In development',
  available: 'Available',
};

/**
 * Live calendar sync (Google Calendar, Microsoft Outlook). Only the contract
 * exists: both need OAuth sign-in and an API project (client ID, redirect URL,
 * consent screen) that this app does not have. Until a provider is
 * implemented and configured, sync stays off and nothing is sent anywhere.
 */
export interface CalendarSyncAdapter {
  id: 'google' | 'outlook';
  /** Starts the provider's OAuth sign-in. */
  connect(): Promise<void>;
  /** Lists the user's calendars on the provider. */
  listCalendars(): Promise<{ externalId: string; name: string }[]>;
  /** Pulls changed events since the last sync token. */
  pull(calendarExternalId: string, syncToken?: string): Promise<{ events: { externalId: string; title: string; startsAt: string; endsAt?: string; allDay: boolean }[]; nextSyncToken: string }>;
  /** Pushes app events; records keep `source.externalId` so nothing is duplicated. */
  push(calendarExternalId: string, events: { id: string; title: string; startsAt: string; endsAt?: string | null }[]): Promise<void>;
  disconnect(): Promise<void>;
}

export const CALENDAR_SYNC_PROVIDERS: (ProviderInfo & { needs: string })[] = [
  { id: 'google', name: 'Google Calendar', kind: 'import', status: 'planned', description: 'Two-way sync with Google Calendar.', needs: 'A Google Cloud project with the Calendar API enabled, an OAuth client ID and a sign-in.' },
  { id: 'outlook', name: 'Microsoft Outlook', kind: 'import', status: 'planned', description: 'Two-way sync with Outlook / Microsoft 365 calendars.', needs: 'A Microsoft Entra app registration with Calendars.ReadWrite permission and a sign-in.' },
];

/** Live sync is enabled only when a provider is implemented and configured. */
export const calendarSyncEnabled = (id: string) => CALENDAR_SYNC_PROVIDERS.find((p) => p.id === id)?.status === 'available';
