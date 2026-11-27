import { ReactNode, useEffect } from 'react';
import { ApiError } from '../lib/api';

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="card">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {hint ? <div className="stat-hint">{hint}</div> : null}
    </div>
  );
}

export function Toggle({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <span
      role="switch"
      aria-checked={on}
      aria-label={label}
      aria-disabled={disabled}
      tabIndex={0}
      className={`toggle ${on ? 'on' : ''}`}
      onClick={() => !disabled && onChange(!on)}
      onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && !disabled && onChange(!on)}
    />
  );
}

export function Badge({ children, tone }: { children: ReactNode; tone?: 'violet' | 'green' | 'red' | 'amber' }) {
  return <span className={`badge ${tone ? `badge-${tone}` : ''}`}>{children}</span>;
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof ApiError ? `${error.message} (${error.code})` : error instanceof Error ? error.message : String(error);
  return <div className="error-box">{msg}</div>;
}

export function Drawer({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  if (!open) return null;
  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true">
        {children}
      </aside>
    </>
  );
}

export function PageHead({ title, sub, actions }: { title: string; sub?: string; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub ? <div className="page-sub">{sub}</div> : null}
      </div>
      {actions ? <div className="row">{actions}</div> : null}
    </div>
  );
}

export function Loading() {
  return <div className="empty">Loading…</div>;
}

export function BarChart({ data }: { data: { label: string; value: number; display: string }[] }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  if (!data.length) return <div className="empty">No data yet</div>;
  return (
    <div className="bars" role="img" aria-label="Daily chart">
      {data.map((d) => (
        <div key={d.label} className="bar" style={{ height: `${(d.value / max) * 100}%` }} data-label={`${d.label}: ${d.display}`} />
      ))}
    </div>
  );
}
