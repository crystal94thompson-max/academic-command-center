import { GraduationCap, History, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { CourseTitleLink, Empty, gradeText, StatusBadge } from '../components/courses/bits';
import { AcademicUIProvider, useCourseUI } from '../components/courses/context';
import { CourseFocusBanner } from './CourseManager';
import { Badge, Button, PageHeader, Switch } from '../components/ui';
import { activeOnly } from '../hooks/useAcademicData';
import { courseStanding, targetPercent, weightTotal } from '../lib/courses';
import { usePreferences } from '../state/PreferencesContext';

const METHOD: Record<string, string> = { weighted: 'Weighted categories', points: 'Total points', pass_fail: 'Pass / fail', unknown: 'Not set up' };

export default function GradeTracker() {
  return (
    <AcademicUIProvider>
      <PageHeader
        eyebrow="Grades"
        title="Grade Tracker"
        lede="Each course uses its own grading structure and scale — nothing is assumed or shared between courses."
        action={
          <Link to="/courses/manage/history" className="btn btn-secondary">
            <History size={18} aria-hidden /> Academic history
          </Link>
        }
      />
      <CourseFocusBanner />
      <Grades />
    </AcademicUIProvider>
  );
}

function Grades() {
  const { data, open, quick } = useCourseUI();
  const { prefs, update } = usePreferences();
  const courses = activeOnly(data.courses)
    .filter((c) => !prefs.courseFocusId || c.id === prefs.courseFocusId)
    .filter((c) => !prefs.hideCompleted || c.status === 'active' || c.status === 'planned')
    .sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || a.code.localeCompare(b.code));
  if (!data.courses.length)
    return (
      <Empty action={<Link to="/courses/new" className="btn btn-primary">Set up a course</Link>}>
        Add a course first — grades always belong to a course.
      </Empty>
    );
  return (
    <>
      <div className="toolbar">
        <Button variant="primary" onClick={() => quick({ kind: 'grade' })}>
          <Plus size={18} aria-hidden /> Record a grade
        </Button>
        <Switch label="Hide finished courses" checked={prefs.hideCompleted} onChange={(v) => update({ hideCompleted: v })} />
      </div>
      <div className="grade-grid">
        {courses.map((c) => {
          const policy = data.policies.find((p) => p.courseId === c.id);
          const s = courseStanding(c.id, policy, data.grades, data.categories);
          const tp = targetPercent(c.targetGrade, policy?.scale ?? []);
          const gap = tp != null && s.percent != null ? Math.round((s.percent - tp) * 10) / 10 : null;
          const wt = weightTotal(data.categories, c.id);
          const finished = c.status !== 'active' && c.status !== 'planned';
          return (
            <article key={c.id} className="card grade-card" aria-label={c.code || c.title} style={{ borderTopColor: c.color }}>
              <div className="card-title-row">
                <h2 className="h-sm">
                  <CourseTitleLink course={c} />
                </h2>
                <StatusBadge status={c.status} />
              </div>
              <p className="standing-big">{finished && c.finalGrade ? c.finalGrade : gradeText(s, policy?.display)}</p>
              <p className="small muted">
                {finished && c.finalGrade ? 'Final grade' : `${METHOD[s.method]} · ${s.count} grade${s.count === 1 ? '' : 's'} counted`}
                {s.extraCreditPoints ? ` · +${s.extraCreditPoints} extra credit` : ''}
              </p>
              {c.targetGrade && (
                <p className="small">
                  Target {c.targetGrade}
                  {gap != null ? (gap >= 0 ? <Badge tone="sage">On track</Badge> : <Badge tone="gold">{Math.abs(gap)} points to go</Badge>) : <span className="muted"> — add a scale to compare</span>}
                </p>
              )}
              {s.method === 'weighted' && wt > 0 && Math.abs(wt - 100) > 0.5 && <p className="small warn-text">Category weights add up to {wt}%.</p>}
              {s.notes.map((n) => (
                <p key={n} className="small muted">
                  {n}
                </p>
              ))}
              <div className="form-actions">
                <Button size="sm" variant="secondary" onClick={() => quick({ kind: 'grade', courseId: c.id })} aria-label={`Record grade for ${c.code || c.title}`}>
                  <Plus size={16} aria-hidden /> Record grade
                </Button>
                <Button size="sm" variant="ghost" onClick={() => open({ kind: 'grading', courseId: c.id })} aria-label={`Grading structure for ${c.code || c.title}`}>
                  <GraduationCap size={16} aria-hidden /> Grading structure
                </Button>
                <Link className="btn btn-ghost btn-sm" to={`/courses/${c.id}/grades`} aria-label={`Details for ${c.code || c.title}`}>
                  Details
                </Link>
              </div>
            </article>
          );
        })}
      </div>
      {courses.length === 0 && <Empty>No courses to show with the current filters.</Empty>}
    </>
  );
}
