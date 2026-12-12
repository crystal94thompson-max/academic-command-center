import { HashRouter, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { MODULES } from './modules/registry';
import { AssignmentPanelProvider } from './components/assignments/PanelProvider';
import Assignments from './pages/Assignments';
import CourseManager from './pages/CourseManager';
import CourseWizard from './pages/CourseWizard';
import CourseWorkspace from './pages/CourseWorkspace';
import Dashboard from './pages/Dashboard';
import GradeTracker from './pages/GradeTracker';
import Resources from './pages/Resources';
import ModulePage from './pages/ModulePage';
import NotFound from './pages/NotFound';
import Settings from './pages/Settings';
import { PreferencesProvider, usePreferences } from './state/PreferencesContext';
import { ToastProvider } from './state/Toast';

const BUILT = ['dashboard', 'settings', 'courses', 'grades', 'resources', 'assignments'];

function Routed() {
  const { ready } = usePreferences();
  // Wait for saved preferences so the layout does not jump on first paint.
  if (!ready) return <div aria-busy="true" style={{ minHeight: '100vh' }} />;
  return (
    <AssignmentPanelProvider>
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
        {MODULES.filter((m) => !BUILT.includes(m.id)).map((m) => (
          <Route key={m.id} path={m.path} element={<ModulePage mod={m} />} />
        ))}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </AppShell>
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
