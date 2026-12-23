import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './AuthProvider';
import { SignIn } from '../pages/SignIn';

type Role = 'parent' | 'teacher' | 'admin';
const Portal = lazy(() => import('../pages/Portal').then(module => ({ default: module.Portal })));

function PortalScreen({ role }: { role: Role }) {
  return <Suspense fallback={<div className="center-screen" role="status">Loading your school workspace…</div>}><Portal role={role} /></Suspense>;
}

function RoleRouter() {
  const { user, role, loading } = useAuth();
  if (loading) return <div className="center-screen">Loading your secure portal…</div>;
  if (!user) return <SignIn />;
  if (!role) return <main className="center-screen"><section className="signin-card"><h1>School role required</h1><p className="muted">Your account is signed in but does not have an active school role. Contact your school administrator.</p></section></main>;
  const home = `/${role}/dashboard`;
  return <Routes>
    <Route path="/" element={<Navigate to={home} replace />} />
    <Route path="/parent/*" element={role === 'parent' ? <PortalScreen role="parent" /> : <Navigate to="/unauthorized" replace />} />
    <Route path="/teacher/*" element={role === 'teacher' ? <PortalScreen role="teacher" /> : <Navigate to="/unauthorized" replace />} />
    <Route path="/admin/*" element={role === 'admin' ? <PortalScreen role="admin" /> : <Navigate to="/unauthorized" replace />} />
    <Route path="/unauthorized" element={<main className="center-screen"><section className="signin-card"><h1>Access not available</h1><p className="muted">Your account does not have permission to view that area.</p><a className="primary-button" href={home}>Go to your dashboard</a></section></main>} />
    <Route path="*" element={<Navigate to={home} replace />} />
  </Routes>;
}

export function App() { return <BrowserRouter><AuthProvider><RoleRouter /></AuthProvider></BrowserRouter>; }
