import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { AssignmentPanel } from './Panel';
import { QuickCapture, type CaptureDefaults } from './QuickCapture';
import { RecurrenceForm } from './RecurrenceForm';

interface PanelCtx {
  /** Opens the assignment detail side panel over the current page. */
  openAssignment: (id: string) => void;
  /** Opens Quick add. */
  capture: (defaults?: CaptureDefaults) => void;
  /** Opens the repeating-assignment form. */
  repeat: (opts?: { ruleId?: string; courseId?: string | null }) => void;
}

const Ctx = createContext<PanelCtx>({ openAssignment: () => {}, capture: () => {}, repeat: () => {} });
export const useAssignmentPanel = () => useContext(Ctx);

/** App-wide, so the dashboard, courses and the assignment pages share one panel. */
export function AssignmentPanelProvider({ children }: { children: ReactNode }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [capturing, setCapturing] = useState<CaptureDefaults | null>(null);
  const [repeating, setRepeating] = useState<{ ruleId?: string; courseId?: string | null } | null>(null);
  const openAssignment = useCallback((id: string) => {
    // Re-mount so focus and fields start fresh for the new assignment.
    setOpenId(null);
    requestAnimationFrame(() => setOpenId(id));
  }, []);
  const value = useMemo<PanelCtx>(() => ({ openAssignment, capture: (d) => setCapturing(d ?? {}), repeat: (o) => setRepeating(o ?? {}) }), [openAssignment]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {openId && <AssignmentPanel key={openId} id={openId} onClose={() => setOpenId(null)} onOpen={openAssignment} />}
      {capturing && <QuickCapture defaults={capturing} onClose={() => setCapturing(null)} onOpen={openAssignment} />}
      {repeating && <RecurrenceForm ruleId={repeating.ruleId} courseId={repeating.courseId} onClose={() => setRepeating(null)} onSaved={(id) => id && openAssignment(id)} />}
    </Ctx.Provider>
  );
}
