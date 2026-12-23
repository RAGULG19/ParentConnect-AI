import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignIn } from './SignIn';

const authMocks = vi.hoisted(() => ({ signIn: vi.fn() }));

vi.mock('../app/AuthProvider', () => ({ useAuth: () => ({ signIn: authMocks.signIn }) }));
vi.mock('../lib/firebaseApp', () => ({ firebaseConfigured: true }));

describe('sign-in form', () => {
  beforeEach(() => authMocks.signIn.mockReset());
  afterEach(cleanup);

  it('passes the entered email and password to the auth provider', async () => {
    authMocks.signIn.mockResolvedValue(undefined);
    render(<SignIn/>);
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'parent@example.test' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'fictional-password' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => expect(authMocks.signIn).toHaveBeenCalledWith('parent@example.test', 'fictional-password'));
  });

});
