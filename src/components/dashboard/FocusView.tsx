import { useLiveQuery } from 'dexie-react-hooks';
import { Check, Pause, Play, Square, Timer } from 'lucide-react';
import { Link } from 'react-router-dom';
import { db } from '../../db/database';
import { discardFocus, elapsedSeconds, finishFocus, pauseFocus, resumeFocus, startFocus, toggleStep } from '../../db/actions';
import { useNow } from '../../hooks/useDashboardData';
import { formatMinutes, nextStep, remainingWork, assignmentProgress } from '../../lib/academics';
import { formatDate, formatTime, relativeDay } from '../../lib/format';
import { usePreferences } from '../../state/PreferencesContext';
import { useToast } from '../../state/Toast';
import { Button, Notice, ProgressBar } from '../ui';
import { useDashboard } from './context';
import { masteryLabel } from '../../lib/learning';

const clock = (sec: number) => {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
};

/**
 * Distraction-free view: one priority, its instructions, the next step, the
 * time left, a timer and progress. Nothing else.
 */
export function FocusView() {
  const { model, open } = useDashboard();
  const { prefs } = usePreferences();
  const toast = useToast();
  const now = useNow(1000);
  const fs = prefs.focusSession;

  const [kind, refId] = (fs?.targetKey ?? model.priorities[0]?.key ?? '').split(':');
  const assignment = kind === 'assignment' ? model.raw.assignments.find((a) => a.id === refId) : undefined;
  const exam = kind === 'exam' ? model.raw.exams.find((e) => e.id === refId) : undefined;
  const concept = useLiveQuery(() => (kind === 'concept' && refId ? db.concepts.get(refId) : undefined), [kind, refId]);
  const title = fs?.title ?? model.priorities[0]?.title;
  const course = model.courseById.get(assignment?.courseId ?? exam?.courseId ?? concept?.courseId ?? '');

  if (!title)
    return (
      <section className="focus-panel card" aria-label="Focus">
        <p className="eyebrow">Focus</p>
        <h2>Nothing open to focus on</h2>
        <p className="muted">Everything is done or nothing has been added yet. This is a good moment to rest, or add your next assignment.</p>
        <Button onClick={() => open({ kind: 'assignment' })}>Add an assignment</Button>
      </section>
    );

  const step = assignment ? nextStep(assignment, model.raw.steps) : undefined;
  const remaining = assignment ? remainingWork(assignment, model.raw.steps) : null;
  const progress = assignment ? assignmentProgress(assignment, model.raw.steps) : null;
  const elapsed = fs ? elapsedSeconds(fs, now.getTime()) : 0;
  const running = !!fs?.runningSince;
  const instructions = assignment?.description || exam?.coverage || concept?.summary || concept?.sections.find((x) => x.key === 'definition' || x.key === 'classification' || x.key === 'purpose')?.body;
  const due = assignment?.dueAt ?? exam?.startsAt;

  return (
    <section className="focus-panel card card-tint" aria-label="Focus">
      <p className="eyebrow">Current priority</p>
      <h2 className="focus-title">{title}</h2>
      <p className="muted">
        {course ? `${course.code} · ${course.title}` : ''}
        {due ? `${course ? ' · ' : ''}${assignment ? 'Due' : 'Exam'} ${relativeDay(due)}, ${formatDate(due)} at ${formatTime(due, prefs.timeFormat)}` : ''}
      </p>

      <div className="focus-grid">
        <div className="focus-block">
          <h3 className="h-sm">Instructions</h3>
          {instructions ? <p className="focus-instructions">{instructions}</p> : <p className="small muted">No instructions saved. You can add them by opening the assignment.</p>}
        </div>

        <div className="focus-block">
          <h3 className="h-sm">Next step</h3>
          {step ? (
            <div className="stack-sm">
              <p className="focus-step">{step.title}</p>
              <Button
                variant="secondary"
                onClick={async () => {
                  await toggleStep(step.id);
                  toast('Step done.');
                }}
              >
                <Check size={18} aria-hidden /> Mark this step done
              </Button>
            </div>
          ) : assignment ? (
            <div className="stack-sm">
              <p className="small muted">{progress === 100 ? 'All steps are done.' : 'No steps yet. Breaking it into small steps can make starting easier.'}</p>
              <Button size="sm" onClick={() => open({ kind: 'progress', assignmentId: assignment.id })}>
                Add steps or update progress
              </Button>
            </div>
          ) : concept ? (
            <div className="stack-sm">
              <p className="small">Work through the concept from its foundations up. Mastery is now “{masteryLabel(concept.mastery)}” — finishing this session does not change it; you decide when it has.</p>
              <Link className="btn btn-sm" to={`/study/concept/${concept.id}`}>
                Open the concept
              </Link>
            </div>
          ) : (
            <p className="small muted">Pick one topic to review for the next stretch of time.</p>
          )}
        </div>

        <div className="focus-block">
          <h3 className="h-sm">Estimated work left</h3>
          <p className="focus-figure">{remaining ? (remaining.minutes != null ? `${formatMinutes(remaining.minutes)}${remaining.partial ? '+' : ''}` : 'No estimate yet') : '—'}</p>
          {progress != null && (
            <>
              <ProgressBar label="Assignment progress" value={progress} />
              <span className="small muted">{progress}% done</span>
            </>
          )}
        </div>

        <div className="focus-block">
          <h3 className="h-sm">Study timer</h3>
          <p className="focus-timer" role="timer" aria-label={`Elapsed ${Math.floor(elapsed / 60)} minutes`}>
            {clock(elapsed)}
          </p>
          <div className="form-actions" style={{ marginTop: 4 }}>
            {!fs && (
              <Button
                variant="primary"
                onClick={() =>
                  startFocus({ key: model.priorities[0].key, title: model.priorities[0].title, courseId: model.priorities[0].courseId, assignmentId: assignment?.id ?? null, examId: exam?.id ?? null })
                }
              >
                <Timer size={18} aria-hidden /> Start timer
              </Button>
            )}
            {fs && running && (
              <Button onClick={pauseFocus}>
                <Pause size={18} aria-hidden /> Pause
              </Button>
            )}
            {fs && !running && (
              <Button variant="primary" onClick={resumeFocus}>
                <Play size={18} aria-hidden /> Resume
              </Button>
            )}
            {fs && (
              <Button
                variant="secondary"
                onClick={async () => {
                  const m = await finishFocus();
                  toast(m ? `Logged ${formatMinutes(m)} of study time.` : 'Session ended. Less than a minute, so nothing was logged.');
                }}
              >
                <Square size={16} aria-hidden /> Finish & log time
              </Button>
            )}
          </div>
          {fs && !running && elapsed === 0 && (
            <button type="button" className="link-btn small" onClick={discardFocus}>
              Cancel this session
            </button>
          )}
        </div>
      </div>
      {fs && <Notice tone="sage">Your session is saved. Leaving focus mode pauses the timer; come back any time to resume.</Notice>}
    </section>
  );
}
