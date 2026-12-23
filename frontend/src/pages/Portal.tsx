import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { Activity, Bell, BookOpen, CalendarDays, ClipboardCheck, GraduationCap, LogOut, Menu, MessageCircle, Moon, Shield, Sun, Users, X } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { useAuth } from '../app/AuthProvider';
import { apiFetch } from '../lib/api';
import { auth } from '../lib/firebaseAuth';
import { firebaseConfigured } from '../lib/firebaseApp';
import { useRealtimeSchoolData } from '../hooks/useRealtimeSchoolData';
import type { Exam, Role } from '../types/models';

const ChatDrawer = lazy(() => import('../components/ChatDrawer').then(module => ({ default: module.ChatDrawer })));
const ParentDashboard = lazy(() => import('../features/dashboard/ParentDashboard').then(module => ({ default: module.ParentDashboard })));
const StaffWorkspace = lazy(() => import('../features/dashboard/StaffWorkspace').then(module => ({ default: module.StaffWorkspace })));
const CommunicationPage = lazy(() => import('../features/communications/CommunicationPage').then(module => ({ default: module.CommunicationPage })));

type Health = { status: string; checks: Record<string, string> };
const nav: Record<Role, Array<{label:string;path:string;icon:typeof BookOpen}>> = {
  parent: [{label:'Overview',path:'dashboard',icon:BookOpen},{label:'Attendance',path:'attendance',icon:CalendarDays},{label:'Marks',path:'marks',icon:GraduationCap},{label:'Exams',path:'exams',icon:ClipboardCheck},{label:'Announcements',path:'announcements',icon:Bell},{label:'Messages',path:'messages',icon:MessageCircle},{label:'My profile',path:'profile',icon:Users}],
  teacher: [{label:'Overview',path:'dashboard',icon:BookOpen},{label:'My classes',path:'classes',icon:Users},{label:'Attendance',path:'attendance',icon:CalendarDays},{label:'Enter marks',path:'marks',icon:GraduationCap},{label:'Exam schedule',path:'exams',icon:ClipboardCheck},{label:'Announcements',path:'announcements',icon:Bell},{label:'Messages',path:'messages',icon:MessageCircle},{label:'My profile',path:'profile',icon:Users}],
  admin: [{label:'Overview',path:'dashboard',icon:BookOpen},{label:'Students',path:'students',icon:Users},{label:'Classes',path:'classes',icon:BookOpen},{label:'Teachers',path:'teachers',icon:GraduationCap},{label:'Parents',path:'parents',icon:Users},{label:'Exams',path:'exams',icon:ClipboardCheck},{label:'Announcements',path:'announcements',icon:Bell},{label:'Notifications',path:'notifications',icon:Bell},{label:'Knowledge base',path:'knowledge',icon:Shield},{label:'AI analytics',path:'ai-analytics',icon:Activity},{label:'Audit logs',path:'audit-logs',icon:Shield},{label:'My profile',path:'profile',icon:Users}],
};

