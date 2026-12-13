import { HashRouter, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { MODULES } from './modules/registry';
import { AssignmentPanelProvider } from './components/assignments/PanelProvider';
import Assignments from './pages/Assignments';
import Calendar from './pages/Calendar';
import Schedule from './pages/Schedule';
import { ScheduleUIProvider } from './components/schedule/ScheduleUI';
import CourseManager from './pages/CourseManager';
import CourseWizard from './pages/CourseWizard';
import CourseWorkspace from './pages/CourseWorkspace';
import Dashboard from './pages/Dashboard';
import GradeTracker from './pages/GradeTracker';
import Resources from './pages/Resources';
import ModulePage from './pages/ModulePage';
import NotFound from './pages/NotFound';
import Settings from './pages/Settings';
import Study from './pages/Study';
import ConceptWorkspace from './pages/ConceptWorkspace';
import { PreferencesProvider, usePreferences } from './state/PreferencesContext';
import { ToastProvider } from './state/Toast';

const BUILT = ['dashboard', 'settings', 'courses', 'grades', 'resources', 'assignments', 'calendar', 'schedule', 'study'];

function Routed() {
  const { ready } = usePreferences();
  // Wait for saved preferences so the layout does not jump on first paint.
  if (!ready) return <div aria-busy="true" style={{ minHeight: '100vh' }} />;
  return (
    <AssignmentPanelProvider>
    <ScheduleUIProvider>
    <AppShell>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/courses" element={<CourseManager />} />
        <Route path="/courses/new" element={<CourseWizard />} />
        <Route path="/courses/manage/:section" element={<CourseManager />} />
        <Route path="/courses/:courseId/:tab?" element={<CourseWorkspace />} />
        <Route path="/grades" element={<GradeTracker />} />
        <Route path="/resources" element={<Resources />} />
        <Route path="/assignments" element={<Assignments />} />
        <Route path="/calendar" element={<Calendar />} />
        <Route path="/schedule" element={<Schedule />} />
        <Route path="/study" element={<Study />} />
        <Route path="/study/concept/:conceptId" element={<ConceptWorkspace />} />
        {MODULES.filter((m) => !BUILT.includes(m.id)).map((m) => (
          <Route key={m.id} path={m.path} element={<ModulePage mod={m} />} />
        ))}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </AppShell>
    </ScheduleUIProvider>
    </AssignmentPanelProvider>
  );
}

export default function App() {
  return (
    <HashRouter>
      <PreferencesProvider>
        <ToastProvider>
          <Routed />
        </ToastProvider>
      </PreferencesProvider>
    </HashRouter>
  );
}
