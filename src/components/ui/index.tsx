import { ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { usePreferences } from '../../state/PreferencesContext';

/* ───────────────────────── Buttons ───────────────────────── */

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'md' | 'sm';
};
export function Button({ variant = 'secondary', size = 'md', className = '', type = 'button', ...rest }: BtnProps) {
  return <button type={type} className={`btn btn-${variant} ${size === 'sm' ? 'btn-sm' : ''} ${className}`} {...rest} />;
}

/* ───────────────────────── Layout ───────────────────────── */

export function PageHeader({ eyebrow, title, lede, action }: { eyebrow?: string; title: string; lede?: ReactNode; action?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        {/* Receives focus after navigation so screen readers announce the new page. */}
        <h1 tabIndex={-1} data-page-heading>
          {title}
        </h1>
        {lede && <p className="lede">{lede}</p>}
      </div>
      {action}
    </header>
  );
}

export function Card({ title, action, children, className = '', tint, id }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; tint?: boolean; id?: string }) {
  return (
    <section className={`card ${tint ? 'card-tint' : ''} ${className}`} id={id} aria-label={typeof title === 'string' ? title : undefined}>
      {(title || action) && (
        <div className="card-title-row">
          {title && <h2 style={{ fontSize: '1.4rem' }}>{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/**
 * A section you can fold away. Open/closed state is remembered per section, so
 * the page looks the same each time you return.
 */
export function Collapsible({
  id,
  title,
  children,
  defaultOpen = true,
  meta,
  className = '',
  level = 2,
  lead,
}: {
  id: string;
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
  meta?: ReactNode;
  className?: string;
  level?: 2 | 3;
  /** Decorative element before the title, e.g. a colour dot. */
  lead?: ReactNode;
}) {
  const H = level === 2 ? 'h2' : 'h3';
  const { prefs, update } = usePreferences();
  const stored = prefs.collapsed[id];
  const open = stored === undefined ? defaultOpen : !stored;
  const bodyId = useId();
  return (
    <section className={`card collapsible ${className}`} id={id} aria-label={title}>
      <H className="collapsible-head">
        <button
          type="button"
          className="collapsible-toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => update({ collapsed: { [id]: open } })}
        >
          {lead}
          <span className={`h ${level === 3 ? 'h-sm' : ''}`}>{title}</span>
          {meta}
          <ChevronDown className="chev" aria-hidden size={22} />
        </button>
      </H>
      <div id={bodyId} className="collapsible-body" hidden={!open}>
        {children}
      </div>
    </section>
  );
}

export function Badge({ tone = 'rose', children }: { tone?: 'rose' | 'sage' | 'gold' | 'neutral'; children: ReactNode }) {
  return <span className={`badge ${tone === 'rose' ? '' : `badge-${tone}`}`}>{children}</span>;
}

export function Notice({ tone = 'gold', icon, children }: { tone?: 'gold' | 'sage' | 'rose' | 'danger'; icon?: ReactNode; children: ReactNode }) {
  return (
    <div className={`notice ${tone === 'gold' ? '' : `notice-${tone}`}`}>
      {icon}
      <div>{children}</div>
    </div>
  );
}

export function ProgressBar({ value, max = 100, label, tone = 'rose' }: { value: number; max?: number; label: string; tone?: 'rose' | 'sage' }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className={`progress ${tone === 'sage' ? 'progress-sage' : ''}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-valuetext={`${pct}%`}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Tile({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className="tile">
      <div className="tile-value">{value}</div>
      <div className="tile-label">{label}</div>
    </div>
  );
}

/* ───────────────────────── Form controls ───────────────────────── */

export function Switch({ label, description, checked, onChange }: { label: string; description?: string; checked: boolean; onChange: (v: boolean) => void }) {
  const id = useId();
  return (
    <div className="switch-row">
      <div className="text">
        <strong id={`${id}-l`}>{label}</strong>
        {description && (
          <span className="small muted" id={`${id}-d`}>
            {description}
          </span>
        )}
      </div>
      <button
        type="button"
        role="switch"
        className="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-l`}
        aria-describedby={description ? `${id}-d` : undefined}
        onClick={() => onChange(!checked)}
      />
    </div>
  );
}

export function Segmented<T extends string>({
  legend,
  name,
  value,
  options,
  onChange,
  hint,
}: {
  legend: string;
  name: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  hint?: ReactNode;
}) {
  return (
    <fieldset className="field">
      <legend>{legend}</legend>
      <div className="segmented">
        {options.map((o) => (
          <label key={o.value}>
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
      {hint && <div className="hint">{hint}</div>}
    </fieldset>
  );
}

export function Field({ label, hint, error, children, htmlFor }: { label: string; hint?: string; error?: string; children: ReactNode; htmlFor: string }) {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && <span className="hint">{hint}</span>}
      {error && (
        <span className="field-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

/* ───────────────────────── Dialogs ───────────────────────── */

/**
 * Accessible modal built on the native <dialog> element (focus is trapped
 * and Escape closes it). Used for every confirmation.
 */
export function Modal({ open, onClose, title, children, actions, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; actions: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className={`modal ${wide ? 'modal-wide' : ''}`} aria-labelledby={titleId} onClose={onClose} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      {open && (
        <>
          <div className="modal-body">
            <h2 id={titleId}>{title}</h2>
            {children}
          </div>
          <div className="modal-actions">{actions}</div>
        </>
      )}
    </dialog>
  );
}

/**
 * Confirmation before anything permanent. `requireText` asks you to type a
 * word for the most destructive actions so they cannot happen by accident.
 */
export function ConfirmDialog({
  open,
  title,
  body,
  details,
  confirmLabel,
  cancelLabel = 'Keep it',
  tone = 'danger',
  requireText,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body: ReactNode;
  details?: string[];
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  requireText?: string;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const inputId = useId();
  useEffect(() => {
    if (!open) setTyped('');
  }, [open]);
  const blocked = !!requireText && typed.trim().toLowerCase() !== requireText.toLowerCase();
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      actions={
        <>
          <Button variant="secondary" onClick={onCancel} autoFocus>
            {cancelLabel}
          </Button>
          <Button
            variant={tone}
            disabled={blocked || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="stack-sm">
        <div>{body}</div>
        {details && details.length > 0 && (
          <ul className="feature-list small">
            {details.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        )}
        {requireText && (
          <Field label={`Type “${requireText}” to confirm`} htmlFor={inputId}>
            <input id={inputId} className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </Field>
        )}
      </div>
    </Modal>
  );
}

/* ───────────────────────── Simple form fields ───────────────────────── */

type Opt = { value: string; label: string };

export function TextInput({
  label,
  value,
  onChange,
  type = 'text',
  required,
  hint,
  error,
  placeholder,
  min,
  max,
  step,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: 'text' | 'number' | 'date' | 'time' | 'url' | 'email';
  required?: boolean;
  hint?: string;
  error?: string;
  placeholder?: string;
  min?: number | string;
  max?: number | string;
  step?: number;
  autoFocus?: boolean;
}) {
  const id = useId();
  return (
    <Field label={required ? `${label} (required)` : label} hint={hint} error={error} htmlFor={id}>
      <input
        id={id}
        className="input"
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-required={required || undefined}
        inputMode={type === 'number' ? 'decimal' : undefined}
        placeholder={placeholder}
        min={min}
        max={max}
        step={step}
        autoFocus={autoFocus}
      />
    </Field>
  );
}

export function SelectInput({
  label,
  value,
  onChange,
  options,
  emptyLabel,
  required,
  hint,
  error,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: (Opt | { group: string; options: Opt[] })[];
  /** Shows a first "none" option with this text. */
  emptyLabel?: string;
  required?: boolean;
  hint?: string;
  error?: string;
}) {
  const id = useId();
  return (
    <Field label={required ? `${label} (required)` : label} hint={hint} error={error} htmlFor={id}>
      <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={error ? true : undefined} aria-required={required || undefined}>
        {emptyLabel !== undefined && <option value="">{emptyLabel}</option>}
        {options.map((o) =>
          'group' in o ? (
            <optgroup key={o.group} label={o.group}>
              {o.options.map((x) => (
                <option key={x.value} value={x.value}>
                  {x.label}
                </option>
              ))}
            </optgroup>
          ) : (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ),
        )}
      </select>
    </Field>
  );
}

export function TextArea({ label, value, onChange, rows = 4, hint, required, error }: { label: string; value: string; onChange: (v: string) => void; rows?: number; hint?: string; required?: boolean; error?: string }) {
  const id = useId();
  return (
    <Field label={required ? `${label} (required)` : label} hint={hint} error={error} htmlFor={id}>
      <textarea id={id} className="input" rows={rows} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={error ? true : undefined} />
    </Field>
  );
}