export function Portal({ role }: { role: Role }) {
  const { user, signOut } = useAuth(); const location = useLocation();
  const reduceMotion = useReducedMotion() ?? false;
  const [chat, setChat] = useState(false); const [health, setHealth] = useState<Health|null>(null); const [healthError,setHealthError]=useState(''); const [exams,setExams]=useState<Exam[]>([]);
  const [notificationsOpen,setNotificationsOpen]=useState(false);const [mobileNav,setMobileNav]=useState(false);
  const mobileMenuButton = useRef<HTMLButtonElement|null>(null);
  const mobileWasOpen = useRef(false);
  const live=useRealtimeSchoolData(role);
  const themeInitial=()=>localStorage.getItem('parentconnect-theme')|| (window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');
  const [theme,setTheme]=useState(themeInitial);
  useEffect(()=>{document.documentElement.classList.toggle('dark',theme==='dark');localStorage.setItem('parentconnect-theme',theme);},[theme]);
  useEffect(()=>{let alive=true;const check=()=>apiFetch('/health').then(async response=>{if(!response.ok)throw new Error('Backend health check failed');const value=await response.json();if(alive){setHealth(value);setHealthError('');}}).catch(error=>{if(alive){setHealth(null);setHealthError(error instanceof Error?error.message:'Backend unavailable');}});void check();const timer=window.setInterval(check,30000);return()=>{alive=false;clearInterval(timer);};},[]);
  useEffect(()=>{
    if(!mobileNav){if(mobileWasOpen.current)mobileMenuButton.current?.focus();mobileWasOpen.current=false;return;}
    mobileWasOpen.current=true;
    const sidebar=document.querySelector<HTMLElement>('.sidebar.mobile-open');
    const focusable=()=>Array.from(sidebar?.querySelectorAll<HTMLElement>('a[href],button:not([disabled])')||[]);
    focusable()[0]?.focus();
    const handleKeyDown=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){event.preventDefault();setMobileNav(false);return;}
      if(event.key!=='Tab')return;
      const items=focusable();if(!items.length)return;
      const first=items[0];const last=items[items.length-1];
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
    };
    document.addEventListener('keydown',handleKeyDown);
    return()=>document.removeEventListener('keydown',handleKeyDown);
  },[mobileNav]);
  useEffect(()=>{if(role!=='parent')return;let alive=true;apiFetch('/exams').then(async response=>{if(!response.ok)throw new Error();const records=await response.json();if(alive)setExams(records);}).catch(()=>{if(alive)setExams([]);});return()=>{alive=false;};},[role]);
  const firstName=user?.displayName?.split(' ')[0]||user?.email?.split('@')[0]||'there';
  const section=location.pathname.split('/').filter(Boolean)[1]||'dashboard';
  const title=useMemo(()=>nav[role].find(item=>item.path===section)?.label||'Overview',[role,section]);
  const notificationAnchor = useRef<HTMLDivElement|null>(null);
  useEffect(()=>{document.title=`${title} | ParentConnect AI`;},[title]);
  useEffect(()=>{
    if(!notificationsOpen)return;
    const onKeyDown=(event:KeyboardEvent)=>{if(event.key==='Escape')setNotificationsOpen(false);};
    const onPointerDown=(event:MouseEvent)=>{if(notificationAnchor.current&&!notificationAnchor.current.contains(event.target as Node))setNotificationsOpen(false);};
    document.addEventListener('keydown',onKeyDown);
    document.addEventListener('mousedown',onPointerDown);
    return()=>{document.removeEventListener('keydown',onKeyDown);document.removeEventListener('mousedown',onPointerDown);};
  },[notificationsOpen]);
  const unread=live.notifications.filter(item=>!item.read).length;
  const markRead=async(id:string)=>{try{await apiFetch(`/notifications/${id}/read`,{method:'PATCH'});}catch{/* the listener keeps the current state and a later retry is possible */}};
  if(!location.pathname.startsWith(`/${role}/`))return <Navigate to={`/${role}/dashboard`} replace/>;
  const parentExtra=role==='parent'&&['attendance','marks','announcements','exams'].includes(section);
  return <div className="app-shell">
    <a href="#main-content" className="skip-link sr-only">Skip to main content</a>
    <aside id="portal-navigation" role={mobileNav?'dialog':undefined} aria-modal={mobileNav?true:undefined} aria-label="Main navigation" className={`sidebar ${mobileNav?'mobile-open':''}`}><div className="sidebar-brand"><div className="brand-mark small" aria-hidden="true"><GraduationCap size={18}/></div><span>ParentConnect<span className="brand-ai"> AI</span></span><button type="button" className="mobile-close icon-button" onClick={()=>setMobileNav(false)} aria-label="Close navigation"><X size={18} aria-hidden="true"/></button></div><div className="school-pill"><span className="school-dot" aria-hidden="true"/>{user?.displayName||user?.email||'School workspace'}</div><nav aria-label="Primary">{nav[role].map(item=><Link key={item.path} to={`/${role}/${item.path}`} onClick={()=>setMobileNav(false)} aria-current={section===item.path?'page':undefined} className={`nav-item ${section===item.path?'active':''}`}><item.icon size={17} aria-hidden="true"/>{item.label}{item.path==='announcements'&&live.announcements.length>0&&<span className="nav-count">{live.announcements.length}</span>}</Link>)}</nav><div className="sidebar-bottom"><HealthIndicators health={health} apiError={healthError} firebaseOk={Boolean(auth?.currentUser)} configured={firebaseConfigured}/><button type="button" className="nav-item" onClick={()=>setTheme(theme==='dark'?'light':'dark')}>{theme==='dark'?<Sun size={17} aria-hidden="true"/>:<Moon size={17} aria-hidden="true"/>} {theme==='dark'?'Light mode':'Dark mode'}</button><button type="button" className="nav-item" onClick={()=>void signOut()}><LogOut size={17} aria-hidden="true"/> Sign out</button></div></aside>
    {mobileNav&&<button type="button" className="mobile-scrim" onClick={()=>setMobileNav(false)} aria-label="Close navigation"/>}
    <main id="main-content" tabIndex={-1} className="main-area"><header className="topbar"><div className="topbar-left"><button type="button" ref={mobileMenuButton} className="mobile-menu icon-button" aria-label="Open navigation" aria-expanded={mobileNav} aria-controls="portal-navigation" onClick={()=>setMobileNav(true)}><Menu size={18} aria-hidden="true"/></button><span className="breadcrumb">{role==='parent'?'Family portal':role==='teacher'?'Teacher workspace':'School administration'} <span aria-hidden="true">›</span> {title}</span></div><div className="top-actions"><span className="date-chip">{new Date().toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'})}</span><div className="notification-anchor" ref={notificationAnchor}><button type="button" className="icon-button" aria-label={`Notifications, ${unread} unread`} aria-expanded={notificationsOpen} aria-controls="notifications-popover" aria-haspopup="true" onClick={()=>setNotificationsOpen(open=>!open)}><Bell size={18} aria-hidden="true"/>{unread>0&&<i aria-hidden="true"/>}</button>{notificationsOpen&&<div id="notifications-popover" role="region" aria-label="Notifications" className="notification-popover"><div className="popover-heading"><b>Notifications</b><span>{unread} unread</span></div>{live.notifications.length?live.notifications.slice(0,8).map(item=><button type="button" className={`notification-item ${item.read?'read':''}`} key={item.id} onClick={()=>void markRead(item.id)}><b>{item.title}</b><span>{item.body}</span><small>{item.read?'Read':'Mark as read'}</small></button>):<p className="empty-inline">No notifications yet.</p>}</div>}</div><Link to={`/${role}/profile`} className="avatar" aria-label="Open profile">{firstName.slice(0,1).toUpperCase()}</Link></div></header>
      <motion.section className="page-content" initial={reduceMotion?false:{opacity:0,y:7}} animate={{opacity:1,y:0}} transition={reduceMotion?{duration:0}:{duration:.25}}><div className="welcome-row"><div><p className="eyebrow">{role==='parent'?'YOUR SCHOOL DAY':role==='teacher'?'TEACHING WORKSPACE':'SCHOOL OVERVIEW'}</p><h1>{section==='dashboard'?`Good day, ${firstName}`:title} <span aria-hidden="true">✦</span></h1><p className="muted">{role==='parent'?'Your family’s school information, in one place.':role==='teacher'?'Manage your classes and keep families informed.':'Live records and tools for your school community.'}</p></div><button type="button" className="outline-button" onClick={()=>setChat(true)}><MessageCircle size={16} aria-hidden="true"/> Ask AI</button></div>
        {section==='profile'?<ProfilePanel/>:section==='messages'&&role!=='admin'?<Suspense fallback={<div className="panel" role="status">Loading messages…</div>}><CommunicationPage role={role}/></Suspense>:parentExtra?<ParentSection section={section} students={live.students} attendance={live.attendance} marks={live.marks} announcements={live.announcements} exams={exams} loading={live.loading} error={live.error}/>:
          role==='parent'?<><section className="hero-card"><div className="hero-orb orb-one" aria-hidden="true"/><div className="hero-orb orb-two" aria-hidden="true"/><div className="hero-copy"><span className="hero-tag"><span aria-hidden="true">✦</span> YOUR SCHOOL ASSISTANT</span><h2>Questions about<br/>the school day?</h2><p>Get a grounded answer about schedules, fees, holidays, and school information.</p><button type="button" className="hero-button" onClick={()=>setChat(true)}>Ask ParentConnect <MessageCircle size={16} aria-hidden="true"/></button></div><div className="hero-decoration" aria-hidden="true"><div className="glass-note">Connected to approved<br/><b>school information</b></div><div className="hero-circle"><MessageCircle size={48}/></div></div></section><div className="section-heading"><div><h2>Your overview</h2><p className="muted">Updates are synced from your school.</p></div></div><Suspense fallback={<div className="panel" role="status">Loading your dashboard…</div>}><ParentDashboard students={live.students} attendance={live.attendance} marks={live.marks} announcements={live.announcements} exams={exams} loading={live.loading} error={live.error} unreadCount={unread}/></Suspense></>:
          <Suspense fallback={<div className="panel" role="status">Loading your workspace…</div>}><StaffWorkspace role={role} path={location.pathname} students={live.students} attendance={live.attendance} marks={live.marks} announcements={live.announcements} loading={live.loading} error={live.error}/></Suspense>}
        <footer className="page-footer"><span>ParentConnect AI</span><span>School data is visible according to your account permissions.</span></footer>
      </motion.section>
    </main>{chat&&<Suspense fallback={<div className="drawer-backdrop"><aside className="chat-drawer" role="status" aria-label="ParentConnect AI assistant">Loading the assistant…</aside></div>}><ChatDrawer onClose={()=>setChat(false)} aiAvailable={health?.checks.gemini==='connected'&&health?.checks.firestore==='connected'}/></Suspense>}
  </div>;
}

