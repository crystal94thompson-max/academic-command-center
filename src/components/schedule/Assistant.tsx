import { Check, Pencil, Sparkles, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { acceptSuggestions } from '../../db/calendarActions';
import { addDays, formatMinutes } from '../../lib/academics';
import { collectOccurrences } from '../../lib/calendar';
import { suggestStudyBlocks, type Suggestion } from '../../lib/scheduling';
import type { ScheduleData } from '../../hooks/useCalendarData';
import { usePreferences } from '../../state/PreferencesContext';
import { useToast } from '../../state/Toast';
import { Button, Notice } from '../ui';
import { fmtDay, fmtTime } from './bits';

export interface AssistantScope {
  assignmentId?: string;
  examId?: string;
  /** How far ahead to look (default 14 days). */
  days?: number;
}

/**
 * Suggested study blocks in free time. Nothing is added until you accept;
 * existing commitments are never moved or overwritten.
 */
export function AssistantList({ data, scope, onAdjust, onOpenAssignment, compact }: { data: ScheduleData; scope?: AssistantScope; onAdjust: (s: Suggestion) => void; onOpenAssignment: (id: string) => void; compact?: boolean }) {
  const { prefs } = usePreferences();
  const toast = useToast();
  const [rejected, setRejected] = useState<string[]>([]);
  const [now] = useState(() => new Date());
  const to = addDays(now, scope?.days ?? 14);
  const res = useMemo(() => {
    const occ = collectOccurrences(data, now, to);
    return suggestStudyBlocks({ occurrences: occ, assignments: data.assignments, steps: data.steps, sessions: data.sessions, exams: data.exams, planning: prefs.planning, from: now, to, now, onlyAssignmentId: scope?.assignmentId, onlyExamId: scope?.examId, rejected });
  }, [data, now, to.getTime(), prefs.planning, scope?.assignmentId, scope?.examId, rejected]); // eslint-disable-line react-hooks/exhaustive-deps
  const accept = async (list: Suggestion[]) => {
    const n = await acceptSuggestions(list.map((s) => ({ title: s.title, start: s.start, end: s.end, assignmentId: s.assignmentId, examId: s.examId, courseId: s.courseId, blockType: s.blockType })));
    toast(`Added ${n} study block${n === 1 ? '' : 's'} to your calendar.`);
  };
  const shown = compact ? res.suggestions.slice(0, 6) : res.suggestions;
  return (
    <div className="stack-sm">
      <p className="small muted">
        Suggestions use your free time between {prefs.planning.dayStart} and {prefs.planning.dayEnd}, blocks of up to {prefs.planning.maxBlockMinutes} min with {prefs.planning.breakMinutes}-min breaks, and at most {formatMinutes(prefs.planning.maxDailyStudyMinutes)} of study a day. Nothing already on your calendar is moved.
      </p>
      {res.suggestions.length === 0 ? (
        <Notice tone="sage">{res.unmet.length ? 'No free time fits before the deadlines below.' : 'Nothing needs more time right now — everything with an estimate already has work time scheduled.'}</Notice>
      ) : (
        <>
          <ul className="list suggestion-list" aria-label="Suggested study blocks">
            {shown.map((s) => (
              <li key={s.key} className="list-row suggestion">
                <Sparkles size={16} aria-hidden className="muted" />
                <span className="grow">
                  <strong>{s.title}</strong>
                  <span className="small" style={{ display: 'block' }}>
                    {fmtDay(s.start)}, {fmtTime(s.start, prefs.timeFormat)}–{fmtTime(s.end, prefs.timeFormat)} · {formatMinutes(s.minutes)}
                  </span>
                  <span className="small muted" style={{ display: 'block' }}>
                    {s.reason}
                  </span>
                </span>
                <span className="row-actions">
                  <Button size="sm" variant="primary" onClick={() => accept([s])} aria-label={`Accept ${s.title} on ${fmtDay(s.start)} at ${fmtTime(s.start, prefs.timeFormat)}`}>
                    <Check size={16} aria-hidden /> Accept
                  </Button>
                  <Button size="sm" onClick={() => onAdjust(s)} aria-label={`Adjust ${s.title} on ${fmtDay(s.start)}`}>
                    <Pencil size={16} aria-hidden /> Adjust
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setRejected((r) => [...r, s.key])} aria-label={`Reject ${s.title} on ${fmtDay(s.start)}`}>
                    <X size={16} aria-hidden /> Reject
                  </Button>
                </span>
              </li>
            ))}
          </ul>
          {res.suggestions.length > 1 && (
            <div>
              <Button onClick={() => accept(res.suggestions)}>
                <Check size={16} aria-hidden /> Accept all {res.suggestions.length}
              </Button>
            </div>
          )}
        </>
      )}
      {res.unmet.length > 0 && (
        <Notice tone="gold">
          Not enough free time before the deadline for: {res.unmet.map((u) => `${u.title} (${formatMinutes(u.minutes)} short)`).join('; ')}. Consider raising your daily study limit, using a flexible commitment’s time, or asking for an extension.
        </Notice>
      )}
      {res.needsEstimate.length > 0 && (
        <div className="small">
          <p className="muted">No time estimate yet, so the assistant will not guess:</p>
          <ul className="inline-list">
            {res.needsEstimate.slice(0, 8).map((a) => (
              <li key={a.id}>
                <button type="button" className="link-btn" onClick={() => onOpenAssignment(a.id)}>
                  {a.title}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
