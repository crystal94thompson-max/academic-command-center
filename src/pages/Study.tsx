import { MessageCircleQuestion, Plus } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ConceptForm, currentCourseId, QuestionForm, useLearningPrefs } from '../components/study/bits';
import { ConceptMapTab } from '../components/study/ConceptMap';
import { LearnTab } from '../components/study/Learn';
import { ExamPrepTab, InboxTab, PracticeTab, ProgressTab } from '../components/study/Tabs';
import { Button, PageHeader } from '../components/ui';
import { useNow } from '../hooks/useCalendarData';
import { useLearningData } from '../hooks/useLearningData';

const TABS = [
  { id: 'learn', label: 'Learn' },
  { id: 'map', label: 'Concept map' },
  { id: 'questions', label: 'Question inbox' },
  { id: 'practice', label: 'Practice & gaps' },
  { id: 'exams', label: 'Exam prep' },
  { id: 'progress', label: 'Progress' },
] as const;
type Tab = (typeof TABS)[number]['id'];

export default function Study() {
  const data = useLearningData();
  const now = useNow();
  const { learning } = useLearningPrefs();
  const [params, setParams] = useSearchParams();
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState(false);
  const raw = params.get('tab');
  const tab: Tab = TABS.some((t) => t.id === raw) ? (raw as Tab) : 'learn';
  const go = (t: Tab) => {
    const next = new URLSearchParams();
    next.set('tab', t);
    setParams(next, { replace: true });
  };
  const open = data?.questions.filter((q) => q.status !== 'answered').length ?? 0;
  return (
    <>
      <PageHeader
        eyebrow="Learning"
        title="Study Center"
        lede="Build understanding from the ground up: terms first, then concepts, mechanisms, connections and clinical application."
        action={
          <span className="row-actions">
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus size={18} aria-hidden /> Add a concept
            </Button>
            <Button onClick={() => setAsking(true)}>
              <MessageCircleQuestion size={18} aria-hidden /> Ask a question
            </Button>
          </span>
        }
      />
      <div className="view-switch tabs-switch" role="group" aria-label="Study Center section">
        {TABS.map((t) => (
          <button key={t.id} type="button" className="view-btn" aria-pressed={tab === t.id} onClick={() => go(t.id)}>
            {t.label}
            {t.id === 'questions' && open > 0 && (
              <span className="count">
                {open}
                <span className="visually-hidden"> open</span>
              </span>
            )}
          </button>
        ))}
      </div>
      {!data ? (
        <div aria-busy="true" style={{ minHeight: '50vh' }} />
      ) : tab === 'learn' ? (
        <LearnTab data={data} now={now} />
      ) : tab === 'map' ? (
        <ConceptMapTab data={data} />
      ) : tab === 'questions' ? (
        <InboxTab data={data} />
      ) : tab === 'practice' ? (
        <PracticeTab data={data} now={now} />
      ) : tab === 'exams' ? (
        <ExamPrepTab data={data} now={now} />
      ) : (
        <ProgressTab data={data} now={now} />
      )}
      {adding && data && <ConceptForm data={data} defaults={{ courseId: currentCourseId(data, learning.courseId), unitId: learning.unitId }} onClose={() => setAdding(false)} />}
      {asking && data && <QuestionForm data={data} defaults={{ courseId: learning.courseId }} onClose={() => setAsking(false)} />}
    </>
  );
}
