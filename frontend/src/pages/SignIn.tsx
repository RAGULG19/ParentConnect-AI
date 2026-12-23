import { FormEvent, useEffect, useState } from 'react';
import { MessagesSquare, Sparkles } from 'lucide-react';
import { useAuth } from '../app/AuthProvider';
import { firebaseConfigured } from '../lib/firebaseApp';

export function SignIn() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = 'Sign in | ParentConnect AI';
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await signIn(email, password);
    } catch {
      setError('Could not sign in. Check your details and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="signin-page">
      <section className="signin-card" aria-labelledby="signin-heading">
        <div className="brand-mark" aria-hidden="true"><MessagesSquare size={22} /></div>
        <p className="eyebrow">SCHOOL, CONNECTED</p>
        <h1 id="signin-heading">A closer connection<br />starts here.</h1>
        <p className="muted">A calmer place for school updates, student progress, and answers.</p>
        {!firebaseConfigured && (
          <p className="notice error-notice" role="alert">
            Firebase web configuration is required. Copy frontend/.env.example to frontend/.env.local and fill the Firebase project values.
          </p>
        )}
        <form onSubmit={submit} className="signin-form">
          <label htmlFor="signin-email">
            Email
            <input id="signin-email" autoComplete="email" type="email" value={email} onChange={e => setEmail(e.target.value)} required />
          </label>
          <label htmlFor="signin-password">
            Password
            <input id="signin-password" autoComplete="current-password" type="password" value={password} onChange={e => setPassword(e.target.value)} required />
          </label>
          {error && <p className="error-text" role="alert">{error}</p>}
          <button type="submit" className="primary-button" disabled={busy || !firebaseConfigured}>
            {busy ? 'Signing in…' : 'Sign in'} <Sparkles size={16} aria-hidden="true" />
          </button>
        </form>
        <p className="fine-print">Need access? Ask your school administrator to invite you.</p>
      </section>
    </main>
  );
}