function ParentSection({section,students,attendance,marks,announcements,exams,loading,error}: {section:string;students:import('../types/models').Student[];attendance:import('../types/models').Attendance[];marks:import('../types/models').Mark[];announcements:import('../types/models').Announcement[];exams:Exam[];loading:boolean;error:string|null}) {
  if(section==='announcements')return <section className="panel"><div className="panel-heading"><div><h2>School announcements</h2><p>Live updates shared with your family</p></div></div>{announcements.length?announcements.map(item=><article className="announcement-row" key={item.id}><span className={`priority-dot ${item.priority}`} aria-hidden="true"/><span className="sr-only">{item.priority} priority</span><div><b>{item.title}</b><p>{item.content}</p><small>{item.category}</small></div></article>):<div className="empty-inline">No announcements for your account.</div>}</section>;
  if(section==='exams')return <section className="panel"><div className="panel-heading"><div><h2>Upcoming exams</h2><p>Schedule provided by your school</p></div></div>{exams.length?exams.map(exam=><article className="list-row" key={exam.id}><div className="list-icon lavender" aria-hidden="true"><CalendarDays size={17}/></div><div className="list-body"><b>{exam.subject} · {exam.title}</b><span>{exam.room||'Room not specified'}</span></div><time>{new Date(exam.startsAt).toLocaleString()}</time></article>):<div className="empty-inline">No exam schedules have been published.</div>}</section>;
  return <Suspense fallback={<div className="panel" role="status">Loading student records…</div>}><ParentDashboard students={students} attendance={attendance} marks={marks} announcements={announcements} exams={exams} loading={loading} error={error} view={section}/></Suspense>;
}

