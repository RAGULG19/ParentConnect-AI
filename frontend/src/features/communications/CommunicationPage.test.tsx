import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommunicationPage } from './CommunicationPage';
import { apiFetch } from '../../lib/api';

vi.mock('../../app/AuthProvider', () => ({
  useAuth: () => ({ user: { uid: 'parent-a' } }),
}));
vi.mock('../../lib/api', () => ({ apiFetch: vi.fn() }));

const contact = {
  thread_id: 'thread-a', student_id: 'student-a', student_name: 'Asha Kumar', class_id: 'grade-6-a',
  contact_user_id: 'teacher-a', contact_name: 'Leela Teacher', contact_role: 'teacher',
};

describe('parent and teacher messaging', () => {
  beforeEach(() => vi.mocked(apiFetch).mockReset());
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('loads an eligible contact and sends a message through the protected API', async () => {
    let indexCalls = 0;
    vi.mocked(apiFetch).mockImplementation(async (path, init) => {
      if (path === '/communications' && init?.method === undefined) {
        indexCalls += 1;
        return { ok: true, json: async () => ({ contacts: [contact], conversations: indexCalls > 1 ? [{ ...contact, updated_at: '2026-12-04T08:00:00Z' }] : [] }) } as Response;
      }
      if (path === '/communications/thread-a/messages' && init?.method === undefined) {
        return { ok: true, json: async () => [] } as Response;
      }
      if (path === '/communications/thread-a/messages' && init?.method === 'POST') {
        return { ok: true, json: async () => ({ id: 'message-a', sender_uid: 'parent-a', body: 'Could you share the reading pages?', created_at: '2026-12-04T08:00:00Z' }) } as Response;
      }
      return { ok: false, json: async () => ({ detail: 'Unexpected request' }) } as Response;
    });

    render(<CommunicationPage role="parent"/>);
    fireEvent.click(await screen.findByRole('button', { name: /Asha Kumar — Leela Teacher/ }));
    const composer = await screen.findByLabelText('Message');
    fireEvent.change(composer, { target: { value: 'Could you share the reading pages?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));

    expect(await screen.findByText('Could you share the reading pages?')).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith('/communications/thread-a/messages', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ student_id: 'student-a', contact_user_id: 'teacher-a', body: 'Could you share the reading pages?' }),
    }));
  });

  it('shows a recoverable error if authorized contacts cannot be loaded', async () => {
    vi.mocked(apiFetch)
      .mockResolvedValueOnce({ ok: false } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ contacts: [], conversations: [] }) } as Response);
    render(<CommunicationPage role="teacher"/>);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load school contacts.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No linked parents are available for your assigned students.')).toBeInTheDocument();
  });
});
