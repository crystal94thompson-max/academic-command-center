import { Focus, Menu, Plus, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { MODULES } from '../../modules/registry';
import { setFocusMode } from '../../db/actions';
import { usePreferences } from '../../state/PreferencesContext';
import { Button } from '../ui';
import { useAssignmentPanel } from '../assignments/PanelProvider';
import { ReminderTray } from '../schedule/ReminderTray';

function Brand() {
  return (
    <NavLink to="/" className="brand">
      <span className="brand-mark" aria-hidden>
        A
      </span>
      <span className="brand-name">
        Academic <span className="brand-sub">Command Center</span>
      </span>
      <span className="visually-hidden">, go to dashboard</span>
    </NavLink>
  );
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <ul className="nav-list">
      {MODULES.map((m) => (
        <li key={m.id} className={m.id === 'settings' ? 'nav-settings' : undefined}>
          <NavLink to={m.path} end={m.path === '/'} className="nav-link" onClick={onNavigate}>
            <m.icon size={20} aria-hidden />
            <span>{m.label}</span>
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

function MobileDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    panel.current?.querySelector<HTMLElement>('button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && panel.current) {
        // Keep keyboard focus inside the open menu.
        const items = [...panel.current.querySelectorAll<HTMLElement>('a, button')];
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prev?.focus();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} aria-hidden />
      <div className="drawer" role="dialog" aria-modal="true" aria-label="Main menu" ref={panel}>
        <div className="drawer-head">
          <Brand />
          <Button variant="ghost" className="icon-btn" aria-label="Close menu" onClick={onClose}>
            <X size={22} aria-hidden />
          </Button>
        </div>
        <nav aria-label="Main">
          <NavList onNavigate={onClose} />
        </nav>
      </div>
    </>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { prefs } = usePreferences();
  const [menuOpen, setMenuOpen] = useState(false);
  const { capture } = useAssignmentPanel();
  const location = useLocation();
  const current = MODULES.find((m) => (m.path === '/' ? location.pathname === '/' : location.pathname.startsWith(m.path)));
  const firstRender = useRef(true);
  const lastPath = useRef(location.pathname);

  // Predictable page changes: scroll to top and move focus to the new page's heading.
  useEffect(() => {
    const prev = lastPath.current;
    lastPath.current = location.pathname;
    // Switching tabs inside one course keeps your place (and focus on the tab you chose).
    const courseOf = (p: string) => /^\/courses\/(?!manage\/|new$)([^/]+)/.exec(p)?.[1];
    if (!firstRender.current && courseOf(prev) && courseOf(prev) === courseOf(location.pathname)) return;
    window.scrollTo(0, 0);
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    // Some pages load their records first; wait briefly for the heading to appear.
    let tries = 0;
    let raf = 0;
    const move = () => {
      const h = document.querySelector<HTMLElement>('[data-page-heading]');
      if (h || tries++ > 60) (h ?? document.getElementById('main'))?.focus();
      else raf = requestAnimationFrame(move);
    };
    move();
    return () => cancelAnimationFrame(raf);
  }, [location.pathname]);

  useEffect(() => {
    document.title = current ? `${current.label} · Academic Command Center` : 'Academic Command Center';
  }, [current]);

  const exitFocus = () => setFocusMode(false);

  // Alt+N opens Quick add from anywhere (unless a dialog is already open).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyN' && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        capture();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [capture]);

  // Escape leaves focus mode.
  useEffect(() => {
    if (!prefs.focusMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) exitFocus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.focusMode]);

  return (
    <div className="shell">
      <a href="#main" className="skip-link" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>
        Skip to main content
      </a>
      <aside className="sidebar" aria-label="Sidebar">
        <Brand />
        <nav aria-label="Main">
          <NavList />
        </nav>
        <div className="sidebar-foot">Your data stays on this device.</div>
      </aside>

      <div className="main-col">
        <header className="topbar">
          <Button variant="ghost" className="icon-btn menu-btn" aria-label="Open menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>
            <Menu size={22} aria-hidden />
          </Button>
          <span className="topbar-title" aria-hidden>
            {current?.label ?? 'Academic Command Center'}
          </span>
          <span className="topbar-spacer" />
          <ReminderTray />
          <Button variant="primary" size="sm" className="quick-add-btn" onClick={() => capture()} aria-keyshortcuts="Alt+N">
            <Plus size={16} aria-hidden />
            Quick add
          </Button>
          <Button
            variant={prefs.focusMode ? 'primary' : 'secondary'}
            size="sm"
            aria-pressed={prefs.focusMode}
            onClick={() => setFocusMode(!prefs.focusMode)}
          >
            <Focus size={16} aria-hidden />
            <span className="btn-text-sm">Focus mode</span>
          </Button>
        </header>
        <MobileDrawer open={menuOpen} onClose={() => setMenuOpen(false)} />
        <main id="main" className="content" tabIndex={-1}>
          <div className="focus-banner" role="region" aria-label="Focus mode">
            <span>Focus mode is on. Menus are tucked away so you can work on one thing.</span>
            <Button size="sm" variant="secondary" onClick={exitFocus}>
              Exit focus mode
            </Button>
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