function HealthIndicators({health,apiError,firebaseOk,configured}:{health:Health|null;apiError:string;firebaseOk:boolean;configured:boolean}){return <div className="health-list"><div className="connection"><i className={`status-dot ${health?.checks.backend==='online'?'online':''}`}/>Backend {health?.checks.backend|| (apiError?'unavailable':'checking')}</div><div className="connection"><i className={`status-dot ${firebaseOk?'online':''}`}/>Firebase Auth {configured?(firebaseOk?'connected':'signed out'):'setup required'}</div><div className="connection"><i className={`status-dot ${health?.checks.firestore==='connected'?'online':''}`}/>Firestore {health?.checks.firestore|| (apiError?'unavailable':'checking')}</div><div className="connection"><i className={`status-dot ${health?.checks.gemini==='connected'?'online':''}`}/>Gemini {health?.checks.gemini|| (apiError?'unavailable':'checking')}</div></div>}

function ProfilePanel(){
  const [profile,setProfile]=useState<{uid:string;role:string;school_id:string;email?:string;student_ids:string[];class_ids:string[]}|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{let alive=true;apiFetch('/me').then(async response=>{if(!response.ok)throw new Error('Could not load your verified profile');const value=await response.json();if(alive)setProfile(value);}).catch(value=>{if(alive)setError(value instanceof Error?value.message:'Could not load your profile');});return()=>{alive=false;};},[]);
  return <section className="panel"><div className="panel-heading"><div><h2>Account profile</h2><p>Identity and access details verified by your school</p></div><Shield size={19}/></div>{error?<div className="notice error-notice">{error}</div>:!profile?<div className="empty-inline">Loading verified profile…</div>:<dl className="profile-details"><div><dt>Email</dt><dd>{profile.email||'Not provided'}</dd></div><div><dt>Role</dt><dd>{profile.role}</dd></div><div><dt>School ID</dt><dd>{profile.school_id}</dd></div>{profile.student_ids.length>0&&<div><dt>Linked student records</dt><dd>{profile.student_ids.length}</dd></div>}{profile.class_ids.length>0&&<div><dt>Assigned classes</dt><dd>{profile.class_ids.join(', ')}</dd></div>}</dl>}</section>;
}
