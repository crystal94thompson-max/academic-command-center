import { useLiveQuery } from 'dexie-react-hooks';
import { Download, HardDrive, Lock, ShieldCheck, Sparkles, Trash2, Upload } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { RecordManager, type FieldDef } from '../components/RecordManager';
import { Badge, Button, Collapsible, ConfirmDialog, Field, Notice, PageHeader, Segmented, SelectInput, Switch, TextInput } from '../components/ui';
import { backupFileName, createBackup, eraseAllData, isEncryptedBackup, parseBackup, restoreBackup, serializeBackup, BackupError, type BackupFile } from '../db/backup';
import { db, DB_SCHEMA_VERSION } from '../db/database';
import { loadDemoData, removeDemoData } from '../db/demoData';
import { setFocusMode } from '../db/actions';
import type { Program, ReminderKind, School, Term } from '../db/schema';
import { MODES } from '../lib/learning';
import { deleteTemplate } from '../db/learningActions';
import { CALENDAR_SYNC_PROVIDERS, calendarSyncEnabled, DATA_TOOLS, LEARNING_AI, LMS_PROVIDERS, STATUS_LABEL } from '../integrations/registry';
import { REMINDER_KIND_LABELS } from '../lib/reminders';
import { formatDate } from '../lib/format';
import { usePreferences } from '../state/PreferencesContext';
import { useToast } from '../state/Toast';

const SECTIONS = [
  { id: 'display', label: 'Display & accessibility' },
  { id: 'time', label: 'Time & calendar' },
  { id: 'reminders', label: 'Reminders' },
  { id: 'study', label: 'Study Center' },
  { id: 'academic-structure', label: 'Schools, programs & terms' },
  { id: 'data', label: 'Your data' },
  { id: 'integrations', label: 'Connections' },
  { id: 'about', label: 'About & privacy' },
];

export default function Settings() {
  const location = useLocation();
  const { prefs, update } = usePreferences();

  // Deep links like /settings#academic-structure open and scroll to that section.
  useEffect(() => {
    const id = location.hash.replace('#', '');
    if (!id) return;
    // Open the section even if it starts closed by default.
    if (prefs.collapsed[id] !== false) update({ collapsed: { [id]: false } });
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.hash]);

  return (
    <>
      <PageHeader eyebrow="Settings" title="Make it work for you" lede="Changes save automatically and apply right away." />
      <div className="settings-layout">
        <nav className="settings-toc" aria-label="Settings sections">
          {SECTIONS.map((s) => (
            <a
              key={s.id}
              href={`#/settings#${s.id}`}
              onClick={(e) => {
                e.preventDefault();
                if (prefs.collapsed[s.id]) update({ collapsed: { [s.id]: false } });
                document.getElementById(s.id)?.scrollIntoView({ block: 'start' });
                document.getElementById(s.id)?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
              }}
            >
              {s.label}
            </a>
          ))}
        </nav>
        <div className="stack">
          <DisplaySection />
          <TimeSection />
          <RemindersSection />
          <StudySection />
          <AcademicStructureSection />
          <DataSection />
          <IntegrationsSection />
          <AboutSection />
        </div>
      </div>
    </>
  );
}

/* ───────────────────────── Display ───────────────────────── */

