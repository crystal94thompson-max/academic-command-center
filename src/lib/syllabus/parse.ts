/**
 * Finds *possible* course details in syllabus text. Every result carries the
 * line it came from, and anything uncertain (a missing year, a date that could
 * be read two ways, weights that do not add up) is marked `ambiguous` with a
 * plain reason so the review screen asks you to confirm it. Nothing missing is
 * filled in: no default times, no guessed weights, no invented titles.
 */
import type { AssignmentKind, Exam } from '../../db/schema';

export interface Found<T> {
  id: string;
  value: T;
  /** The syllabus line this came from. */
  source: string;
  /** Why this needs a closer look before importing. */
  ambiguous?: string;
}

export interface DatedItem {
  title: string;
  /** assignment kinds, or 'exam' */
  kind: AssignmentKind | 'exam';
  examType?: Exam['examType'];
  /** YYYY-MM-DD, or null when only a weekday or nothing usable was given. */
  date: string | null;
  /** HH:MM when the syllabus states a time; null otherwise (never assumed). */
  time: string | null;
}

export interface UnitDraft {
  number: number | null;
  label: 'week' | 'unit' | 'module' | 'chapter' | 'section';
  title: string;
  startDate: string | null;
  endDate: string | null;
}

export interface SyllabusDraft {
  course: { code?: Found<string>; title?: Found<string>; credits?: Found<number>; description?: Found<string> };
  instructor: { name?: Found<string>; email?: Found<string>; phone?: Found<string>; officeHours?: Found<string> };
  objectives: Found<string>[];
  categories: Found<{ name: string; weight: number | null; points: number | null; dropLowest: number | null }>[];
  /** Set when weights are found but do not total 100%. */
  categoriesWarning?: string;
  scale: Found<{ letter: string; min: number }>[];
  textbooks: Found<{ title: string; author?: string; isbn?: string; required: boolean }>[];
  attendance?: Found<string>;
  latePolicy?: Found<string>;
  units: Found<UnitDraft>[];
  items: Found<DatedItem>[];
  fingerprint: string;
  /** Count of non-empty lines read, for the summary. */
  lineCount: number;
}

export interface ParseContext {
  /** Term or course dates — used only to suggest a year when the syllabus leaves it out. */
  rangeStart?: string | null;
  rangeEnd?: string | null;
}

/* ───────────────────────── helpers ───────────────────────── */

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const pad = (n: number) => String(n).padStart(2, '0');
const isValid = (y: number, m: number, d: number) => {
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
};

