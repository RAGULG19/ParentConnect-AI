import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { Portal } from './Portal';
import { apiFetch } from '../lib/api';

vi.mock('../app/AuthProvider', () => ({
  useAuth: () => ({ user: { displayName: 'Ari Admin', email: 'admin@example.test' }, signOut: vi.fn() }),
}));
vi.mock('../hooks/useRealtimeSchoolData', () => ({
  useRealtimeSchoolData: () => ({ students: [], attendance: [], marks: [], announcements: [], notifications: [], loading: false, error: null }),
}));
vi.mock('../lib/api', () => ({ apiFetch: vi.fn() }));
vi.mock('../lib/firebaseAuth', () => ({ auth: { currentUser: null } }));
vi.mock('../lib/firebaseApp', () => ({ firebaseConfigured: false }));
vi.mock('../features/dashboard/StaffWorkspace', () => ({ StaffWorkspace: () => <div>Admin workspace</div> }));

describe('portal navigation accessibility', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockReturnValue({ matches: false, addListener: vi.fn(), removeListener: vi.fn() }),
    });
    vi.mocked(apiFetch).mockResolvedValue({
      ok: true,
      json: async () => ({ status: 'degraded', checks: { backend: 'online', firestore: 'unavailable', gemini: 'unconfigured' } }),
    } as Response);
    window.history.pushState({}, '', '/admin/dashboard');
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('opens a keyboard-operable navigation dialog and restores focus when it closes', () => {
    render(<MemoryRouter initialEntries={['/admin/dashboard']}><Portal role="admin"/></MemoryRouter>);

    const openButton = screen.getByRole('button', { name: 'Open navigation' });
    fireEvent.click(openButton);
    const dialog = screen.getByRole('dialog', { name: 'Main navigation' });
    const closeButton = within(dialog).getByRole('button', { name: 'Close navigation' });
    expect(closeButton).toHaveFocus();

    within(dialog).getByRole('button', { name: 'Sign out' }).focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(closeButton).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Main navigation' })).not.toBeInTheDocument();
    expect(openButton).toHaveFocus();
  });

  it('provides messaging navigation to parents and teachers only', () => {
    const { unmount } = render(<MemoryRouter initialEntries={['/parent/dashboard']}><Portal role="parent"/></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Messages' })).toHaveAttribute('href', '/parent/messages');
    unmount();

    const teacher = render(<MemoryRouter initialEntries={['/teacher/dashboard']}><Portal role="teacher"/></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Messages' })).toHaveAttribute('href', '/teacher/messages');
    teacher.unmount();

    render(<MemoryRouter initialEntries={['/admin/dashboard']}><Portal role="admin"/></MemoryRouter>);
    expect(screen.queryByRole('link', { name: 'Messages' })).not.toBeInTheDocument();
  });
});