function DisplaySection() {
  const { prefs, update } = usePreferences();
  const nameId = useId();
  const [name, setName] = useState(prefs.displayName);
  const synced = useRef(false);
  useEffect(() => {
    if (!synced.current && prefs.displayName) {
      setName(prefs.displayName);
      synced.current = true;
    }
  }, [prefs.displayName]);
  useEffect(() => {
    if (name === prefs.displayName) return;
    const t = window.setTimeout(() => update({ displayName: name }), 400);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);

  return (
    <Collapsible id="display" title="Display & accessibility">
      <div className="stack-sm">
        <Field label="What should we call you?" hint="Optional. Used in your dashboard greeting." htmlFor={nameId}>
          <input id={nameId} className="input" style={{ maxWidth: 360 }} value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" />
        </Field>
        <Segmented
          legend="Interface view"
          name="interfaceMode"
          value={prefs.interfaceMode}
          onChange={(v) => update({ interfaceMode: v })}
          options={[
            { value: 'simple', label: 'Simple' },
            { value: 'standard', label: 'Standard' },
            { value: 'detailed', label: 'Detailed' },
          ]}
          hint={
            {
              simple: 'Only your next step and the essentials. Menus stay in the same place.',
              standard: 'Your next step plus this week, with extra sections folded away.',
              detailed: 'Everything, including record counts and how data connects.',
            }[prefs.interfaceMode]
          }
        />
        <Segmented
          legend="Text size"
          name="textSize"
          value={prefs.textSize}
          onChange={(v) => update({ textSize: v })}
          options={[
            { value: 'default', label: 'Default' },
            { value: 'large', label: 'Large' },
            { value: 'larger', label: 'Larger' },
          ]}
        />
        <Segmented
          legend="Reading font"
          name="bodyFont"
          value={prefs.bodyFont}
          onChange={(v) => update({ bodyFont: v })}
          options={[
            { value: 'inter', label: 'Inter' },
            { value: 'atkinson', label: 'Atkinson Hyperlegible' },
          ]}
          hint="Atkinson Hyperlegible is designed so similar letters are easy to tell apart."
        />
        <div>
          <Switch label="Comfortable spacing" description="More space between lines and words." checked={prefs.comfortableSpacing} onChange={(v) => update({ comfortableSpacing: v })} />
          <Switch label="Higher contrast" description="Darker text and borders." checked={prefs.highContrast} onChange={(v) => update({ highContrast: v })} />
          <Switch
            label="Turn off all motion"
            description="The app already keeps motion minimal and follows your device setting. This turns off the rest."
            checked={prefs.reduceMotion === 'always'}
            onChange={(v) => update({ reduceMotion: v ? 'always' : 'system' })}
          />
          <Switch label="Focus mode" description="Hide menus so only the current page shows. Press Esc to leave." checked={prefs.focusMode} onChange={(v) => setFocusMode(v)} />
        </div>
      </div>
    </Collapsible>
  );
}

/* ───────────────────────── Time ───────────────────────── */

function TimeSection() {
  const { prefs, update } = usePreferences();
  const tzId = useId();
  const zones: string[] = (() => {
    try {
      return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf('timeZone');
    } catch {
      return [prefs.timezone];
    }
  })();
  if (!zones.includes(prefs.timezone)) zones.unshift(prefs.timezone);
  return (
    <Collapsible id="time" title="Time & calendar" defaultOpen={false}>
      <div className="stack-sm">
        <Segmented
          legend="Week starts on"
          name="weekStartsOn"
          value={String(prefs.weekStartsOn) as '0' | '1'}
          onChange={(v) => update({ weekStartsOn: Number(v) as 0 | 1 })}
          options={[
            { value: '1', label: 'Monday' },
            { value: '0', label: 'Sunday' },
          ]}
        />
        <Segmented
          legend="Time format"
          name="timeFormat"
          value={prefs.timeFormat}
          onChange={(v) => update({ timeFormat: v })}
          options={[
            { value: '12h', label: '12-hour (2:30 pm)' },
            { value: '24h', label: '24-hour (14:30)' },
          ]}
          hint="Use 24-hour if it matches your military or work schedule."
        />
        <Field label="Time zone" htmlFor={tzId} hint="Detected from this device. Change it if your school runs on a different zone.">
          <select id={tzId} className="select" style={{ maxWidth: 360 }} value={prefs.timezone} onChange={(e) => update({ timezone: e.target.value })}>
            {zones.map((z) => (
              <option key={z} value={z}>
                {z.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        </Field>
        <fieldset className="stack-sm">
          <legend>Your study window</legend>
          <p className="small muted" style={{ margin: 0 }}>
            The part of the day you can usually do schoolwork. Open study time is counted inside it, around your fixed commitments.
          </p>
          <div className="form-grid">
            <TextInput label="From" type="time" value={prefs.planning.dayStart} onChange={(v) => v && update({ planning: { ...prefs.planning, dayStart: v } })} />
            <TextInput label="Until" type="time" value={prefs.planning.dayEnd} onChange={(v) => v && update({ planning: { ...prefs.planning, dayEnd: v } })} />
            <SelectInput
              label="Shortest useful study block"
              value={String(prefs.planning.minBlockMinutes)}
              onChange={(v) => update({ planning: { ...prefs.planning, minBlockMinutes: Number(v) } })}
              options={[15, 25, 30, 45, 60].map((m) => ({ value: String(m), label: `${m} minutes` }))}
              hint="Gaps shorter than this are not counted as study time."
            />
          </div>
        </fieldset>
      </div>
    </Collapsible>
  );
}

/* ───────────────────────── Reminders ───────────────────────── */

const OFFSETS = [
  { value: 10080, label: '1 week before' },
  { value: 4320, label: '3 days before' },
  { value: 2880, label: '2 days before' },
  { value: 1440, label: '1 day before' },
  { value: 120, label: '2 hours before' },
];

const EVENT_OFFSETS = [
  { value: 1440, label: '1 day before' },
  { value: 120, label: '2 hours before' },
  { value: 60, label: '1 hour before' },
  { value: 30, label: '30 minutes before' },
  { value: 15, label: '15 minutes before' },
  { value: 5, label: '5 minutes before' },
];

function RemindersSection() {
  const { prefs, update } = usePreferences();
  const r = prefs.reminders;
  const maxId = useId();
  const qsId = useId();
  const qeId = useId();
  return (
    <Collapsible id="reminders" title="Reminders" defaultOpen={false}>
      <div className="stack-sm">
        <Notice tone="sage">
          <strong>In-app reminders work now.</strong> They appear in the bell at the top of every page while the app is open, and respect your quiet hours and daily limit.
        </Notice>
        <Notice tone="rose">
          <strong>Phone, email and desktop notifications are not set up.</strong> They need a notification service (push or email) that this app does not have yet, so nothing reaches you while the app is closed.
        </Notice>
        <Switch label="Reminders on" description="You can still see everything in the app when they are off." checked={r.enabled} onChange={(v) => update({ reminders: { ...r, enabled: v } })} />
        <div className="form-grid">
          <Field label="Most reminders in one day" htmlFor={maxId} hint="Anything over this is gathered into one summary.">
            <select id={maxId} className="select" value={r.maxPerDay} onChange={(e) => update({ reminders: { ...r, maxPerDay: Number(e.target.value) } })}>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Quiet hours start" htmlFor={qsId}>
            <input id={qsId} type="time" className="input" value={r.quietHoursStart} onChange={(e) => update({ reminders: { ...r, quietHoursStart: e.target.value } })} />
          </Field>
          <Field label="Quiet hours end" htmlFor={qeId}>
            <input id={qeId} type="time" className="input" value={r.quietHoursEnd} onChange={(e) => update({ reminders: { ...r, quietHoursEnd: e.target.value } })} />
          </Field>
        </div>
        <fieldset>
          <legend>Remind me about deadlines</legend>
          <div className="checks">
            {OFFSETS.map((o) => (
              <label key={o.value} className="check">
                <input
                  type="checkbox"
                  checked={r.defaultOffsets.includes(o.value)}
                  onChange={(e) =>
                    update({
                      reminders: {
                        ...r,
                        defaultOffsets: e.target.checked ? [...r.defaultOffsets, o.value].sort((a, b) => b - a) : r.defaultOffsets.filter((x) => x !== o.value),
                      },
                    })
                  }
                />
                {o.label}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Remind me before classes, clinicals, events and time blocks</legend>
          <div className="checks">
            {EVENT_OFFSETS.map((o) => (
              <label key={o.value} className="check">
                <input
                  type="checkbox"
                  checked={r.eventOffsets.includes(o.value)}
                  onChange={(e) =>
                    update({
                      reminders: {
                        ...r,
                        eventOffsets: e.target.checked ? [...r.eventOffsets, o.value].sort((a, b) => b - a) : r.eventOffsets.filter((x) => x !== o.value),
                      },
                    })
                  }
                />
                {o.label}
              </label>
            ))}
          </div>
          <p className="hint">Any event can have its own reminders instead; set them when you edit it.</p>
        </fieldset>
        <fieldset>
          <legend>Show reminders for</legend>
          <div className="checks">
            {(Object.keys(REMINDER_KIND_LABELS) as ReminderKind[]).map((k) => (
              <label key={k} className="check">
                <input type="checkbox" checked={r.types[k] !== false} onChange={(e) => update({ reminders: { ...r, types: { ...r.types, [k]: e.target.checked } } })} />
                {REMINDER_KIND_LABELS[k]}
              </label>
            ))}
          </div>
        </fieldset>
        <Switch label="Daily summary" description="Group reminders into one calm message instead of many." checked={r.groupIntoDigest} onChange={(v) => update({ reminders: { ...r, groupIntoDigest: v } })} />
      </div>
    </Collapsible>
  );
}

/* ───────────────────────── Academic structure ───────────────────────── */

const SCHOOL_KINDS = [
  { value: 'university', label: 'University' },
  { value: 'community_college', label: 'Community college' },
  { value: 'online', label: 'Online school' },
  { value: 'military', label: 'Military education' },
  { value: 'certificate', label: 'Certificate program' },
  { value: 'other', label: 'Other' },
];
const LMS_OPTIONS = [
  { value: 'brightspace', label: 'Brightspace' },
  { value: 'canvas', label: 'Canvas' },
  { value: 'blackboard', label: 'Blackboard' },
];
const TERM_TYPES = [
  { value: 'semester', label: 'Semester' },
  { value: 'quarter', label: 'Quarter' },
  { value: 'trimester', label: 'Trimester' },
  { value: 'accelerated', label: 'Accelerated session (e.g. 8-week)' },
  { value: 'summer', label: 'Summer session' },
  { value: 'competency_period', label: 'Competency-based period' },
  { value: 'other', label: 'Other' },
];
const TERM_STATUS = [
  { value: 'current', label: 'Current' },
  { value: 'planned', label: 'Upcoming' },
  { value: 'completed', label: 'Completed' },
];
const DEGREE_TYPES = [
  { value: 'bachelor', label: 'Bachelor’s' },
  { value: 'associate', label: 'Associate' },
  { value: 'master', label: 'Master’s' },
  { value: 'doctorate', label: 'Doctorate' },
  { value: 'certificate', label: 'Certificate' },
  { value: 'other', label: 'Other' },
];
const label = (opts: { value: string; label: string }[], v: unknown) => opts.find((o) => o.value === v)?.label ?? '';

function StudySection() {
  const { prefs, update } = usePreferences();
  const l = prefs.learning;
  const set = (patch: Partial<typeof l>) => update({ learning: { ...l, ...patch } });
  const [removing, setRemoving] = useState<string | null>(null);
  return (
    <Collapsible id="study" title="Study Center" defaultOpen={false}>
      <div className="stack-sm">
        <SelectInput
          label="Default learning mode"
          value={l.mode}
          onChange={(v) => set({ mode: v as typeof l.mode })}
          options={MODES.map((m) => ({ value: m.key, label: m.label }))}
          hint={`${MODES.find((m) => m.key === l.mode)?.hint ?? ''} Each course can use its own mode; choose it in the Study Center.`}
        />
        <SelectInput
          label="Study suggestions shown at once"
          value={String(l.maxRecommendations)}
          onChange={(v) => set({ maxRecommendations: Number(v) })}
          options={[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) }))}
          hint="Fewer suggestions are easier to act on."
        />
        <Switch label="Hide nonessential sections" description="Show just the core sections of each concept. Hidden sections are one click away." checked={l.hideNonessential} onChange={(v) => set({ hideNonessential: v })} />
        <h3 className="h-sm">Your concept templates</h3>
        {l.customTemplates.length ? (
          <ul className="list">
            {l.customTemplates.map((t) => (
              <li key={t.id} className="list-row compact">
                <span className="grow">
                  <strong>{t.name}</strong>
                  <span className="small muted" style={{ display: 'block' }}>{t.sections.map((x) => x.title).join(' · ')}</span>
                </span>
                <Button size="sm" variant="ghost" onClick={() => setRemoving(t.id)}>
                  Delete
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="small muted">None yet. In any concept, “Save layout as a template” keeps its sections for next time.</p>
        )}
      </div>
      <ConfirmDialog
        open={!!removing}
        title="Delete this template?"
        body="Concepts already using it keep their sections."
        confirmLabel="Delete template"
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          await deleteTemplate(removing!);
          setRemoving(null);
        }}
      />
    </Collapsible>
  );
}

function AcademicStructureSection() {
  const schools = useLiveQuery(() => db.schools.where('archived').equals(0).toArray(), []) ?? [];
  const programs = useLiveQuery(() => db.programs.where('archived').equals(0).toArray(), []) ?? [];
  const schoolOpts = schools.map((s: School) => ({ value: s.id, label: s.name }));
  const programOpts = programs.map((p: Program) => ({ value: p.id, label: p.name }));
  const schoolName = (id: unknown) => schools.find((s) => s.id === id)?.name ?? 'No school';

  const schoolFields: FieldDef[] = [
    { key: 'name', label: 'School name', type: 'text', required: true },
    { key: 'shortName', label: 'Short name', type: 'text', hint: 'e.g. ESU' },
    { key: 'kind', label: 'Type', type: 'select', options: SCHOOL_KINDS },
    { key: 'lmsProvider', label: 'Learning platform', type: 'select', options: LMS_OPTIONS, optional: true, hint: 'Used later for connections. Nothing is connected now.' },
    { key: 'portalUrl', label: 'Student portal link', type: 'url' },
  ];
  const programFields: FieldDef[] = [
    { key: 'schoolId', label: 'School', type: 'select', options: schoolOpts, required: true },
    { key: 'name', label: 'Program name', type: 'text', required: true, hint: 'e.g. B.S. Nursing' },
    { key: 'degreeType', label: 'Degree', type: 'select', options: DEGREE_TYPES },
    {
      key: 'structure',
      label: 'Structure',
      type: 'select',
      options: [
        { value: 'credit_hour', label: 'Credit hours (traditional)' },
        { value: 'competency_based', label: 'Competency-based' },
      ],
    },
    { key: 'status', label: 'Status', type: 'select', options: [{ value: 'active', label: 'Active' }, { value: 'planned', label: 'Planned' }, { value: 'paused', label: 'Paused' }, { value: 'completed', label: 'Completed' }] },
  ];
  const termFields: FieldDef[] = [
    { key: 'schoolId', label: 'School', type: 'select', options: schoolOpts, required: true },
    { key: 'programId', label: 'Program', type: 'select', options: programOpts, optional: true },
    { key: 'name', label: 'Term name', type: 'text', required: true, hint: 'e.g. Spring 2027' },
    { key: 'termType', label: 'Term type', type: 'select', options: TERM_TYPES },
    { key: 'startDate', label: 'Starts', type: 'date', required: true },
    { key: 'endDate', label: 'Ends', type: 'date', required: true },
    { key: 'status', label: 'Status', type: 'select', options: TERM_STATUS },
  ];

  return (
    <Collapsible id="academic-structure" title="Schools, programs & terms">
      <div className="stack">
        <p className="muted">
          A quick list of your schools, programs and terms. For full details — student ID, advisor, registration and withdrawal deadlines, breaks,
          rolling and self-paced terms — use the <Link to="/courses/manage/schools">Course Manager</Link>. Archive anything you finish — its history
          stays.
        </p>
        <section aria-labelledby="h-schools">
          <h3 id="h-schools" style={{ marginBottom: 8 }}>Schools</h3>
          <RecordManager
            table="schools"
            fields={schoolFields}
            addLabel="Add a school"
            emptyText="No schools yet. Add the first one to get started."
            subtitle={(r) => [label(SCHOOL_KINDS, r.kind), r.lmsProvider ? label(LMS_OPTIONS, r.lmsProvider) : ''].filter(Boolean).join(' · ')}
          />
        </section>
        <section aria-labelledby="h-programs">
          <h3 id="h-programs" style={{ marginBottom: 8 }}>Degree programs</h3>
          {schools.length === 0 ? (
            <p className="muted small">Add a school first, then its programs.</p>
          ) : (
            <RecordManager
              table="programs"
              fields={programFields}
              addLabel="Add a program"
              emptyText="No programs yet. This is optional."
              subtitle={(r) => [schoolName(r.schoolId), r.structure === 'competency_based' ? 'Competency-based' : 'Credit hours'].join(' · ')}
            />
          )}
        </section>
        <section aria-labelledby="h-terms">
          <h3 id="h-terms" style={{ marginBottom: 8 }}>Academic terms</h3>
          {schools.length === 0 ? (
            <p className="muted small">Add a school first, then its terms.</p>
          ) : (
            <RecordManager
              table="terms"
              fields={termFields}
              addLabel="Add a term"
              emptyText="No terms yet. Add the one you are in now."
              validate={(v): Record<string, string> => (v.startDate && v.endDate && v.endDate < v.startDate ? { endDate: 'The end date needs to be after the start date.' } : {})}
              subtitle={(r) => {
                const t = r as unknown as Term;
                return `${schoolName(t.schoolId)} · ${label(TERM_TYPES, t.termType)} · ${formatDate(t.startDate, { month: 'short', day: 'numeric', year: 'numeric' })} – ${formatDate(t.endDate, { month: 'short', day: 'numeric', year: 'numeric' })}`;
              }}
            />
          )}
        </section>
      </div>
    </Collapsible>
  );
}

/* ───────────────────────── Data ───────────────────────── */

function download(text: string, filename: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function DataSection() {
  const { prefs, update } = usePreferences();
  const toast = useToast();
  const passId = useId();
  const restorePassId = useId();
  const fileId = useId();
  const [storage, setStorage] = useState<{ usage?: number; quota?: number; persisted?: boolean }>({});
  const [passphrase, setPassphrase] = useState('');
  const [pendingRestore, setPendingRestore] = useState<{ text: string; backup?: BackupFile; needsPass: boolean; error?: string } | null>(null);
  const [restorePass, setRestorePass] = useState('');
  const [confirm, setConfirm] = useState<'erase' | 'demo-remove' | 'restore' | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const refreshStorage = async () => {
    if (!navigator.storage?.estimate) return;
    const est = await navigator.storage.estimate();
    const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : undefined;
    setStorage({ usage: est.usage, quota: est.quota, persisted });
  };
  useEffect(() => {
    refreshStorage();
  }, []);

  const exportBackup = async () => {
    const text = await serializeBackup(await createBackup(), passphrase || undefined);
    download(text, backupFileName());
    await update({ lastBackupAt: new Date().toISOString() });
    setPassphrase('');
    toast(passphrase ? 'Protected backup downloaded.' : 'Backup downloaded.');
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setRestorePass('');
    if (isEncryptedBackup(text)) {
      setPendingRestore({ text, needsPass: true });
      return;
    }
    try {
      const backup = await parseBackup(text);
      setPendingRestore({ text, backup, needsPass: false });
      setConfirm('restore');
    } catch (e) {
      setPendingRestore({ text, needsPass: false, error: e instanceof BackupError ? e.message : 'That file could not be read.' });
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const unlock = async () => {
    if (!pendingRestore) return;
    try {
      const backup = await parseBackup(pendingRestore.text, restorePass);
      setPendingRestore({ ...pendingRestore, backup, error: undefined });
      setConfirm('restore');
    } catch (e) {
      setPendingRestore({ ...pendingRestore, error: e instanceof BackupError ? e.message : 'That file could not be read.' });
    }
  };

  const backupCount = pendingRestore?.backup ? Object.values(pendingRestore.backup.tables).reduce((n, rows) => n + (rows?.length ?? 0), 0) : 0;
  const mb = (n?: number) => (n === undefined ? '—' : `${(n / 1024 / 1024).toFixed(n < 1024 * 1024 ? 2 : 1)} MB`);

  return (
    <Collapsible id="data" title="Your data">
      <div className="stack">
        <section aria-labelledby="h-storage" className="stack-sm">
          <h3 id="h-storage">
            <HardDrive size={18} aria-hidden style={{ verticalAlign: '-2px' }} /> Storage on this device
          </h3>
          <p className="muted small">
            Everything is saved in this browser on this device ({mb(storage.usage)} used). Nothing is sent to a server. Back up regularly, especially before
            clearing browser data or switching devices.
          </p>
          {storage.persisted === false && (
            <Button
              size="sm"
              onClick={async () => {
                const ok = await navigator.storage.persist();
                await refreshStorage();
                toast(ok ? 'This browser will keep your data unless you clear it yourself.' : 'This browser did not allow it. Regular backups keep you safe.');
              }}
            >
              <ShieldCheck size={16} aria-hidden /> Ask the browser to keep my data
            </Button>
          )}
          {storage.persisted && <Badge tone="sage">Protected from automatic browser cleanup</Badge>}
        </section>

        <section aria-labelledby="h-backup" className="stack-sm">
          <h3 id="h-backup">Back up</h3>
          <p className="muted small">
            {prefs.lastBackupAt ? `Last backup: ${formatDate(prefs.lastBackupAt, { month: 'long', day: 'numeric', year: 'numeric' })}.` : 'No backup yet.'}
          </p>
          <Field label="Passphrase (optional)" htmlFor={passId} hint="Adds encryption. Keep it somewhere safe — a protected backup cannot be opened without it.">
            <input id={passId} type="password" className="input" style={{ maxWidth: 360 }} value={passphrase} onChange={(e) => setPassphrase(e.target.value)} autoComplete="new-password" />
          </Field>
          <div>
            <Button variant="primary" onClick={exportBackup}>
              {passphrase ? <Lock size={18} aria-hidden /> : <Download size={18} aria-hidden />} Download backup
            </Button>
          </div>
        </section>

        <section aria-labelledby="h-restore" className="stack-sm">
          <h3 id="h-restore">Restore</h3>
          <p className="muted small">Restoring replaces what is on this device with the backup. You will be asked to confirm first.</p>
          <div>
            <input id={fileId} ref={fileRef} type="file" accept="application/json,.json" hidden aria-label="Backup file" onChange={(e) => onFile(e.target.files?.[0])} />
            <Button onClick={() => fileRef.current?.click()}>
              <Upload size={18} aria-hidden /> Choose a backup file
            </Button>
          </div>
          {pendingRestore?.needsPass && !pendingRestore.backup && (
            <div className="stack-sm">
              <Field label="This backup is protected. Enter its passphrase." htmlFor={restorePassId}>
                <input id={restorePassId} type="password" className="input" style={{ maxWidth: 360 }} value={restorePass} onChange={(e) => setRestorePass(e.target.value)} />
              </Field>
              <div className="form-actions" style={{ marginTop: 0 }}>
                <Button variant="primary" onClick={unlock} disabled={!restorePass}>
                  Open backup
                </Button>
                <Button variant="ghost" onClick={() => setPendingRestore(null)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
          {pendingRestore?.error && <Notice tone="danger">{pendingRestore.error}</Notice>}
        </section>

        <section aria-labelledby="h-demo" className="stack-sm">
          <h3 id="h-demo">
            <Sparkles size={18} aria-hidden style={{ verticalAlign: '-2px' }} /> Sample data
          </h3>
          <p className="muted small">
            Fictional schools, courses and deadlines to explore with. Sample records are labelled, and removing them never touches anything you added yourself.
          </p>
          <div>
            {prefs.demoDataLoaded ? (
              <Button onClick={() => setConfirm('demo-remove')}>Remove sample data</Button>
            ) : (
              <Button
                onClick={async () => {
                  await loadDemoData();
                  toast('Sample data added.');
                }}
              >
                Add sample data
              </Button>
            )}
          </div>
        </section>

        <section aria-labelledby="h-erase" className="stack-sm">
          <h3 id="h-erase">Start completely over</h3>
          <p className="muted small">Erases every record, file and setting on this device. Download a backup first if you might want anything back.</p>
          <div>
            <Button variant="secondary" onClick={() => setConfirm('erase')}>
              <Trash2 size={18} aria-hidden /> Erase all data…
            </Button>
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={confirm === 'restore'}
        title="Replace your data with this backup?"
        body={
          pendingRestore?.backup && (
            <p>
              This backup is from {formatDate(pendingRestore.backup.exportedAt, { month: 'long', day: 'numeric', year: 'numeric' })} and holds {backupCount} records.
              Everything currently on this device will be replaced.
            </p>
          )
        }
        confirmLabel="Replace and restore"
        cancelLabel="Cancel"
        onCancel={() => {
          setConfirm(null);
          setPendingRestore(null);
        }}
        onConfirm={async () => {
          const { records } = await restoreBackup(pendingRestore!.backup!);
          setConfirm(null);
          setPendingRestore(null);
          toast(`Restored ${records} records.`);
        }}
      />
      <ConfirmDialog
        open={confirm === 'demo-remove'}
        title="Remove sample data?"
        body={<p>All records marked “Sample” will be removed. Anything you added yourself stays.</p>}
        confirmLabel="Remove sample data"
        cancelLabel="Cancel"
        tone="primary"
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          const n = await removeDemoData();
          setConfirm(null);
          toast(`Removed ${n} sample records.`);
        }}
      />
      <ConfirmDialog
        open={confirm === 'erase'}
        title="Erase everything on this device?"
        body={<p>All schools, terms, courses, documents and settings will be permanently erased. This cannot be undone.</p>}
        requireText="erase"
        confirmLabel="Erase all data"
        cancelLabel="Cancel"
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          await eraseAllData();
          setConfirm(null);
          toast('All data erased. You are starting fresh.');
        }}
      />
    </Collapsible>
  );
}

/* ───────────────────────── Integrations ───────────────────────── */

function IntegrationsSection() {
  return (
    <Collapsible id="integrations" title="Connections" defaultOpen={false}>
      <div className="stack-sm">
        <Notice tone="rose">
          No outside service is connected. Learning platform and calendar syncing are planned; they will be switched on only after they are built, tested and signed in.
        </Notice>
        <h3>Learning platforms</h3>
        <ul className="list">
          {LMS_PROVIDERS.map((p) => (
            <li key={p.id} className="list-row">
              <span className="grow">
                <strong>{p.name}</strong>
                <span className="small muted" style={{ display: 'block' }}>{p.description}</span>
              </span>
              <Badge tone="neutral">{STATUS_LABEL[p.status]}</Badge>
            </li>
          ))}
        </ul>
        <h3 style={{ marginTop: 16 }} id="calendar-sync">Calendar sync</h3>
        <p className="small">
          Live sync with Google or Outlook is <strong>off</strong>. It needs a sign-in with the provider and an API connection that is not configured in this app, so nothing is read from or sent to those services. Until then, use .ics import and export in the Academic Calendar for a one-time copy.
        </p>
        <ul className="list">
          {CALENDAR_SYNC_PROVIDERS.map((p) => (
            <li key={p.id} className="list-row">
              <span className="grow">
                <strong>{p.name}</strong>
                <span className="small muted" style={{ display: 'block' }}>{p.description} Requires: {p.needs}</span>
              </span>
              <Badge tone="neutral">{calendarSyncEnabled(p.id) ? 'Connected' : 'Not connected'}</Badge>
            </li>
          ))}
        </ul>
        <h3 style={{ marginTop: 16 }}>Import & export tools</h3>
        <ul className="list">
          {DATA_TOOLS.map((p) => (
            <li key={p.id} className="list-row">
              <span className="grow">
                <strong>{p.name}</strong>
                <span className="small muted" style={{ display: 'block' }}>{p.description}</span>
              </span>
              <Badge tone={p.status === 'available' ? 'sage' : 'neutral'}>{p.status === 'available' ? 'Available' : 'Planned'}</Badge>
            </li>
          ))}
        </ul>
        <h3 style={{ marginTop: 16 }}>Study Center</h3>
        <ul className="list">
          <li className="list-row">
            <span className="grow">
              <strong>{LEARNING_AI.name}</strong>
              <span className="small muted" style={{ display: 'block' }}>{LEARNING_AI.description}</span>
            </span>
            <Badge tone="neutral">Not configured</Badge>
          </li>
        </ul>
      </div>
    </Collapsible>
  );
}

/* ───────────────────────── About ───────────────────────── */

function AboutSection() {
  return (
    <Collapsible id="about" title="About & privacy" defaultOpen={false}>
      <div className="stack-sm small">
        <p>
          <strong>Academic Command Center</strong> · version 0.1 (Phase 1: foundation) · data format {DB_SCHEMA_VERSION}
        </p>
        <p className="muted">
          Your records live only in this browser’s private storage on this device. The app makes no network requests with your data, uses no analytics,
          and loads its fonts from its own files. Backups you download are yours to store; add a passphrase to encrypt them.
        </p>
      </div>
    </Collapsible>
  );
}
