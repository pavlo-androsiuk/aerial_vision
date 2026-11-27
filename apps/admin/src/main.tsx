import { StrictMode, createContext, useContext } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import './styles.css';
import { loadFonts } from './fonts';
import { api, logout, session } from './lib/api';
import type { Me } from './lib/types';
import { LoginPage } from './pages/Login';
import { DashboardPage } from './pages/Dashboard';
import { UsersPage } from './pages/Users';
import { PlansPage } from './pages/Plans';
import { ProvidersPage } from './pages/Providers';
import { VoicesPage } from './pages/Voices';
import { QualityLabPage } from './pages/QualityLab';
import { UsagePage } from './pages/Usage';
import { ErrorsPage } from './pages/Errors';
import { AuditPage } from './pages/Audit';
import { BackgroundsPage } from './pages/Backgrounds';
import { CaptionStylesPage } from './pages/CaptionStyles';

loadFonts();

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 15_000 } } });

const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext)!;
export const useIsSuper = () => useMe().role === 'SUPER_ADMIN';

const NAV: { to: string; label: string; section?: string }[] = [
  { to: '/', label: 'Dashboard', section: 'Overview' },
  { to: '/usage', label: 'Usage & costs' },
  { to: '/users', label: 'Users', section: 'Accounts' },
  { to: '/plans', label: 'Plans & limits' },
  { to: '/providers', label: 'TTS providers', section: 'Voice engine' },
  { to: '/voices', label: 'Voices' },
  { to: '/quality', label: 'Quality lab' },
  { to: '/backgrounds', label: 'Backgrounds', section: 'Content' },
  { to: '/caption-styles', label: 'Caption styles' },
  { to: '/errors', label: 'Errors', section: 'Operations' },
  { to: '/audit', label: 'Audit log' },
];

function Shell() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: () => api<Me>('/me'), enabled: !!session.get() });
  if (!session.get()) return <Navigate to="/login" replace />;
  if (me.isLoading) return <div className="empty">Loading…</div>;
  if (me.error || !me.data) return <Navigate to="/login" replace />;
  if (me.data.role === 'USER') {
    return (
      <div className="login-wrap">
        <div className="card login-card">
          <h1>Access denied</h1>
          <p className="muted">Your account ({me.data.email}) has no administrator role.</p>
          <button className="btn" onClick={async () => { await logout(); qc.clear(); navigate('/login'); }}>Sign out</button>
        </div>
      </div>
    );
  }
  return (
    <MeContext.Provider value={me.data}>
      <div className="shell">
        <nav className="sidebar" aria-label="Main">
          <div className="brand">VOX <span>STUDIO</span> AI</div>
          {NAV.map((n) => (
            <div key={n.to}>
              {n.section ? <div className="nav-section">{n.section}</div> : null}
              <NavLink to={n.to} end={n.to === '/'} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                {n.label}
              </NavLink>
            </div>
          ))}
          <div className="sidebar-footer">
            <div>{me.data.email}</div>
            <div className="row" style={{ justifyContent: 'space-between', marginTop: 6 }}>
              <span className="badge badge-violet">{me.data.role}</span>
              <button className="btn btn-sm" onClick={async () => { await logout(); qc.clear(); navigate('/login'); }}>Sign out</button>
            </div>
          </div>
        </nav>
        <main className="main">
          <Outlet />
        </main>
      </div>
    </MeContext.Provider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route element={<Shell />}>
            <Route index element={<DashboardPage />} />
            <Route path="usage" element={<UsagePage />} />
            <Route path="users" element={<UsersPage />} />
            <Route path="plans" element={<PlansPage />} />
            <Route path="providers" element={<ProvidersPage />} />
            <Route path="voices" element={<VoicesPage />} />
            <Route path="quality" element={<QualityLabPage />} />
            <Route path="backgrounds" element={<BackgroundsPage />} />
            <Route path="caption-styles" element={<CaptionStylesPage />} />
            <Route path="errors" element={<ErrorsPage />} />
            <Route path="audit" element={<AuditPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
