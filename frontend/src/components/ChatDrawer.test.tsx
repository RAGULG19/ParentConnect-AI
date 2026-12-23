import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatDrawer } from './ChatDrawer';
import { apiFetch } from '../lib/api';

vi.mock('../lib/api', () => ({ apiFetch: vi.fn(async () => new Response('[]', { status: 200 })) }));

describe('AI chat drawer', () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('shows a recoverable unavailable state and can close', () => {
    const close = vi.fn();
    render(<ChatDrawer onClose={close} aiAvailable={false} />);
    expect(screen.getByText('AI Assistant is temporarily unavailable.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close assistant' }));
    expect(close).toHaveBeenCalledOnce();
  });

  it('asks before deleting a saved conversation', async () => {
    vi.mocked(apiFetch).mockImplementation(async path => {
      if (path === '/assistant/conversations') {
        return new Response(JSON.stringify([{ id: 'conversation-1', title: 'Child attendance' }]), { status: 200 });
      }
      if (path === '/assistant/conversations/conversation-1/messages') {
        return new Response(JSON.stringify([{ id: 'message-1', role: 'user', content: 'Show attendance' }]), { status: 200 });
      }
      return new Response('[]', { status: 200 });
    });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<ChatDrawer onClose={vi.fn()} aiAvailable />);

    fireEvent.click(screen.getByRole('button', { name: 'Conversation history' }));
    fireEvent.click(await screen.findByRole('button', { name: /Child attendance/ }));
    expect(await screen.findByText('Show attendance')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete chat' }));

    expect(confirm).toHaveBeenCalledWith('Delete this conversation? This cannot be undone.');
    expect(apiFetch).not.toHaveBeenCalledWith('/assistant/conversations/conversation-1', expect.objectContaining({ method: 'DELETE' }));

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Delete chat' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/assistant/conversations/conversation-1', expect.objectContaining({ method: 'DELETE' })));
  });

  it('acts as an accessible dialog, closes on Escape, and switches to Tamil prompts', () => {
    const close = vi.fn();
    render(<ChatDrawer onClose={close} aiAvailable />);
    expect(screen.getByRole('dialog', { name: 'ParentConnect AI' })).toHaveAttribute('aria-modal', 'true');

    fireEvent.change(screen.getByLabelText('Assistant language'), { target: { value: 'ta' } });
    expect(screen.getByRole('button', { name: /என் குழந்தையின் வருகையைக் காட்டு/ })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(close).toHaveBeenCalledOnce();
  });
});
