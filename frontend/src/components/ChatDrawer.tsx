import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowUp, AudioLines, Bot, Check, ChevronDown, Copy, Globe2, History, MessageCircle, Mic, Plus, RefreshCw, Sparkles, Square, Trash2, X } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { apiFetch } from '../lib/api';

type Message = { id?: string; role: 'assistant' | 'user'; text: string; sourceIds?: string[] };
type Source = { id: string; title: string };
type Conversation = { id: string; title: string; updatedAt?: string };
type RecognitionApi = EventTarget & { lang: string; onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null; start(): void; stop(): void };
type RecognitionConstructor = new () => RecognitionApi;

export function ChatDrawer({ onClose, aiAvailable }: { onClose: () => void; aiAvailable: boolean }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState('');
  const [sources, setSources] = useState<Source[]>([]);
  const [busy, setBusy] = useState(false);
  const [locale, setLocale] = useState<'en' | 'ta'>(() => (localStorage.getItem('parentconnect-locale') as 'en' | 'ta') || 'en');
  const [error, setError] = useState('');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationId, setConversationId] = useState<string>(() => crypto.randomUUID());
  const reduceMotion = useReducedMotion() ?? false;
  const [showHistory, setShowHistory] = useState(false);
  const [listening, setListening] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<RecognitionApi | null>(null);

  useEffect(() => { localStorage.setItem('parentconnect-locale', locale); }, [locale]);
  useEffect(() => { if (!aiAvailable) setError('AI Assistant is temporarily unavailable.'); }, [aiAvailable]);
  useEffect(() => { void loadConversations(); }, []);
  useEffect(() => {
    const container = scrollRef.current;
    if (container) {
      if (typeof container.scrollTo === 'function') {
        container.scrollTo({ top: container.scrollHeight, behavior: reduceMotion ? 'auto' : 'smooth' });
      } else {
        container.scrollTop = container.scrollHeight;
      }
    }
  }, [messages, reduceMotion]);
  useEffect(() => () => { abortRef.current?.abort(); recognitionRef.current?.stop(); }, []);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const closeButton = drawerRef.current?.querySelector<HTMLElement>('button[aria-label="Close assistant"]');
    closeButton?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !drawerRef.current) return;
      const items = Array.from(drawerRef.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),select:not([disabled]),textarea:not([disabled]),input:not([disabled])'));
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previousFocus?.focus();
    };
  }, [onClose]);

  async function loadConversations() {
    try {
      const response = await apiFetch('/assistant/conversations');
      if (response.ok) setConversations(await response.json());
    } catch { /* Retrying is possible after reconnect. */ }
  }

  function newConversation() {
    if (busy) return;
    setConversationId(crypto.randomUUID());
    setMessages([]);
    setSources([]);
    setQuestion('');
    setError('');
    setShowHistory(false);
  }

  async function selectConversation(item: Conversation) {
    setBusy(true);
    setError('');
    try {
      const response = await apiFetch(`/assistant/conversations/${item.id}/messages`);
      if (!response.ok) throw new Error('Could not open this conversation');
      const rows = await response.json();
      setConversationId(item.id);
      setMessages(rows.map((row: { id: string; role: 'user' | 'assistant'; content: string; sourceIds?: string[] }) => ({
        id: row.id, role: row.role, text: row.content, sourceIds: row.sourceIds || [],
      })));
      setSources([]);
      setShowHistory(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not open conversation');
    } finally {
      setBusy(false);
    }
  }

  async function removeConversation() {
    if (!messages.length || busy || !window.confirm('Delete this conversation? This cannot be undone.')) return;
    try {
      const response = await apiFetch(`/assistant/conversations/${conversationId}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('Could not delete conversation');
      setConversations(rows => rows.filter(row => row.id !== conversationId));
      newConversation();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not delete conversation');
    }
  }

  async function renameConversation() {
    const existing = conversations.find(item => item.id === conversationId);
    const title = window.prompt('Conversation name', existing?.title || messages.find(item => item.role === 'user')?.text.slice(0, 70));
    if (!title?.trim()) return;
    try {
      const response = await apiFetch(`/assistant/conversations/${conversationId}`, {
        method: 'PATCH', body: JSON.stringify({ title: title.trim() }),
      });
      if (!response.ok) throw new Error('Could not rename conversation');
      await loadConversations();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not rename conversation');
    }
  }

  async function send(text = question) {
    const clean = text.trim();
    if (!clean || busy) return;
    if (!aiAvailable) {
      setError('AI Assistant is temporarily unavailable.');
      return;
    }
    setQuestion('');
    setError('');
    setSources([]);
    setBusy(true);
    setMessages(prev => [...prev, { role: 'user', text: clean }, { role: 'assistant', text: '' }]);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const response = await apiFetch('/assistant/chat', {
        method: 'POST',
        body: JSON.stringify({ question: clean, conversation_id: conversationId, locale }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.detail || 'Could not connect to the assistant.');
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true }).replaceAll('\r\n', '\n');
        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';
        for (const frame of frames) {
          const eventName = frame.match(/^event: (.+)$/m)?.[1];
          const dataLine = frame.split('\n').find(line => line.startsWith('data: '));
          if (!dataLine) continue;
          let data: { sources?: Source[]; text?: string; message?: string };
          try {
            data = JSON.parse(dataLine.slice(6));
          } catch {
            continue;
          }
          if (eventName === 'sources' && data.sources) {
            const nextSources = data.sources;
            setSources(nextSources);
            setMessages(prev => prev.map((item, index) => index === prev.length - 1
              ? { ...item, sourceIds: nextSources.map(source => source.id) }
              : item));
          }
          if (eventName === 'token' && data.text) {
            const tokenText = data.text;
            setMessages(prev => prev.map((item, index) => index === prev.length - 1
              ? { ...item, text: item.text + tokenText }
              : item));
          }
          if (eventName === 'error') {
            setError(data.message || 'AI Assistant is temporarily unavailable.');
            setMessages(prev => prev[prev.length - 1]?.role === 'assistant' && !prev[prev.length - 1].text
              ? prev.slice(0, -1)
              : prev);
          }
        }
      }
    } catch (reason) {
      if (!(reason instanceof DOMException && reason.name === 'AbortError')) {
        setError(reason instanceof Error ? reason.message : 'The assistant is unavailable.');
        setMessages(prev => prev[prev.length - 1]?.role === 'assistant' && !prev[prev.length - 1].text
          ? prev.slice(0, -1)
          : prev);
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
      void loadConversations();
    }
  }

  function stop() { abortRef.current?.abort(); }

  async function retry() {
    const lastQuestion = [...messages].reverse().find(message => message.role === 'user')?.text;
    if (!lastQuestion || busy) return;
    setMessages(current => (current[current.length - 1]?.role === 'assistant' ? current.slice(0, -1) : current));
    await send(lastQuestion);
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      setError('Clipboard access is unavailable in this browser.');
    }
  }

  function voiceInput() {
    const scope = window as Window & { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
    const SpeechRecognition = scope.SpeechRecognition || scope.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError('Voice input is not available in this browser.');
      return;
    }
    setError('');
    const recognition = new SpeechRecognition();
    recognition.lang = locale === 'ta' ? 'ta-IN' : 'en-IN';
    recognition.onresult = event => setQuestion(event.results[0][0].transcript);
    recognition.onend = () => setListening(false);
    recognition.onerror = () => {
      setListening(false);
      setError('Microphone input could not be started. Check browser permission.');
    };
    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  }

  const prompts = locale === 'ta'
    ? ['என் குழந்தையின் வருகையைக் காட்டு', 'அடுத்த தேர்வுகள் எப்போது?', 'சமீபத்திய அறிவிப்புகள்']
    : ['Show my child’s attendance', 'When are the upcoming exams?', 'Latest school announcements', 'What are the school fees?'];

  return (
    <AnimatePresence>
      <motion.div
        className="drawer-backdrop"
        initial={reduceMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={reduceMotion ? { opacity: 1 } : { opacity: 0 }}
        transition={reduceMotion ? { duration: 0 } : { duration: 0.2 }}
        onMouseDown={event => event.target === event.currentTarget && onClose()}
      >
        <motion.aside
          ref={drawerRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="chat-drawer-title"
          className="chat-drawer"
          initial={reduceMotion ? false : { x: 430 }}
          animate={{ x: 0 }}
          exit={reduceMotion ? { x: 0 } : { x: 430 }}
          transition={reduceMotion ? { duration: 0 } : { type: 'spring', damping: 28, stiffness: 280 }}
        >
          <header className="chat-header">
            <div className="chat-avatar" aria-hidden="true"><Bot size={20} /></div>
            <div className="chat-title">
              <h2 id="chat-drawer-title">ParentConnect AI</h2>
              <span>
                <i className={`status-dot ${aiAvailable ? 'online' : ''}`} aria-hidden="true" />
                {aiAvailable ? 'School assistant ready' : 'AI service needs configuration'}
              </span>
            </div>
            <label className="locale-control" title="Response language">
              <Globe2 size={14} aria-hidden="true" />
              <select aria-label="Assistant language" value={locale} onChange={event => setLocale(event.target.value as 'en' | 'ta')}>
                <option value="en">EN</option>
                <option value="ta">தமிழ்</option>
              </select>
              <ChevronDown size={12} aria-hidden="true" />
            </label>
            <button type="button" className="icon-button" onClick={() => setShowHistory(value => !value)} aria-label="Conversation history" aria-expanded={showHistory}>
              <History size={17} aria-hidden="true" />
            </button>
            <button type="button" className="icon-button" onClick={onClose} aria-label="Close assistant">
              <X size={19} aria-hidden="true" />
            </button>
          </header>
          {showHistory && (
            <div className="conversation-history" role="region" aria-label="Conversation history">
              <div className="history-top">
                <b>Conversations</b>
                <button type="button" className="text-button" onClick={newConversation}><Plus size={14} aria-hidden="true" /> New</button>
              </div>
              {conversations.length ? conversations.map(item => (
                <button type="button" className={`history-row ${conversationId === item.id ? 'selected' : ''}`} key={item.id} onClick={() => void selectConversation(item)}>
                  <span>{item.title || 'School question'}</span>
                  <small>{item.updatedAt ? new Date(item.updatedAt).toLocaleDateString() : ''}</small>
                </button>
              )) : <p className="empty-inline">Your saved chats will appear here.</p>}
            </div>
          )}
          <div className="chat-toolbar">
            {messages.length > 0 && (
              <>
                <button type="button" onClick={() => void renameConversation()}>Rename</button>
                <button type="button" onClick={() => void removeConversation()}><Trash2 size={13} aria-hidden="true" /> Delete chat</button>
              </>
            )}
            <button type="button" className="new-chat-action" onClick={newConversation}><Plus size={13} aria-hidden="true" /> New chat</button>
          </div>
          <div className="chat-messages" ref={scrollRef} role="log" aria-live="polite" aria-label="Assistant messages">
            {messages.length === 0 ? (
              <div className="chat-welcome">
                <div className="welcome-spark" aria-hidden="true"><Sparkles size={20} /></div>
                <p className="eyebrow">YOUR SCHOOL, IN THE KNOW</p>
                <h3>How can I help<br />you today?</h3>
                <p className="muted">Ask about attendance, marks, exams, notices, or approved school policies.</p>
                <div className="prompt-chips">
                  {prompts.map(chip => (
                    <button type="button" key={chip} lang={locale} onClick={() => void send(chip)}>
                      {chip}<ArrowUp size={13} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {messages.map((message, index) => (
                  <div className={`message-row ${message.role}`} key={message.id || index}>
                    {message.role === 'assistant' && <div className="message-avatar" aria-hidden="true"><Sparkles size={13} /></div>}
                    <div className="message-bubble" lang={message.role === 'assistant' ? locale : undefined}>
                      {message.role === 'assistant' ? (
                        message.text ? <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.text}</ReactMarkdown>
                          : busy && index === messages.length - 1 ? <span className="typing" role="status" aria-label="Assistant is typing"><i /><i /><i /></span> : null
                      ) : message.text}
                      {message.role === 'assistant' && message.text && (
                        <button type="button" className="copy-response" onClick={() => void copy(message.text)} aria-label="Copy response">
                          <Copy size={12} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                {sources.length > 0 && (
                  <div className="sources-list">
                    <span><Check size={12} aria-hidden="true" /> SCHOOL SOURCES</span>
                    {sources.map(source => <small key={source.id}>{source.title}</small>)}
                  </div>
                )}
              </>
            )}
            {error && (
              <p className="error-text chat-error" role="alert">
                {error}
                {messages.some(item => item.role === 'user') && (
                  <button type="button" className="text-button" onClick={() => void retry()}><RefreshCw size={13} aria-hidden="true" /> Retry</button>
                )}
              </p>
            )}
          </div>
          <form className="chat-composer" onSubmit={event => { event.preventDefault(); void send(); }}>
            <textarea
              value={question}
              onChange={event => setQuestion(event.target.value)}
              onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send(); } }}
              placeholder={locale === 'ta' ? 'உங்கள் கேள்வியைக் கேளுங்கள்…' : 'Ask a question…'}
              rows={2}
              aria-label="Ask ParentConnect AI"
            />
            <div className="composer-tools">
              <span><AudioLines size={14} aria-hidden="true" />{listening ? 'Listening…' : 'Grounded in school records'}</span>
              <div>
                <button
                  type="button"
                  className={`icon-button ${listening ? 'listening' : ''}`}
                  onClick={listening ? () => recognitionRef.current?.stop() : voiceInput}
                  aria-label={listening ? 'Stop voice input' : 'Speak'}
                  aria-pressed={listening}
                >
                  <Mic size={17} aria-hidden="true" />
                </button>
                {busy ? (
                  <button type="button" className="stop-button" onClick={stop} aria-label="Stop generation">
                    <Square size={13} aria-hidden="true" />
                  </button>
                ) : (
                  <button type="submit" className="send-button" disabled={!question.trim()} aria-label="Send question">
                    <ArrowUp size={17} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </form>
          <footer className="chat-footer">
            <MessageCircle size={12} aria-hidden="true" /> AI answers use approved school records. Confirm important details with school staff.
          </footer>
        </motion.aside>
      </motion.div>
    </AnimatePresence>
  );
}
