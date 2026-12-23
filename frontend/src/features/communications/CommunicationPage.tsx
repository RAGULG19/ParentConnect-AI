import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { MessageCircle, RefreshCw, Send, UserRound } from 'lucide-react';
import { useAuth } from '../../app/AuthProvider';
import { apiFetch } from '../../lib/api';

type Role = 'parent' | 'teacher';
type Contact = {
  thread_id: string;
  student_id: string;
  student_name: string;
  class_id: string;
  contact_user_id: string;
  contact_name: string;
  contact_role: Role;
};
type Conversation = Contact & { updated_at?: string; last_sender_id?: string };
type Message = { id: string; sender_uid: string; body: string; created_at?: string };
type IndexResponse = { contacts: Contact[]; conversations: Conversation[] };

function messageTime(value?: string) {
  if (!value) return '';
  const timestamp = new Date(value);
  return Number.isNaN(timestamp.getTime()) ? '' : timestamp.toLocaleString();
}

export function CommunicationPage({ role }: { role: Role }) {
  const { user } = useAuth();
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedThread, setSelectedThread] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState('');
  const [messagesRetry, setMessagesRetry] = useState(0);
  const [sending, setSending] = useState(false);
  const [retry, setRetry] = useState(0);

  const loadIndex = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const response = await apiFetch('/communications');
      if (!response.ok) throw new Error('Could not load school contacts.');
      const result = await response.json() as IndexResponse;
      setContacts(result.contacts || []);
      setConversations(result.conversations || []);
      setSelectedThread(current => (result.contacts || []).some(contact => contact.thread_id === current)
        ? current
        : result.conversations?.[0]?.thread_id || result.contacts?.[0]?.thread_id || '');
    } catch (reason) {
      setLoadError(reason instanceof Error ? reason.message : 'Could not load school contacts.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadIndex(); }, [loadIndex, retry]);

  const selected = useMemo(() => contacts.find(contact => contact.thread_id === selectedThread), [contacts, selectedThread]);

  useEffect(() => {
    if (!selectedThread) {
      setMessages([]);
      setMessagesError('');
      return;
    }
    let alive = true;
    setMessages([]);
    setMessagesError('');
    setMessagesLoading(true);
    apiFetch(`/communications/${encodeURIComponent(selectedThread)}/messages`)
      .then(async response => {
        if (!response.ok) throw new Error('Could not load this conversation. Refresh contacts and try again.');
        const result = await response.json() as Message[];
        if (alive) setMessages(result);
      })
      .catch(reason => { if (alive) setMessagesError(reason instanceof Error ? reason.message : 'Could not load this conversation.'); })
      .finally(() => { if (alive) setMessagesLoading(false); });
    return () => { alive = false; };
  }, [selectedThread, messagesRetry]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !draft.trim() || sending || messagesLoading || messagesError) return;
    setSending(true);
    setMessagesError('');
    try {
      const response = await apiFetch(`/communications/${encodeURIComponent(selected.thread_id)}/messages`, {
        method: 'POST',
        body: JSON.stringify({ student_id: selected.student_id, contact_user_id: selected.contact_user_id, body: draft.trim() }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((result as { detail?: string }).detail || 'Could not send your message.');
      setMessages(current => [...current, result as Message]);
      setDraft('');
      await loadIndex();
    } catch (reason) {
      setMessagesError(reason instanceof Error ? reason.message : 'Could not send your message.');
    } finally {
      setSending(false);
    }
  }

  return <div className="content-grid communication-layout">
    <section className="panel communication-contacts">
      <div className="panel-heading"><div><h2>School contacts</h2><p>Messages stay between a parent and the assigned teacher.</p></div><button type="button" className="icon-button" aria-label="Refresh school contacts" onClick={() => setRetry(value => value + 1)}><RefreshCw size={16} aria-hidden="true"/></button></div>
      {loading ? <p role="status">Loading school contacts…</p> : loadError ? <><div className="notice error-notice" role="alert">{loadError}</div><button type="button" className="outline-button" onClick={() => setRetry(value => value + 1)}>Try again</button></> : contacts.length ? <div className="communication-contact-list">{contacts.map(contact => {
        const conversation = conversations.find(item => item.thread_id === contact.thread_id);
        const label = `${contact.student_name} — ${contact.contact_name}`;
        return <button type="button" key={contact.thread_id} className={`communication-contact ${selectedThread === contact.thread_id ? 'active' : ''}`} aria-pressed={selectedThread === contact.thread_id} onClick={() => setSelectedThread(contact.thread_id)}>
          <span className="communication-contact-icon" aria-hidden="true"><UserRound size={17}/></span><span className="communication-contact-copy"><b>{label}</b><small>{contact.contact_role === 'teacher' ? 'Teacher' : 'Parent'} · {contact.class_id}</small><small>{conversation?.updated_at ? `Last message ${messageTime(conversation.updated_at)}` : 'Start a conversation'}</small></span>
        </button>;
      })}</div> : <div className="empty-inline">{role === 'parent' ? 'No active assigned teachers are available for your linked students.' : 'No linked parents are available for your assigned students.'}</div>}
    </section>
    <section className="panel communication-thread">
      <div className="panel-heading"><div><h2>{selected ? selected.contact_name : 'Messages'}</h2><p>{selected ? `${selected.student_name} · ${selected.class_id}` : 'Choose a school contact to begin.'}</p></div><div className="form-actions"><button type="button" className="icon-button" aria-label="Refresh conversation" disabled={!selectedThread || messagesLoading} onClick={() => setMessagesRetry(value => value + 1)}><RefreshCw size={16} aria-hidden="true"/></button><MessageCircle size={19} aria-hidden="true"/></div></div>
      {messagesError && <div className="notice error-notice" role="alert">{messagesError}</div>}
      {messagesLoading ? <div className="communication-message-list" role="status">Loading conversation…</div> : selected ? <div className="communication-message-list" role="log" aria-label={`Conversation with ${selected.contact_name}`} aria-live="polite">
        {messages.length ? messages.map(message => <article key={message.id} className={`communication-message ${message.sender_uid === user?.uid ? 'own' : ''}`}>
          <b>{message.sender_uid === user?.uid ? 'You' : selected.contact_name}</b><p>{message.body}</p><time>{messageTime(message.created_at)}</time>
        </article>) : !messagesError && <div className="empty-inline">No messages yet. Send a note to start the conversation.</div>}
      </div> : <div className="communication-message-list"><div className="empty-inline">Select an eligible school contact to view or start a conversation.</div></div>}
      <form className="communication-compose" onSubmit={send}>
        <label className="form-field">Message<textarea value={draft} onChange={event => setDraft(event.target.value)} maxLength={5000} rows={3} required disabled={!selected || loading || messagesLoading || Boolean(messagesError) || sending} placeholder="Write a message to your school contact"/></label>
        <div className="form-actions"><small>{draft.length}/5000</small><button type="submit" className="primary-button" disabled={!selected || !draft.trim() || loading || messagesLoading || Boolean(messagesError) || sending}><Send size={15} aria-hidden="true"/>{sending ? 'Sending…' : 'Send message'}</button></div>
      </form>
    </section>
  </div>;
}
