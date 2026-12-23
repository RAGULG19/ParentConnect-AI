import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

const mocks = vi.hoisted(() => ({ auth: vi.fn() }));

vi.mock('./AuthProvider', () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: mocks.auth,
}));
vi.mock('../pages/Portal', () => ({ Portal: ({ role }: { role: string }) => <div>{role} portal content</div> }));
vi.mock('../pages/SignIn', () => ({ SignIn: () => <div>Sign in form</div> }));

describe('role router', () => {
  beforeEach(() => { window.history.pushState({}, '', '/'); });
  afterEach(cleanup);

  it('shows a loading state while authentication resolves', () => {
    mocks.auth.mockReturnValue({ user: null, role: null, loading: true });
    render(<App />);
    expect(screen.getByText(/Loading your secure portal/)).toBeInTheDocument();
  });

  it('shows sign in when no user is authenticated', () => {
    mocks.auth.mockReturnValue({ user: null, role: null, loading: false });
    render(<App />);
    expect(screen.getByText('Sign in form')).toBeInTheDocument();
  });

  it('redirects users away from a portal their role cannot access', async () => {
    window.history.pushState({}, '', '/admin/dashboard');
    mocks.auth.mockReturnValue({ user: { uid: 'teacher-1' }, role: 'teacher', loading: false });
    render(<App />);
    expect(await screen.findByText('Access not available')).toBeInTheDocument();
  });

  it('renders the portal that matches the authenticated role', async () => {
    window.history.pushState({}, '', '/parent/dashboard');
    mocks.auth.mockReturnValue({ user: { uid: 'parent-1' }, role: 'parent', loading: false });
    render(<App />);
    expect(await screen.findByText('parent portal content')).toBeInTheDocument();
  });
});
