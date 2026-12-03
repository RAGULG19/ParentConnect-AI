import { FormEvent, useState } from 'react';
import { MessagesSquare, Sparkles } from 'lucide-react';
import { useAuth } from '../app/AuthProvider';
import { firebaseConfigured } from '../lib/firebase';

export function SignIn() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) { event.preventDefault(); setBusy(true); setError(''); try { await signIn(email, password); } catch { setError('Could not sign in. Check your details and try again.'); } finally { setBusy(false); } }
  return <main className="signin-page"><section className="signin-card">
    <div className="brand-mark"><MessagesSquare size={22} /></div><p className="eyebrow">SCHOOL, CONNECTED</p><h1>A closer connection<br />starts here.</h1><p className="muted">A calmer place for school updates, student progress, and answers.</p>
    {!firebaseConfigured&&<p className="notice error-notice">Firebase web configuration is required. Copy frontend/.env.example to frontend/.env.local and fill the Firebase project values.</p>}
    <form onSubmit={submit} className="signin-form"><label>Email<input autoComplete="email" type="email" value={email} onChange={e => setEmail(e.target.value)} required /></label><label>Password<input autoComplete="current-password" type="password" value={password} onChange={e => setPassword(e.target.value)} required /></label>{error && <p className="error-text">{error}</p>}<button className="primary-button" disabled={busy||!firebaseConfigured}>{busy ? 'Signing in…' : 'Sign in'} <Sparkles size={16} /></button></form>
    <p className="fine-print">Need access? Ask your school administrator to invite you.</p>
  </section></main>;
}