export function fingerprint(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim().toLowerCase();
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(16)}-${t.length}`;
}

interface DateHit {
  index: number;
  length: number;
  date: string | null;
  ambiguous?: string;
}

/** Finds dates in a line. Missing years are suggested from the term range and flagged. */
export function findDates(line: string, ctx: ParseContext = {}): DateHit[] {
  const hits: DateHit[] = [];
  const taken = (i: number) => hits.some((h) => i >= h.index && i < h.index + h.length);
  const resolveYear = (m: number, d: number): { date: string | null; ambiguous?: string } => {
    const candidates: number[] = [];
    const sy = ctx.rangeStart ? Number(ctx.rangeStart.slice(0, 4)) : null;
    const ey = ctx.rangeEnd ? Number(ctx.rangeEnd.slice(0, 4)) : sy;
    if (sy && ey) {
      for (let y = sy; y <= ey; y++) {
        if (!isValid(y, m, d)) continue;
        const k = `${y}-${pad(m)}-${pad(d)}`;
        // allow two weeks either side of the range
        const lo = new Date(ctx.rangeStart!);
        lo.setDate(lo.getDate() - 14);
        const hi = new Date(ctx.rangeEnd ?? ctx.rangeStart!);
        hi.setDate(hi.getDate() + 14);
        const at = new Date(k);
        if (at >= lo && at <= hi) candidates.push(y);
      }
    }
    if (candidates.length === 1) return { date: `${candidates[0]}-${pad(m)}-${pad(d)}`, ambiguous: `The year is not written; ${candidates[0]} was suggested from the term dates.` };
    return { date: null, ambiguous: 'The year is not written and could not be worked out. Please choose the date.' };
  };

  // 2027-01-15
  for (const m of line.matchAll(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/g)) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (isValid(y, mo, d)) hits.push({ index: m.index!, length: m[0].length, date: `${y}-${pad(mo)}-${pad(d)}` });
  }
  // January 15, 2027 / Jan. 15 / Jan 15th
  for (const m of line.matchAll(new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(20\\d{2}))?\\b`, 'gi'))) {
    if (taken(m.index!)) continue;
    const mo = MONTHS[m[1].toLowerCase().replace('.', '')];
    const d = Number(m[2]);
    if (!mo || d < 1 || d > 31) continue;
    if (m[3]) {
      if (isValid(Number(m[3]), mo, d)) hits.push({ index: m.index!, length: m[0].length, date: `${m[3]}-${pad(mo)}-${pad(d)}` });
    } else hits.push({ index: m.index!, length: m[0].length, ...resolveYear(mo, d) });
  }
  // 15 January 2027
  for (const m of line.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH_RE}(?:,?\\s+(20\\d{2}))?\\b`, 'gi'))) {
    if (taken(m.index!)) continue;
    const mo = MONTHS[m[2].toLowerCase().replace('.', '')];
    const d = Number(m[1]);
    if (!mo) continue;
    if (m[3]) {
      if (isValid(Number(m[3]), mo, d)) hits.push({ index: m.index!, length: m[0].length, date: `${m[3]}-${pad(mo)}-${pad(d)}` });
    } else hits.push({ index: m.index!, length: m[0].length, ...resolveYear(mo, d) });
  }
  // 1/15/2027, 1/15/27, 1/15
  for (const m of line.matchAll(/(?<![\d/])(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?(?![\d/])/g)) {
    if (taken(m.index!)) continue;
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a < 1 || b < 1 || a > 31 || b > 31) continue;
    const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : null;
    const twoWays = a <= 12 && b <= 12 && a !== b;
    const mo = a <= 12 ? a : b;
    const d = a <= 12 ? b : a;
    let hit: DateHit;
    if (y) hit = { index: m.index!, length: m[0].length, date: isValid(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null };
    else hit = { index: m.index!, length: m[0].length, ...resolveYear(mo, d) };
    if (twoWays) hit.ambiguous = [hit.ambiguous, `“${m[0]}” could mean month/day or day/month — read as month/day.`].filter(Boolean).join(' ');
    hits.push(hit);
  }
  return hits.sort((x, y) => x.index - y.index);
}

/** A stated time like "11:59 PM", "5pm", "noon", "23:59". Null when none is written. */
export function findTime(line: string): string | null {
  if (/\bmidnight\b/i.test(line)) return '23:59';
  if (/\bnoon\b/i.test(line)) return '12:00';
  const m = line.match(/\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?![a-z])/i);
  if (m) {
    let h = Number(m[1]) % 12;
    if (/p/i.test(m[3])) h += 12;
    return `${pad(h)}:${m[2] ?? '00'}`;
  }
  const m24 = line.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  return m24 ? `${pad(Number(m24[1]))}:${m24[2]}` : null;
}

/* ───────────────────────── sections ───────────────────────── */

type Section = 'description' | 'objectives' | 'grading' | 'scale' | 'textbooks' | 'recommended' | 'schedule' | 'attendance' | 'late' | 'other';
const SECTION_RES: [Section, RegExp][] = [
  ['scale', /^(grading|grade)\s+scale\b|^letter\s+grades?\b/i],
  ['objectives', /^((course|learning|student)\s+)?(objectives|outcomes|learning outcomes|competencies)\b/i],
  ['description', /^course\s+description\b|^description\b/i],
  ['recommended', /^(recommended|optional)\s+(texts?|textbooks?|readings?|materials?)\b/i],
  ['textbooks', /^(required\s+)?(texts?|textbooks?|course materials|materials|required readings?)\b/i],
  ['grading', /^(grading|evaluation|assessment|grade\s+(breakdown|distribution|weights?|calculation)|course\s+grades?)\b/i],
  ['schedule', /^(course\s+)?(schedule|calendar|weekly\s+schedule|outline|topics?\s+and\s+due\s+dates)\b/i],
  ['attendance', /^(attendance|participation\s+policy|attendance\s+policy)\b/i],
  ['late', /^(late\s+(work|submissions?|assignments?|policy)|make-?up\s+(work|policy))\b/i],
  ['other', /^(academic\s+integrity|accommodations?|disability|plagiarism|technology|communication|office\s+hours|contact|instructor|course\s+policies|policies)\b/i],
];

function headingOf(line: string): Section | null {
  const t = line.replace(/^[\s#*•\d.)IVX]+\s*/, '').trim();
  if (!t || t.length > 70) return null;
  // "Grading: Exams 40%" is a category line, not a heading
  if (/\d+\s*%/.test(t) && !/^(grading|grade)\s+scale/i.test(t)) return null;
  for (const [s, re] of SECTION_RES) if (re.test(t)) return s;
  return null;
}

const LABEL_RE = /^(week|unit|module|chapter|section|lesson|session)\s*(\d{1,2})\b/i;

function classify(text: string): Pick<DatedItem, 'kind' | 'examType'> | null {
  const t = text.toLowerCase();
  if (/\bmid-?term\b/.test(t)) return { kind: 'exam', examType: 'midterm' };
  if (/\bfinal\s+(exam|examination|test)\b|\bfinal\b(?!\s+(paper|project|essay|draft|presentation))/.test(t)) return { kind: 'exam', examType: 'final' };
  if (/\b(practical|skills check-?off)\b/.test(t)) return { kind: 'exam', examType: 'practical' };
  if (/\b(exam|examination|test)\b/.test(t)) return { kind: 'exam', examType: 'other' };
  if (/\bquiz(zes)?\b/.test(t)) return { kind: 'quiz' };
  if (/\b(reply|replies|response|responses|respond)\b/.test(t) && /\bdiscussion|post|forum|peer/.test(t)) return { kind: 'discussion_reply' };
  if (/\bdiscussion|forum|initial post\b/.test(t)) return { kind: 'discussion' };
  if (/\b(paper|essay|reflection|draft)\b/.test(t)) return { kind: 'paper' };
  if (/\bproject|presentation|portfolio\b/.test(t)) return { kind: 'project' };
  if (/\blab(oratory)?\b/.test(t)) return { kind: 'lab' };
  if (/\bclinical\b/.test(t)) return { kind: 'clinical' };
  if (/\b(assignment|homework|worksheet|due|submit|case study|care plan|journal|problem set)\b/.test(t)) return { kind: 'assignment' };
  return null;
}

function cleanTitle(line: string, hits: DateHit[]): string {
  let t = line;
  for (const h of [...hits].sort((a, b) => b.index - a.index)) t = t.slice(0, h.index) + ' ' + t.slice(h.index + h.length);
  return t
    .replace(/\b(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(day|nesday|sday|urday)?\b\.?,?/gi, ' ')
    .replace(/\b(\d{1,2})(?::\d{2})?\s*(a\.?m\.?|p\.?m\.?)(?![a-z])/gi, ' ')
    .replace(/\b(by|at|on)\s+(midnight|noon)\b/gi, ' ')
    .replace(/\b(due|due date|deadline|by|on|at)\s*[:\-–]?\s*$/i, ' ')
    .replace(/\(\s*\)|\[\s*\]/g, ' ')
    .replace(/^[\s\-–—•*:|,.]+|[\s\-–—•*:|,.(]+$/g, '')
    .replace(/\s*[-–—|]\s*[-–—|]\s*/g, ' – ')
    .replace(/\s+(due|by)\s*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/* ───────────────────────── main ───────────────────────── */

export function parseSyllabus(raw: string, ctx: ParseContext = {}): SyllabusDraft {
  const lines = raw
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.replace(/ /g, ' ').replace(/\s+$/g, ''))
    .filter((l, i, arr) => l.trim() || (arr[i - 1] ?? '').trim());
  let n = 0;
  const id = () => `f${++n}`;
  const draft: SyllabusDraft = { course: {}, instructor: {}, objectives: [], categories: [], scale: [], textbooks: [], units: [], items: [], fingerprint: fingerprint(raw), lineCount: lines.filter((l) => l.trim()).length };

  // Course code and title, from the top of the document.
  const head = lines.slice(0, 40);
  for (const l of head) {
    const t = l.trim();
    const labelled = t.match(/^course\s*(?:title|name)\s*[:\-–]\s*(.+)$/i);
    if (labelled && !draft.course.title) draft.course.title = { id: id(), value: labelled[1].trim(), source: t };
    const code = t.match(/\b([A-Z]{2,5})\s?-?\s?(\d{3,4}[A-Z]?)\b/);
    if (code && !draft.course.code && !/\b(isbn|room|suite|phone)\b/i.test(t)) {
      draft.course.code = { id: id(), value: `${code[1]} ${code[2]}`, source: t };
      const after = t.slice(code.index! + code[0].length).replace(/^\s*(section\s*\w+)?\s*[:\-–—|]\s*/i, '').trim();
      if (!draft.course.title && after && after.length > 3 && after.length < 90 && !/\d+\s*%/.test(after)) draft.course.title = { id: id(), value: after.replace(/\s*\(.*\)$/, ''), source: t };
    }
    const cr = t.match(/\b(\d{1,2}(?:\.\d)?)\s*(?:semester\s+)?(credit\s*hours?|credits?|cr\.?|units)\b/i);
    if (cr && !draft.course.credits && Number(cr[1]) <= 20) draft.course.credits = { id: id(), value: Number(cr[1]), source: t };
  }

  // Instructor contact details (anywhere).
  const emails = [...new Set(raw.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) ?? [])];
  for (const l of lines) {
    const t = l.trim();
    const name = t.match(/^(instructor|professor|faculty|course\s+instructor|lecturer|teacher)(\s+name)?\s*[:\-–]\s*(.+)$/i);
    if (name && !draft.instructor.name) {
      const v = name[3].replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/, '').replace(/[,;|(\s]+$/, '').trim();
      if (v) draft.instructor.name = { id: id(), value: v, source: t };
    }
    const oh = t.match(/^office\s+hours?\s*[:\-–]\s*(.+)$/i);
    if (oh && !draft.instructor.officeHours) draft.instructor.officeHours = { id: id(), value: oh[1].trim(), source: t };
    const ph = t.match(/^(phone|telephone|tel|cell)\s*[:\-–]\s*([+\d().\s-]{7,})$/i);
    if (ph && !draft.instructor.phone) draft.instructor.phone = { id: id(), value: ph[2].trim(), source: t };
  }
  if (emails.length) {
    const near = draft.instructor.name ? lines.find((l) => /@/.test(l) && /(e-?mail|instructor|professor|contact)/i.test(l)) : undefined;
    const pick = near?.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/)?.[0] ?? emails[0];
    draft.instructor.email = { id: id(), value: pick, source: near?.trim() ?? pick, ambiguous: emails.length > 1 ? `Several email addresses were found (${emails.join(', ')}). Check this is your instructor’s.` : undefined };
  }

  // Walk sections.
  let section: Section | null = null;
  let recommended = false;
  const sectionText: Partial<Record<Section, string[]>> = {};
  for (const l of lines) {
    const t = l.trim();
    const h = headingOf(t);
    if (h) {
      section = h;
      recommended = h === 'recommended';
      // A heading may carry content after a colon: "Attendance: Required at all seminars."
      const rest = t.replace(/^[^:]*:\s*/, '');
      if (rest !== t && rest) (sectionText[h] ??= []).push(rest);
      continue;
    }
    if (!t) continue;
    if (section) (sectionText[section] ??= []).push(t);

    if (section === 'objectives' && draft.objectives.length < 25) {
      const v = t.replace(/^[\s\-–•*\d.)a-z]{0,4}\s+(?=[A-Z])/, '').replace(/^[\s\-–•*]+/, '').trim();
      if (v.length > 3 && !/:$/.test(v) && !/^(by the end|upon completion|students will|after completing)/i.test(v)) draft.objectives.push({ id: id(), value: v, source: t });
    }

    if ((section === 'textbooks' || section === 'recommended') && draft.textbooks.length < 12) {
      if (t.length > 6 && !/^(none|n\/a|there is no)/i.test(t)) {
        const isbn = t.match(/ISBN(?:-1[03])?:?\s*([\dXx-]{10,17})/i)?.[1];
        const by = t.match(/\bby\s+([A-Z][^,;(]+)/);
        const title = t.replace(/ISBN(?:-1[03])?:?\s*[\dXx-]{10,17}/i, '').replace(/^[\s\-–•*\d.)]+/, '').replace(/\s+by\s+[A-Z][^,;(]+/, '').replace(/[,;.\s]+$/, '').trim();
        if (title) draft.textbooks.push({ id: id(), value: { title, author: by?.[1].trim(), isbn, required: !recommended && !/\b(optional|recommended)\b/i.test(t) }, source: t });
      }
    }

    // Grading categories: "Exams 40%", "Discussions – 15 %", "Quizzes (lowest dropped) 10%".
    if (section === 'grading' || section === null || section === 'other') {
      const m = t.match(/^[\s\-–•*\d.)]*([A-Za-z][A-Za-z0-9 &/,'’()-]{1,60}?)\s*[:\-–—.]*\s*(\d{1,3}(?:\.\d+)?)\s*%(?:\s*(?:of\s+(?:the\s+)?(?:final\s+|course\s+)?grade)?)?\s*$/);
      if (m && !/^([A-F][+-]?|pass|fail)$/i.test(m[1].trim()) && !/^(total|grading scale)\b/i.test(m[1].trim())) {
        const nameText = m[1].replace(/\(.*?\)/g, '').trim();
        const drop = t.match(/drop(?:s|ped)?\s+(?:the\s+)?(?:(\d|one|two)\s+)?lowest|lowest\s+(?:(\d|one|two)\s+)?(?:[a-z]+\s+)?(?:is\s+|are\s+)?dropped/i);
        const dropN = drop ? drop[1] ?? drop[2] ?? '1' : null;
        draft.categories.push({
          id: id(),
          value: { name: nameText, weight: Number(m[2]), points: null, dropLowest: dropN == null ? null : dropN === 'two' ? 2 : dropN === 'one' ? 1 : Number(dropN) },
          source: t,
        });
      } else if (section === 'grading') {
        const p = t.match(/^[\s\-–•*\d.)]*([A-Za-z][A-Za-z &/,'’()-]{1,60}?)\s*[:\-–—.]*\s*(\d{1,4})\s*(points|pts)\b/i);
        if (p && !/^total/i.test(p[1].trim())) draft.categories.push({ id: id(), value: { name: p[1].trim(), weight: null, points: Number(p[2]), dropLowest: null }, source: t });
      }
    }

    // Grading scale: "A 93–100", "A = 90%", "B+: 87 - 89.9".
    if (section === 'scale' || section === 'grading') {
      for (const m of t.matchAll(/(?:^|[\s,;|])([A-F][+-]?)\s*(?:=|:|-|–|—)?\s*(\d{1,3}(?:\.\d+)?)\s*%?(?![\d.])/g)) {
        const min = Number(m[2]);
        if (min <= 100 && !draft.scale.some((s) => s.value.letter === m[1])) draft.scale.push({ id: id(), value: { letter: m[1], min }, source: t });
      }
    }

    // Units / weeks: "Week 3 (Jan 26 – Feb 1): Cell structure".
    const unit = t.match(LABEL_RE);
    if (unit && (section === 'schedule' || section === null || section === 'other' || section === 'description')) {
      const hits = findDates(t, ctx);
      const label = unit[1].toLowerCase();
      const rest = t.slice(unit[0].length);
      // The topic is what follows the date range, up to any coursework added after a dash or semicolon.
      const afterDates = hits.length >= 2 ? t.slice(hits[1].index + hits[1].length) : hits.length === 1 ? t.slice(hits[0].index + hits[0].length) : rest;
      const topic = afterDates.replace(/^[\s)\]:\-–—]+/, '').split(/\s+[—–]\s+|;\s+|\s\|\s/)[0];
      const title = cleanTitle(topic, findDates(topic, ctx)).replace(/^[:\-–—\s]+/, '');
      const num = Number(unit[2]);
      if (!draft.units.some((u) => u.value.number === num && u.value.label === (label === 'lesson' || label === 'session' ? 'section' : label))) {
        draft.units.push({
          id: id(),
          value: {
            number: num,
            label: (['week', 'unit', 'module', 'chapter'].includes(label) ? label : 'section') as UnitDraft['label'],
            title: title || `${unit[1]} ${num}`,
            startDate: hits[0]?.date ?? null,
            endDate: hits[1]?.date ?? null,
          },
          source: t,
          ambiguous: hits.find((h) => h.ambiguous)?.ambiguous,
        });
      }
      // A unit line can also carry a deadline after its date range: "Week 2 (Jan 19–25): Discussion 1 due Jan 21".
      if (hits.length < 3) continue;
    }

    // Dated coursework: a date plus a coursework word.
    const all = findDates(t, ctx);
    let body = t.replace(LABEL_RE, '');
    let hits = findDates(body, ctx);
    if (unit && all.length >= 3) {
      const afterRange = all[1].index + all[1].length;
      body = t.slice(afterRange).replace(/^[\s):\-–—]+/, '');
      hits = findDates(body, ctx);
    }
    if (!hits.length) continue;
    // "Topic — Discussion 1 due Jan 21": keep only the part that holds the deadline.
    const parts = body.split(/\s+[—–]\s+|;\s+|\s\|\s/);
    if (parts.length > 1) {
      const withDate = [...parts].reverse().find((p) => findDates(p, ctx).length && classify(p));
      if (withDate) {
        body = withDate;
        hits = findDates(body, ctx);
      }
    }
    const kind = classify(body);
    if (!kind) continue;
    const title = cleanTitle(body, hits);
    if (!title || title.length < 3) continue;
    const hit = hits[hits.length - 1];
    const reasons = [hit.ambiguous, hits.length > 1 ? 'More than one date is on this line — the last one was used.' : undefined].filter(Boolean);
    const value: DatedItem = { title, ...kind, date: hit.date, time: findTime(t) };
    if (draft.items.some((x) => x.value.title.toLowerCase() === title.toLowerCase() && x.value.date === value.date)) continue;
    draft.items.push({ id: id(), value, source: t, ambiguous: reasons.length ? reasons.join(' ') : undefined });
  }

  // Description, attendance and late policy: the section's own words, shortened.
  const para = (s: Section, max: number) => {
    const text = (sectionText[s] ?? []).join(' ').replace(/\s+/g, ' ').trim();
    return text ? (text.length > max ? `${text.slice(0, max).replace(/\s\S*$/, '')}…` : text) : null;
  };
  const desc = para('description', 900);
  if (desc) draft.course.description = { id: id(), value: desc, source: desc.slice(0, 120) };
  const att = para('attendance', 700) ?? lines.find((l) => /\battendance\b/i.test(l) && l.length > 30)?.trim() ?? null;
  if (att) draft.attendance = { id: id(), value: att, source: att.slice(0, 120) };
  const late = para('late', 700) ?? lines.find((l) => /\blate\b.*\b(submission|work|assignment|penalt)/i.test(l))?.trim() ?? null;
  if (late) draft.latePolicy = { id: id(), value: late, source: late.slice(0, 120) };

  // Weights must add up — otherwise ask.
  const weighted = draft.categories.filter((c) => c.value.weight != null);
  if (weighted.length) {
    const total = Math.round(weighted.reduce((s, c) => s + c.value.weight!, 0) * 10) / 10;
    if (Math.abs(total - 100) > 0.5) {
      draft.categoriesWarning = `The weights found add up to ${total}%, not 100%. Some may be missing or misread.`;
      for (const c of weighted) c.ambiguous = draft.categoriesWarning;
    }
  }
  // A scale needs a few rows to be believable.
  if (draft.scale.length < 3) draft.scale = [];
  else draft.scale.sort((a, b) => b.value.min - a.value.min);

  // Dates with no year at all can't be imported until chosen.
  for (const i of draft.items) if (!i.value.date && !i.ambiguous) i.ambiguous = 'No usable date. Please choose one or leave it unchecked.';
  return draft;
}
