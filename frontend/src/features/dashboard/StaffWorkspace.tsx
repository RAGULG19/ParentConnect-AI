import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Activity, AlertCircle, Bell, BookOpen, Megaphone, Pencil, Plus, Save, Users } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { Announcement, Attendance, Exam, Mark, Student } from '../../types/models';
import { AdminListControls, useAdminList } from './AdminListControls';

type Props = { role: 'teacher' | 'admin'; path: string; students: Student[]; attendance: Attendance[]; marks: Mark[]; announcements: Announcement[]; loading?: boolean; error?: string | null };
type Analytics = { students: number; users: Record<string, number>; announcements: number; aiQueries: number; attendanceRate: number | null; attendanceSampleSize: number; isSampled: boolean };

async function readErrorDetail(response: Response, fallback: string): Promise<string> {
  const body = await response.json().catch(() => ({}));
  return typeof body?.detail === 'string' && body.detail ? body.detail : fallback;
}

export function StaffWorkspace({ role, path, students, attendance, marks, announcements, loading = false, error = null }: Props) {
  if (role === 'teacher') return <TeacherWorkspace path={path} students={students} attendance={attendance} marks={marks} announcements={announcements} loading={loading} error={error}/>;
  return <AdminWorkspace path={path} students={students} announcements={announcements} loading={loading} error={error}/>;
}

function TeacherWorkspace({ path, students, attendance, marks, announcements, loading = false, error = null }: Omit<Props, 'role'> & { path: string }) {
  if (path.endsWith('/classes')) return <TeacherClasses students={students}/>;
  if (path.endsWith('/attendance')) return <AttendanceEditor students={students}/>;
  if (path.endsWith('/marks')) return <MarksEditor students={students} marks={marks}/>;
  if (path.endsWith('/exams')) return <ExamManager students={students}/>;
  if (path.endsWith('/announcements')) return <AnnouncementManager announcements={announcements} role="teacher"/>;
  if (loading) return <div className="dashboard-grid" role="status" aria-label="Loading workspace"><div className="skeleton-card"/><div className="skeleton-card"/><div className="skeleton-card"/></div>;
  const present = attendance.filter(item => item.status === 'present').length;
  return <div className="dashboard-view">{error && <Notice text={error}/>}<div className="metric-grid"><Metric label="Assigned students" value={students.length}/><Metric label="Attendance records" value={attendance.length}/><Metric label="Present in records" value={present}/><Metric label="Marks entered" value={marks.length}/></div><section className="panel"><div className="panel-heading"><div><h2>Your assigned students</h2><p>Student records linked to your staff account</p></div></div>{students.length ? <div className="table-wrap"><table><thead><tr><th scope="col">Student</th><th scope="col">Admission</th><th scope="col">Class</th><th scope="col">Status</th></tr></thead><tbody>{students.map(student=><tr key={student.id}><td>{student.name}</td><td>{student.admissionNumber}</td><td>{student.classId} {student.section}</td><td><span className="grade-pill">{student.status}</span></td></tr>)}</tbody></table></div> : <Empty text="No students are assigned to your account yet."/>}</section></div>;
}

type SchoolClass = { id: string; name: string; grade: string; section?: string; active?: boolean };

function TeacherClasses({ students }: { students: Student[] }) {
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    apiFetch('/classes')
      .then(async response => {
        if (!response.ok) throw new Error('Could not load your assigned classes.');
        const data: SchoolClass[] = await response.json();
        if (alive) setClasses(data.filter(item => item.active !== false));
      })
      .catch(reason => {
        if (alive) setError(reason instanceof Error ? reason.message : 'Could not load your assigned classes.');
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [retry]);

  if (loading) return <section className="panel" aria-live="polite"><p>Loading assigned classes…</p></section>;
  if (error) return <section className="panel"><div className="notice error-notice" role="alert">{error}</div><button className="outline-button" onClick={() => setRetry(value => value + 1)}>Try again</button></section>;
  if (!classes.length) return <section className="panel"><h2>My classes</h2><Empty text="No active classes are assigned to your account."/></section>;

  return <div className="dashboard-view">
    <div className="metric-grid">{classes.map(item => {
      const count = students.filter(student => student.classId === item.id).length;
      return <article className="metric-card" key={item.id}>
        <div className="metric-icon lavender" aria-hidden="true"><BookOpen size={18}/></div>
        <span>{item.grade || 'Assigned class'}</span><strong>{item.name}</strong>
        <small>{item.section ? `Section ${item.section} · ` : ''}{count} {count === 1 ? 'student' : 'students'}</small>
      </article>;
    })}</div>
    {classes.map(item => {
      const roster = students.filter(student => student.classId === item.id);
      return <section className="panel" key={item.id}>
        <div className="panel-heading"><div><h2>{item.name}</h2><p>{item.grade}{item.section ? ` · Section ${item.section}` : ''} · {roster.length} assigned students</p></div><Users size={19} aria-hidden="true"/></div>
        {roster.length ? <div className="table-wrap"><table><thead><tr><th scope="col">Student</th><th scope="col">Admission</th><th scope="col">Status</th></tr></thead><tbody>{roster.map(student => <tr key={student.id}><td>{student.name}</td><td>{student.admissionNumber}</td><td><span className="grade-pill">{student.status}</span></td></tr>)}</tbody></table></div> : <Empty text="No students are currently listed in this class."/>}
      </section>;
    })}
  </div>;
}

function localDateInputValue(value = new Date()) {
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const date = String(value.getDate()).padStart(2, '0');
  return `${value.getFullYear()}-${month}-${date}`;
}

function AttendanceEditor({ students }: { students: Student[] }) {
  const [day, setDay] = useState(localDateInputValue);
  const [statuses, setStatuses] = useState<Record<string, 'present' | 'absent' | 'leave'>>({});
  const [loadingRecords, setLoadingRecords] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let alive = true;
    setLoadingRecords(true);
    setLoadError('');
    setStatuses({});
    const params = new URLSearchParams({ from_date: day, to_date: day, limit: '500' });
    apiFetch(`/attendance?${params.toString()}`)
      .then(async response => {
        if (!response.ok) throw new Error('Could not load attendance for this date.');
        const records = await response.json() as Array<{ studentId: string; status: 'present' | 'absent' | 'leave'; subject?: string | null }>;
        if (alive) setStatuses(Object.fromEntries(records.filter(record => !record.subject).map(record => [record.studentId, record.status])));
      })
      .catch(reason => { if (alive) setLoadError(reason instanceof Error ? reason.message : 'Could not load attendance for this date.'); })
      .finally(() => { if (alive) setLoadingRecords(false); });
    return () => { alive = false; };
  }, [day, retry]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!students.length || loadingRecords || loadError) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await apiFetch('/attendance', { method: 'POST', body: JSON.stringify(students.map(student => ({ student_id: student.id, date: day, status: statuses[student.id] || 'present' }))) });
      if (!response.ok) throw new Error(await readErrorDetail(response, 'Could not save attendance'));
      setMessage('Attendance saved. Parent dashboards update live.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not save attendance');
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel"><div className="panel-heading"><div><h2>Attendance register</h2><p>Record or update attendance for your assigned students</p></div></div><form onSubmit={save}><label className="form-field narrow">Attendance date<input type="date" value={day} onChange={event => { setDay(event.target.value); setMessage(''); }} required/></label>
    {loadingRecords ? <p role="status">Loading saved attendance…</p> : loadError ? <><div className="notice error-notice" role="alert">{loadError}</div><button type="button" className="outline-button" onClick={() => setRetry(value => value + 1)}>Try again</button></> : students.length ? <div className="table-wrap"><table><thead><tr><th scope="col">Student</th><th scope="col">Class</th><th scope="col">Status</th></tr></thead><tbody>{students.map(student => <tr key={student.id}><td>{student.name}</td><td>{student.classId} {student.section}</td><td><select aria-label={`Attendance status for ${student.name}`} className="compact-select" value={statuses[student.id] || 'present'} onChange={event => setStatuses(current => ({ ...current, [student.id]: event.target.value as 'present' | 'absent' | 'leave' }))}><option value="present">Present</option><option value="absent">Absent</option><option value="leave">Leave</option></select></td></tr>)}</tbody></table></div> : <Empty text="No assigned students are available to mark."/>}
    {message && <p className="form-feedback" role="status">{message}</p>}<button className="primary-button form-submit" disabled={busy || loadingRecords || Boolean(loadError) || !students.length}><Save size={15}/>{busy ? 'Saving…' : 'Save attendance'}</button></form></section>;
}

function MarksEditor({ students, marks }: { students: Student[]; marks: Mark[] }) {
  const [message,setMessage]=useState(''); const [busy,setBusy]=useState(false); const [editing,setEditing]=useState<Mark|null>(null);
  async function save(event:FormEvent<HTMLFormElement>){event.preventDefault();const form=event.currentTarget;const values=new FormData(form);const marks_obtained=Number(values.get('marks_obtained'));const maximum_marks=Number(values.get('maximum_marks'));if(marks_obtained>maximum_marks){setMessage('Marks obtained cannot exceed the maximum.');return;}setBusy(true);setMessage('');try{const body=JSON.stringify({student_id:values.get('student_id'),exam_id:values.get('exam_id'),subject:values.get('subject'),marks_obtained,maximum_marks,grade:values.get('grade')||null});const response=await apiFetch(editing?`/marks/${editing.id}`:'/marks',{method:editing?'PUT':'POST',body});if(!response.ok)throw new Error(await readErrorDetail(response,`Could not ${editing?'update':'save'} marks`));setEditing(null);form.reset();setMessage(editing?'Result updated and published.':'Result saved and published.');}catch(error){setMessage(error instanceof Error?error.message:'Could not save result');}finally{setBusy(false);}}
  return <div className="content-grid"><section className="panel"><div className="panel-heading"><div><h2>{editing?'Update a result':'Record a result'}</h2><p>Marks are validated by the API and visible to linked families</p></div></div><form key={editing?.id||'new-mark'} className="form-grid" onSubmit={save}><label className="form-field">Student{editing?<><select aria-label="Student" value={editing.studentId} disabled><option value={editing.studentId}>{students.find(student=>student.id===editing.studentId)?.name||editing.studentId}</option></select><input type="hidden" name="student_id" value={editing.studentId}/></>:<select name="student_id" required>{students.map(student=><option key={student.id} value={student.id}>{student.name} · {student.classId}</option>)}</select>}</label><label className="form-field">Exam ID<input name="exam_id" placeholder="e.g. term-2-2026" defaultValue={editing?.examId||''} required/></label><label className="form-field">Subject<input name="subject" defaultValue={editing?.subject||''} required/></label><label className="form-field">Marks obtained<input name="marks_obtained" type="number" min="0" step="0.5" defaultValue={editing?.marksObtained??''} required/></label><label className="form-field">Maximum marks<input name="maximum_marks" type="number" min="0.5" step="0.5" defaultValue={editing?.maximumMarks??''} required/></label><label className="form-field">Grade (optional)<input name="grade" maxLength={10} defaultValue={editing?.grade||''}/></label>{message&&<p className="form-feedback full-row" role="status">{message}</p>}<div className="form-actions full-row"><button disabled={busy||!students.length} className="primary-button form-submit"><Save size={15} aria-hidden="true"/>{busy?'Saving…':editing?'Update marks':'Save marks'}</button>{editing&&<button type="button" className="outline-button" disabled={busy} onClick={()=>{setEditing(null);setMessage('');}}>Cancel edit</button>}</div></form></section><section className="panel"><div className="panel-heading"><div><h2>Recorded marks</h2><p>{marks.length} results for assigned students</p></div></div>{marks.length?<div className="table-wrap"><table><thead><tr><th scope="col">Student</th><th scope="col">Exam</th><th scope="col">Subject</th><th scope="col">Score</th><th scope="col">Grade</th><th scope="col">Action</th></tr></thead><tbody>{marks.map(mark=><tr key={mark.id}><td>{students.find(student=>student.id===mark.studentId)?.name||'Assigned student'}</td><td>{mark.examId}</td><td>{mark.subject}</td><td>{mark.marksObtained} / {mark.maximumMarks}</td><td>{mark.grade||'—'}</td><td><button type="button" className="text-button" onClick={()=>{setEditing(mark);setMessage('');}} aria-label={`Edit result ${mark.subject} for ${students.find(student=>student.id===mark.studentId)?.name||'student'}`}><Pencil size={14} aria-hidden="true"/> Edit</button></td></tr>)}</tbody></table></div>:<Empty text="No marks have been recorded for assigned students."/>}</section></div>;
}

function AnnouncementManager({ announcements, role, canArchive = false }: { announcements: Announcement[]; role: 'teacher' | 'admin'; canArchive?: boolean }) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [classesLoading, setClassesLoading] = useState(true);
  const [classesError, setClassesError] = useState('');

  useEffect(() => {
    let alive = true;
    apiFetch('/classes').then(async response => {
      if (!response.ok) throw new Error('Could not load available classes');
      const values = await response.json();
      if (alive) setClasses(values);
    }).catch(reason => {
      if (alive) setClassesError(reason instanceof Error ? reason.message : 'Could not load available classes');
    }).finally(() => { if (alive) setClassesLoading(false); });
    return () => { alive = false; };
  }, []);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setBusy(true);
    setMessage('');
    try {
      const response = await apiFetch('/announcements', { method: 'POST', body: JSON.stringify({
        title: values.get('title'), content: values.get('content'), category: values.get('category'),
        priority: values.get('priority'), target_audience: ['parent', 'teacher'],
        class_ids: values.getAll('class_ids').map(value => String(value)),
      }) });
      if (!response.ok) throw new Error(await readErrorDetail(response, 'Could not publish'));
      form.reset();
      setMessage('Announcement published and notifications queued.');
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : 'Could not publish');
    } finally {
      setBusy(false);
    }
  }

  return <div className="content-grid"><section className="panel">
    <div className="panel-heading"><div><h2>Publish an announcement</h2><p>Share a school update with families and staff</p></div><Megaphone size={19}/></div>
    <form className="form-grid one-col" onSubmit={create}>
      <label className="form-field">Title<input name="title" maxLength={160} required/></label>
      <label className="form-field">Category<select name="category"><option value="general">General</option><option value="exam">Exams</option><option value="holiday">Holiday</option><option value="event">Event</option><option value="emergency">Emergency</option></select></label>
      <label className="form-field">Priority<select name="priority"><option value="normal">Normal</option><option value="important">Important</option><option value="urgent">Urgent</option></select></label>
      <label className="form-field">Message<textarea name="content" rows={5} maxLength={10000} required/></label>
      <label className="form-field">{role === 'teacher' ? 'Assigned classes' : 'Target classes'}
        <select name="class_ids" multiple required={role === 'teacher'} size={Math.min(Math.max(classes.length, 2), 5)} aria-describedby="announcement-class-help">
          {classes.map(item => <option key={item.id} value={item.id}>{item.name} ({item.id})</option>)}
        </select>
      </label>
      <small id="announcement-class-help">{role === 'teacher' ? 'Choose one or more active classes assigned to you.' : 'Leave unselected to publish to the whole school.'}</small>
      {classesLoading && <p role="status">Loading available classes...</p>}
      {classesError && <p className="notice error-notice" role="alert">{classesError}</p>}
      {message && <p className="form-feedback" role="status">{message}</p>}
      <button className="primary-button form-submit" disabled={busy || (role === 'teacher' && (classesLoading || classes.length === 0))}>{busy ? 'Publishing...' : 'Publish announcement'}</button>
    </form>
  </section><AnnouncementList announcements={announcements} canArchive={canArchive}/></div>;
}

function AdminWorkspace({ path, students, announcements, loading = false, error = null }: Omit<Props, 'role'|'attendance'|'marks'> & { path:string }) {
  const [analytics,setAnalytics]=useState<Analytics|null>(null);const [analyticsError,setAnalyticsError]=useState('');
  useEffect(()=>{
    if(!path.endsWith('/ai-analytics')&&!path.endsWith('/audit-logs')&&!path.endsWith('/dashboard'))return;
    let alive=true;
    setAnalyticsError('');
    apiFetch('/analytics').then(async response=>{
      if(!response.ok)throw new Error('Analytics unavailable');
      const value=await response.json();
      if(alive)setAnalytics(value);
    }).catch(reason=>{
      if(alive)setAnalyticsError(reason instanceof Error?reason.message:'Analytics unavailable');
    });
    return()=>{alive=false;};
  },[path]);
  if(path.endsWith('/announcements'))return <AnnouncementManager announcements={announcements} role="admin" canArchive/>;
  if(path.endsWith('/classes'))return <ClassManager/>;
  if(path.endsWith('/knowledge'))return <KnowledgeManager/>;
  if(path.endsWith('/notifications'))return <NotificationManager/>;
  if(path.endsWith('/exams'))return <ExamManager students={students} canManage/>;
  if(path.endsWith('/students'))return <StudentManager students={students}/>;
  if(path.endsWith('/teachers')||path.endsWith('/parents'))return <AdminAccounts role={path.endsWith('/teachers')?'teacher':'parent'}/>;
  if(path.endsWith('/ai-analytics')||path.endsWith('/audit-logs'))return <div className="dashboard-view">{analyticsError&&<Notice text={analyticsError}/>}<AnalyticsCards data={analytics}/>{path.endsWith('/ai-analytics')?<LogTable kind="ai-queries"/>:<LogTable kind="audit-logs"/>}</div>;
  if(loading)return <div className="dashboard-grid" role="status" aria-label="Loading admin overview"><div className="skeleton-card"/><div className="skeleton-card"/><div className="skeleton-card"/></div>;
  return <div className="dashboard-view">{(error||analyticsError)&&<Notice text={error||analyticsError}/>}<AnalyticsCards data={analytics}/><div className="content-grid"><section className="panel"><div className="panel-heading"><div><h2>Student directory</h2><p>Live records in your school</p></div><Users size={19} aria-hidden="true"/></div><div className="table-wrap"><table><thead><tr><th scope="col">Student</th><th scope="col">Admission</th><th scope="col">Class</th><th scope="col">Status</th></tr></thead><tbody>{students.slice(0,10).map(student=><tr key={student.id}><td>{student.name}</td><td>{student.admissionNumber}</td><td>{student.classId} {student.section}</td><td>{student.status}</td></tr>)}</tbody></table></div>{students.length===0&&<Empty text="No student records found."/>}</section><AnnouncementList announcements={announcements}/></div></div>;
}

function NotificationManager() {
  type Delivery = { id: string; userId: string; title: string; body: string; type: string; read: boolean; createdAt?: string };
  const [rows, setRows] = useState<Delivery[]>([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const list = useAdminList(rows, search, item => `${item.title} ${item.body} ${item.userId} ${item.type} ${item.read ? 'read' : 'unread'}`);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await apiFetch('/notifications?limit=100');
      if (!response.ok) throw new Error('Could not load school notification activity');
      setRows(await response.json());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load school notification activity');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load, retry]);

  return <section className="panel">
    <div className="panel-heading"><div><h2>School notification activity</h2><p>Latest delivery records for this school; read state remains with each recipient.</p></div><Bell size={19}/></div>
    <AdminListControls label="Search notifications" search={search} onSearchChange={setSearch}
      resultCount={list.resultCount} page={list.page} pageCount={list.pageCount} onPageChange={list.setPage}/>
    {loading ? <p role="status">Loading notifications...</p> : error ? <><div className="notice error-notice" role="alert">{error}</div><button className="outline-button" onClick={() => setRetry(value => value + 1)}>Try again</button></> : list.rows.length ?
      <div className="list-stack">{list.rows.map(item => <article className="announcement-row" key={item.id}>
        <span className={`priority-dot ${item.read ? '' : 'important'}`}/>
        <div><b>{item.title}</b><p>{item.body}</p><small>Recipient: {item.userId} · {item.type} · {item.read ? 'Read' : 'Unread'}{item.createdAt ? ` · ${new Date(item.createdAt).toLocaleString()}` : ''}</small></div>
      </article>)}</div> : <Empty text={rows.length ? 'No notifications match this search.' : 'No school notifications have been delivered yet.'}/>}
  </section>;
}

function AnalyticsCards({data}:{data:Analytics|null}){return <>{data?.isSampled&&<div className="notice">Counts are sampled at 2,000 records for this dashboard view.</div>}<div className="metric-grid"><Metric label="Students" value={data?.students}/><Metric label="Teachers" value={data?.users.teacher}/><Metric label="Parents" value={data?.users.parent}/><Metric label="Attendance rate" value={data?.attendanceRate===null||data?.attendanceRate===undefined?'—':`${data.attendanceRate}%`}/><Metric label="Announcements" value={data?.announcements}/><Metric label="AI queries" value={data?.aiQueries}/></div></>}

function dateTimeLocalValue(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function ExamManager({students,canManage=false}:{students:Student[];canManage?:boolean}){
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [exams,setExams]=useState<Exam[]>([]);
  const [editing,setEditing]=useState<Exam|null>(null);
  const [loading,setLoading]=useState(true);
  const [loadError,setLoadError]=useState('');
  const [retry,setRetry]=useState(0);
  const [search,setSearch]=useState('');
  const list=useAdminList(exams,search,exam=>`${exam.title} ${exam.subject} ${exam.room||''} ${(exam.classIds||[]).join(' ')}`);
  const load=useCallback(async()=>{
    setLoading(true);setLoadError('');
    try{const response=await apiFetch('/exams');if(!response.ok)throw new Error('Could not load exam schedules');setExams(await response.json());}
    catch(error){setLoadError(error instanceof Error?error.message:'Could not load exam schedules');}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{void load();},[load,retry]);
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();const form=event.currentTarget;const values=new FormData(form);setBusy(true);setMessage('');
    try{
      const response=await apiFetch(editing?`/exams/${editing.id}`:'/exams',{method:editing?'PATCH':'POST',body:JSON.stringify({title:values.get('title'),subject:values.get('subject'),starts_at:new Date(String(values.get('starts_at'))).toISOString(),room:values.get('room'),syllabus:values.get('syllabus'),class_ids:String(values.get('class_ids')||'').split(',').map(value=>value.trim()).filter(Boolean)})});
      if(!response.ok)throw new Error(await readErrorDetail(response,`Could not ${editing?'update':'publish'} exam`));
      setEditing(null);form.reset();setMessage(editing?'Exam schedule updated.':'Exam schedule published.');await load();
    }catch(error){setMessage(error instanceof Error?error.message:`Could not ${editing?'update':'publish'} exam`);}
    finally{setBusy(false);}
  }
  async function cancel(exam:Exam){
    if(!window.confirm(`Cancel the schedule for "${exam.title}"?`))return;
    setBusy(true);setMessage('');
    try{
      const response=await apiFetch(`/exams/${exam.id}`,{method:'DELETE'});
      if(!response.ok)throw new Error(await readErrorDetail(response,'Could not cancel exam schedule'));
      if(editing?.id===exam.id)setEditing(null);
      setMessage('Exam schedule cancelled.');await load();
    }catch(error){setMessage(error instanceof Error?error.message:'Could not cancel exam schedule');}
    finally{setBusy(false);}
  }
  const classes=[...new Set(students.map(student=>student.classId).filter(Boolean))];
  return <div className="content-grid"><section className="panel"><div className="panel-heading"><div><h2>{editing?'Edit exam schedule':'Publish an exam schedule'}</h2><p>Class-scoped details appear for assigned families and staff</p></div></div><form key={editing?.id||'new-exam'} className="form-grid" onSubmit={save}><label className="form-field">Exam title<input name="title" defaultValue={editing?.title||''} required/></label><label className="form-field">Subject<input name="subject" defaultValue={editing?.subject||''} required/></label><label className="form-field">Date and time<input type="datetime-local" name="starts_at" defaultValue={editing?dateTimeLocalValue(editing.startsAt):''} required/></label><label className="form-field">Room<input name="room" defaultValue={editing?.room||''}/></label><label className="form-field">Class IDs, comma-separated<input name="class_ids" defaultValue={editing?.classIds?.join(', ')||''} placeholder={classes.join(', ')} required={!canManage}/></label><label className="form-field full-row">Syllabus<textarea name="syllabus" rows={4} defaultValue={editing?.syllabus||''}/></label>{message&&<p className="form-feedback full-row" role="status">{message}</p>}<div className="form-actions full-row"><button className="primary-button form-submit" disabled={busy}>{busy?'Saving…':editing?'Save schedule':'Publish schedule'}</button>{editing&&<button type="button" className="outline-button" disabled={busy} onClick={()=>{setEditing(null);setMessage('');}}>Cancel edit</button>}</div></form></section><section className="panel"><div className="panel-heading"><div><h2>Exam schedules</h2><p>Schedules visible to your role and school assignment</p></div></div><AdminListControls label="Search exam schedules" search={search} onSearchChange={setSearch} resultCount={list.resultCount} page={list.page} pageCount={list.pageCount} onPageChange={list.setPage}/>{loading?<p role="status">Loading exam schedules…</p>:loadError?<><div className="notice error-notice" role="alert">{loadError}</div><button className="outline-button" onClick={()=>setRetry(value=>value+1)}>Try again</button></>:list.rows.length?<div className="list-stack">{list.rows.map(exam=><article className="list-row" key={exam.id}><div className="list-icon lavender"><BookOpen size={17}/></div><div className="list-body"><b>{exam.subject} · {exam.title}</b><span>{exam.room||'Room not specified'}{exam.classIds?.length?` · ${exam.classIds.join(', ')}`:''}</span>{exam.syllabus&&<small>{exam.syllabus}</small>}{exam.status==='cancelled'&&<small>Cancelled</small>}</div><time>{new Date(exam.startsAt).toLocaleString()}</time>{canManage&&exam.status!=='cancelled'&&<div className="form-actions"><button className="text-button" disabled={busy} onClick={()=>{setEditing(exam);setMessage('');}} aria-label={`Edit schedule ${exam.title}`}><Pencil size={14}/> Edit</button><button className="text-button" disabled={busy} onClick={()=>void cancel(exam)}>Cancel schedule</button></div>}</article>)}</div>:<Empty text={exams.length ? 'No exam schedules match this search.' : 'No exam schedules have been published.'}/>}</section></div>;
}

function ClassManager() {
  type ClassRow = { id: string; name: string; grade: string; section?: string };
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [editing, setEditing] = useState<ClassRow | null>(null);
  const [message, setMessage] = useState('');
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const list = useAdminList(classes, search, item => `${item.id} ${item.name} ${item.grade} ${item.section || ''}`);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const response = await apiFetch('/classes');
      if (!response.ok) throw new Error('Could not load classes');
      setClasses(await response.json());
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not load classes');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const fields = { name: values.get('name'), grade: values.get('grade'), section: values.get('section') };
    const body = editing ? fields : { ...fields, class_id: values.get('class_id') };
    setBusy(true);
    setMessage('');
    try {
      const response = await apiFetch(editing ? `/classes/${editing.id}` : '/classes', {
        method: editing ? 'PATCH' : 'POST', body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error(await readErrorDetail(response, `Could not ${editing ? 'update' : 'create'} class`));
      setMessage(editing ? 'Class details updated.' : 'Class created. Add students, then invite teachers and parents.');
      if (editing) setEditing(null);
      else form.reset();
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : `Could not ${editing ? 'update' : 'create'} class`);
    } finally {
      setBusy(false);
    }
  }

  return <div className="content-grid">
    <section className="panel">
      <div className="panel-heading"><div><h2>{editing ? 'Edit class' : 'Create a class'}</h2><p>Class IDs are used to scope staff access</p></div></div>
      <form key={editing?.id || 'new-class'} className="form-grid one-col" onSubmit={save}>
        {editing ? <p className="muted">Class ID: {editing.id}</p> : <label className="form-field">Class ID<input name="class_id" placeholder="grade-6-a" required/></label>}
        <label className="form-field">Display name<input name="name" defaultValue={editing?.name || ''} required/></label>
        <label className="form-field">Grade<input name="grade" defaultValue={editing?.grade || ''} required/></label>
        <label className="form-field">Section<input name="section" defaultValue={editing?.section || ''}/></label>
        {message && <p className="form-feedback" role="status">{message}</p>}
        <div className="form-actions">
          <button className="primary-button form-submit" disabled={busy}>{busy ? 'Saving...' : editing ? 'Save changes' : 'Create class'}</button>
          {editing && <button type="button" className="outline-button" disabled={busy} onClick={() => { setEditing(null); setMessage(''); }}>Cancel</button>}
        </div>
      </form>
    </section>
    <section className="panel">
      <div className="panel-heading"><div><h2>School classes</h2><p>{classes.length} classes loaded</p></div></div>
      <AdminListControls label="Search classes" search={search} onSearchChange={setSearch}
        resultCount={list.resultCount} page={list.page} pageCount={list.pageCount} onPageChange={list.setPage}/>
      {loading ? <p role="status">Loading classes...</p> : loadError ? <><Notice text={loadError}/><button type="button" className="outline-button" onClick={() => void load()}>Try again</button></> : list.rows.length ?
        <div className="table-wrap"><table><thead><tr><th scope="col">Class ID</th><th scope="col">Name</th><th scope="col">Grade</th><th scope="col">Section</th><th scope="col">Action</th></tr></thead>
          <tbody>{list.rows.map(item => <tr key={item.id}><td>{item.id}</td><td><span id={`class-name-${item.id}`}>{item.name}</span></td><td>{item.grade}</td><td>{item.section || '-'}</td>
            <td><button type="button" className="text-button" aria-describedby={`class-name-${item.id}`} onClick={() => { setEditing(item); setMessage(''); }}>Edit</button></td></tr>)}</tbody>
        </table></div> : <Empty text={classes.length ? 'No classes match this search.' : 'No classes created yet.'}/>}
    </section>
  </div>;
}

function LogTable({ kind }: { kind: 'ai-queries' | 'audit-logs' }) {
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const fields = kind === 'ai-queries'
    ? ['role', 'language', 'status', 'latencyMs', 'createdAt']
    : ['actorRole', 'action', 'resource', 'resourceId', 'timestamp'];
  const list = useAdminList(rows, search, row => fields.map(field => formatValue(row[field])).join(' '));

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    apiFetch(`/analytics/${kind}`).then(async response => {
      if (!response.ok) throw new Error('Could not load records');
      const result = await response.json();
      if (alive) setRows(result);
    }).catch(reason => {
      if (alive) setError(reason instanceof Error ? reason.message : 'Could not load records');
    }).finally(() => {
      if (alive) setLoading(false);
    });
    return () => { alive = false; };
  }, [kind]);

  return <section className="panel">
    <div className="panel-heading"><div><h2>{kind === 'ai-queries' ? 'Recent AI activity' : 'Recent audit events'}</h2><p>Operational metadata for this school</p></div></div>
    <AdminListControls label={`Search ${kind === 'ai-queries' ? 'AI activity' : 'audit events'}`} search={search} onSearchChange={setSearch}
      resultCount={list.resultCount} page={list.page} pageCount={list.pageCount} onPageChange={list.setPage}/>
    {loading ? <p role="status">Loading records…</p> : error ? <Notice text={error}/> : list.rows.length ? <div className="table-wrap"><table><thead><tr>{fields.map(field => <th scope="col" key={field}>{field}</th>)}</tr></thead>
      <tbody>{list.rows.map((row, index) => <tr key={String(row.id || index)}>{fields.map(field => <td key={field}>{formatValue(row[field])}</td>)}</tr>)}</tbody>
    </table></div> : <Empty text={rows.length ? 'No records match this search.' : 'No records are available.'}/>}
  </section>;
}
function formatValue(value:unknown){if(value&&typeof value==='object'&&'toDate'in value)return (value as {toDate:()=>Date}).toDate().toLocaleString();return value===undefined||value===null?'—':String(value)}

function StudentManager({ students }: { students: Student[] }) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyStudentId, setBusyStudentId] = useState('');
  const [editing, setEditing] = useState<Student | null>(null);
  const [search, setSearch] = useState('');
  const list = useAdminList(students, search, student =>
    `${student.id} ${student.name} ${student.admissionNumber} ${student.classId} ${student.section || ''} ${student.status}`,
  );

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const body = {
      name: values.get('name'), class_id: values.get('class_id'), section: values.get('section'),
      ...(editing ? { status: values.get('status') } : { admission_number: values.get('admission_number') }),
    };
    setBusy(true);
    setMessage('');
    try {
      const response = await apiFetch(editing ? `/students/${editing.id}` : '/students', {
        method: editing ? 'PATCH' : 'POST', body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error(await readErrorDetail(response, `Could not ${editing ? 'update' : 'create'} student`));
      setMessage(editing ? 'Student profile updated.' : 'Student profile created. Invite a parent or teacher to link access.');
      if (editing) setEditing(null);
      else form.reset();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : `Could not ${editing ? 'update' : 'create'} student`);
    } finally {
      setBusy(false);
    }
  }

  async function toggleStatus(student: Student) {
    const nextStatus = student.status === 'active' ? 'inactive' : 'active';
    const action = nextStatus === 'inactive' ? 'deactivate' : 'reactivate';
    const detail = nextStatus === 'inactive'
      ? 'This marks the student inactive; linked family history remains available.'
      : 'This returns the student to active status.';
    if (!window.confirm(`Are you sure you want to ${action} ${student.name}? ${detail}`)) return;
    setBusyStudentId(student.id);
    setMessage('');
    try {
      const response = await apiFetch(`/students/${student.id}`, {
        method: 'PATCH', body: JSON.stringify({ status: nextStatus }),
      });
      if (!response.ok) throw new Error(await readErrorDetail(response, `Could not ${action} student`));
      setMessage(`Student ${nextStatus === 'active' ? 'reactivated' : 'deactivated'}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : `Could not ${action} student`);
    } finally {
      setBusyStudentId('');
    }
  }

  return <div className="content-grid">
    <section className="panel">
      <div className="panel-heading"><div><h2>{editing ? 'Edit student profile' : 'Add a student'}</h2><p>Link families and teachers through account invitations</p></div><Plus size={18}/></div>
      <form key={editing?.id || 'new-student'} className="form-grid one-col" onSubmit={save}>
        {!editing && <label className="form-field">Admission number<input name="admission_number" required/></label>}
        {editing && <p className="muted">Admission number: {editing.admissionNumber}</p>}
        <label className="form-field">Student name<input name="name" defaultValue={editing?.name || ''} required/></label>
        <label className="form-field">Class ID<input name="class_id" defaultValue={editing?.classId || ''} required/></label>
        <label className="form-field">Section<input name="section" defaultValue={editing?.section || ''}/></label>
        {editing && <label className="form-field">Status<select name="status" defaultValue={editing.status}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>}
        <div className="form-actions">
          <button className="primary-button form-submit" disabled={busy}>{busy ? 'Saving...' : editing ? 'Save changes' : 'Create profile'}</button>
          {editing && <button type="button" className="outline-button" disabled={busy} onClick={() => { setEditing(null); setMessage(''); }}>Cancel</button>}
        </div>
      </form>
    </section>
    <section className="panel">
      <div className="panel-heading"><div><h2>Students</h2><p>{students.length} live records loaded</p></div></div>
      <AdminListControls label="Search students" search={search} onSearchChange={setSearch}
        resultCount={list.resultCount} page={list.page} pageCount={list.pageCount} onPageChange={list.setPage}/>
      {message && <p className="form-feedback" role="status">{message}</p>}
      {list.rows.length ? <div className="table-wrap"><table><thead><tr><th scope="col">Student ID</th><th scope="col">Name</th><th scope="col">Admission</th><th scope="col">Class</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
        <tbody>{list.rows.map(student => <tr key={student.id}>
          <td><code>{student.id}</code></td><td><span id={`student-name-${student.id}`}>{student.name}</span></td><td>{student.admissionNumber}</td><td>{student.classId} {student.section}</td><td>{student.status}</td>
          <td><div className="form-actions"><button type="button" className="text-button" aria-describedby={`student-name-${student.id}`} onClick={() => { setEditing(student); setMessage(''); }}>Edit</button>
            <button type="button" className="text-button" aria-describedby={`student-name-${student.id}`} disabled={busyStudentId === student.id} onClick={() => void toggleStatus(student)}>{busyStudentId === student.id ? 'Saving...' : student.status === 'active' ? 'Deactivate' : 'Reactivate'}</button></div></td>
        </tr>)}</tbody>
      </table></div> : <Empty text={students.length ? 'No students match this search.' : 'No student profiles have been added.'}/>}
    </section>
  </div>;
}

function KnowledgeManager() {
  type Knowledge = { id: string; title: string; content: string; category: string; language: string; status: string };
  const [rows, setRows] = useState<Knowledge[]>([]);
  const [selected, setSelected] = useState<Knowledge | null>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useAdminList(rows, search, item => `${item.title} ${item.content} ${item.category} ${item.language} ${item.status}`);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await apiFetch(`/knowledge?search=${encodeURIComponent(search)}`);
      if (!response.ok) throw new Error('Could not load knowledge');
      setRows(await response.json());
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not load knowledge');
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 250);
    return () => clearTimeout(timer);
  }, [load]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const body = {
      title: values.get('title'), category: values.get('category'), language: values.get('language'),
      content: values.get('content'), tags: [], status: values.get('status'),
      allowed_roles: ['parent', 'teacher', 'admin'],
    };
    setBusy(true);
    setMessage('');
    try {
      const response = await apiFetch(selected ? `/knowledge/${selected.id}` : '/knowledge', {
        method: selected ? 'PUT' : 'POST', body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error(await readErrorDetail(response, 'Could not save knowledge'));
      setSelected(null);
      form.reset();
      setMessage('Knowledge entry saved.');
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not save knowledge');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!selected || !window.confirm(`Delete "${selected.title}"? This cannot be undone.`)) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await apiFetch(`/knowledge/${selected.id}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('Could not delete knowledge');
      setSelected(null);
      setMessage('Knowledge entry deleted.');
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not delete knowledge');
    } finally {
      setBusy(false);
    }
  }

  return <div className="content-grid">
    <section className="panel">
      <div className="panel-heading"><div><h2>{selected ? 'Edit knowledge' : 'School knowledge base'}</h2><p>Published facts are eligible for AI retrieval</p></div><BookOpen size={19}/></div>
      <form key={selected?.id || 'new'} className="form-grid one-col" onSubmit={save}>
        <label className="form-field">Title<input name="title" defaultValue={selected?.title || ''} required/></label>
        <label className="form-field">Category<select name="category" defaultValue={selected?.category || 'general'}>{['general', 'fees', 'exams', 'holidays', 'attendance', 'rules', 'transport', 'events', 'emergency'].map(value => <option key={value}>{value}</option>)}</select></label>
        <label className="form-field">Language<select name="language" defaultValue={selected?.language || 'en'}><option value="en">English</option><option value="ta">Tamil</option></select></label>
        <label className="form-field">Publication status<select name="status" defaultValue={selected?.status || 'published'}><option value="draft">Draft</option><option value="published">Published</option></select></label>
        <label className="form-field">Approved information<textarea name="content" rows={7} defaultValue={selected?.content || ''} required/></label>
        {message && <p className="form-feedback" role="status">{message}</p>}
        <div className="form-actions">
          <button className="primary-button form-submit" disabled={busy}>{busy ? 'Saving...' : selected ? 'Save changes' : 'Publish entry'}</button>
          {selected && <><button type="button" className="outline-button" disabled={busy} onClick={() => setSelected(null)}>Cancel</button><button type="button" className="danger-button" disabled={busy} onClick={() => void remove()}>Delete</button></>}
        </div>
      </form>
    </section>
    <section className="panel">
      <div className="panel-heading"><div><h2>School knowledge</h2><p>Search school-approved information</p></div></div>
      <AdminListControls label="Search knowledge" search={search} onSearchChange={setSearch}
        resultCount={list.resultCount} page={list.page} pageCount={list.pageCount} onPageChange={list.setPage}/>
      {loading && !rows.length ? <p role="status">Loading school knowledge…</p> : list.rows.length ? <div className="list-stack">{list.rows.map(item => <button type="button" className="knowledge-row" key={item.id} onClick={() => { setSelected(item); setMessage(''); }}>
        <span className="knowledge-status">{item.status}</span><b>{item.title}</b><small>{item.category} - {item.language}</small><p>{item.content}</p>
      </button>)}</div> : <Empty text={rows.length ? 'No knowledge documents match this search.' : 'No knowledge documents found.'}/>}
    </section>
  </div>;
}

function AccountList({ role }: { role: 'teacher' | 'parent' }) {
  type Account = { uid: string; displayName?: string; email?: string; active?: boolean; classIds?: string[]; studentIds?: string[] };
  const [users, setUsers] = useState<Account[]>([]);
  const [message, setMessage] = useState('');
  const [loadError, setLoadError] = useState('');
  const [setupLink, setSetupLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyUid, setBusyUid] = useState('');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const list = useAdminList(users, search, item =>
    `${item.displayName || ''} ${item.email || ''} ${item.uid} ${(item.classIds || []).join(' ')} ${(item.studentIds || []).join(' ')}`,
  );

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const response = await apiFetch(`/users?role=${role}`);
      if (!response.ok) throw new Error('Could not load school accounts');
      setUsers(await response.json());
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not load school accounts');
    } finally {
      setLoading(false);
    }
  }, [role]);

  useEffect(() => { void load(); }, [load]);

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setBusy(true);
    setMessage('');
    setSetupLink('');
    try {
      const response = await apiFetch('/users', {
        method: 'POST',
        body: JSON.stringify({
          email: values.get('email'), display_name: values.get('display_name'), role,
          student_ids: role === 'parent' ? String(values.get('student_ids') || '').split(',').map(value => value.trim()).filter(Boolean) : [],
          class_ids: role === 'teacher' ? String(values.get('class_ids') || '').split(',').map(value => value.trim()).filter(Boolean) : [],
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((result as { detail?: string }).detail || 'Could not invite account');
      setSetupLink((result as { passwordSetupLink?: string }).passwordSetupLink || '');
      form.reset();
      setMessage('Account created. Share this password setup link with the user through your approved school channel.');
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not invite account');
    } finally {
      setBusy(false);
    }
  }

  async function toggle(item: Account) {
    const nextActive = item.active === false;
    const action = nextActive ? 'enable' : 'disable';
    if (!window.confirm(`Are you sure you want to ${action} ${item.displayName || item.email || 'this account'}?`)) return;
    setBusyUid(item.uid);
    setMessage('');
    try {
      const response = await apiFetch(`/users/${item.uid}`, {
        method: 'PATCH', body: JSON.stringify({ active: nextActive }),
      });
      if (!response.ok) throw new Error(await readErrorDetail(response, 'Could not update account'));
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not update account');
    } finally {
      setBusyUid('');
    }
  }

  return <div className="content-grid">
    <section className="panel">
      <div className="panel-heading"><div><h2>Invite a {role}</h2><p>{role === 'parent' ? 'Link one or more existing students.' : 'Assign existing classes.'}</p></div></div>
      <form className="form-grid one-col" onSubmit={invite}>
        <label className="form-field">Name<input name="display_name" required/></label>
        <label className="form-field">Email<input name="email" type="email" required/></label>
        {role === 'parent' ? <label className="form-field">Student document IDs<input name="student_ids" placeholder="student-id-1, student-id-2"/></label> :
          <label className="form-field">Class IDs<input name="class_ids" placeholder="class-6a, class-7b"/></label>}
        {message && <p className="form-feedback" role="status">{message}</p>}
        {setupLink && <a href={setupLink} className="setup-link" target="_blank" rel="noreferrer">Open password setup link</a>}
        <button className="primary-button form-submit" disabled={busy}>{busy ? 'Creating...' : 'Create and invite'}</button>
      </form>
    </section>
    <section className="panel">
      <div className="panel-heading"><div><h2>{role === 'teacher' ? 'Teachers' : 'Parents'}</h2><p>{users.length} school accounts loaded</p></div></div>
      <AdminListControls label={`Search ${role} accounts`} search={search} onSearchChange={setSearch}
        resultCount={list.resultCount} page={list.page} pageCount={list.pageCount} onPageChange={list.setPage}/>
      {loadError && <Notice text={loadError}/>}
      {loading ? <p role="status">Loading accounts...</p> : list.rows.length ?
        <div className="table-wrap"><table><thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">{role === 'teacher' ? 'Classes' : 'Students'}</th><th scope="col">Account</th></tr></thead>
          <tbody>{list.rows.map(item => <tr key={item.uid}>
            <td><span id={`user-name-${item.uid}`}>{item.displayName || item.email || item.uid}</span></td><td>{item.email || '-'}</td>
            <td>{role === 'teacher' ? item.classIds?.join(', ') || '-' : item.studentIds?.join(', ') || '-'}</td>
            <td><button type="button" className="text-button" aria-describedby={`user-name-${item.uid}`} disabled={busyUid === item.uid} onClick={() => void toggle(item)}>
              {busyUid === item.uid ? 'Saving...' : item.active === false ? 'Enable' : 'Disable'}
            </button></td>
          </tr>)}</tbody>
        </table></div> : !loadError && <Empty text={users.length ? 'No accounts match this search.' : 'No accounts found.'}/>}
    </section>
  </div>;
}

function AdminAccounts({role}:{role:'teacher'|'parent'}){return <><AccountList role={role}/><AccountAssignmentManager role={role}/></>}

type ManagedAccount={uid:string;displayName?:string;email?:string;studentIds?:string[];classIds?:string[]};

function AccountAssignmentManager({role}:{role:'teacher'|'parent'}){
  const [users,setUsers]=useState<ManagedAccount[]>([]);
  const [selectedUid,setSelectedUid]=useState('');
  const [idsText,setIdsText]=useState('');
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const load=useCallback(async()=>{
    setLoading(true);setError('');
    try{const response=await apiFetch(`/users?role=${role}`);if(!response.ok)throw new Error('Could not load school accounts');setUsers(await response.json());}
    catch(reason){setError(reason instanceof Error?reason.message:'Could not load school accounts');}
    finally{setLoading(false);}
  },[role]);
  useEffect(()=>{void load();},[load]);
  const selected=users.find(item=>item.uid===selectedUid);
  useEffect(()=>{
    if(!selectedUid&&users.length)setSelectedUid(users[0].uid);
    if(selected) setIdsText((role==='parent'?selected.studentIds:selected.classIds||[])?.join(', ')||'');
  },[role,selected,selectedUid,users]);
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!selected)return;
    const ids=[...new Set(idsText.split(',').map(value=>value.trim()).filter(Boolean))];
    setSaving(true);setError('');setMessage('');
    try{
      const body=role==='parent'?{student_ids:ids}:{class_ids:ids};
      const response=await apiFetch(`/users/${selected.uid}`,{method:'PATCH',body:JSON.stringify(body)});
      if(!response.ok){throw new Error(await readErrorDetail(response,'Could not update assignments'));}
      setMessage(role==='parent'?'Student links updated.':'Class assignments updated.');
      await load();
    }catch(reason){setError(reason instanceof Error?reason.message:'Could not update assignments');}
    finally{setSaving(false);}
  }
  return <section className="panel"><div className="panel-heading"><div><h2>Manage {role==='parent'?'parent-student links':'teacher-class assignments'}</h2><p>Changes are checked against active records in this school.</p></div></div>{loading?<p role="status">Loading accounts…</p>:error&&!users.length?<><div className="notice error-notice" role="alert">{error}</div><button className="outline-button" onClick={()=>void load()}>Try again</button></>:!users.length?<Empty text={`No ${role} accounts are available to update.`}/>:<form className="form-grid one-col" onSubmit={save}><label className="form-field">Account<select value={selectedUid} onChange={event=>setSelectedUid(event.target.value)}>{users.map(item=><option key={item.uid} value={item.uid}>{item.displayName||item.email||item.uid}</option>)}</select></label><label className="form-field">{role==='parent'?'Linked student document IDs':'Assigned class IDs'}<textarea rows={3} value={idsText} onChange={event=>setIdsText(event.target.value)} aria-describedby="assignment-help"/></label><small id="assignment-help">Enter comma-separated IDs. {role==='parent'?'Only same-school students can be linked.':'Only active same-school classes can be assigned.'}</small>{error&&<p className="notice error-notice" role="alert">{error}</p>}{message&&<p className="form-feedback" role="status">{message}</p>}<button className="primary-button form-submit" disabled={saving}>{saving?'Saving…':'Save assignments'}</button></form>}</section>;
}

function AnnouncementList({ announcements, canArchive = false }: { announcements: Announcement[]; canArchive?: boolean }) {
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const list = useAdminList(announcements, search, item => `${item.title} ${item.content} ${item.category} ${item.priority}`);

  async function archive(id: string, title: string) {
    if (!window.confirm(`Archive "${title}"?`)) return;
    try {
      const response = await apiFetch(`/announcements/${id}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('Could not archive announcement');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not archive announcement');
    }
  }

  return <section className="panel">
    <div className="panel-heading"><div><h2>Announcements</h2><p>Current school updates</p></div></div>
    <AdminListControls label="Search announcements" search={search} onSearchChange={setSearch}
      resultCount={list.resultCount} page={list.page} pageCount={list.pageCount} onPageChange={list.setPage}/>
    {error && <Notice text={error}/>}
    {list.rows.length ? <div className="list-stack">{list.rows.map(item => <article className="announcement-row" key={item.id}>
      <span className={`priority-dot ${item.priority}`}/><span className="sr-only">{item.priority} priority</span><div><b>{item.title}</b><p>{item.content}</p></div>
      {canArchive && <button className="text-button archive-button" onClick={() => void archive(item.id, item.title)} aria-label={`Archive ${item.title}`}>Archive</button>}
    </article>)}</div> : <Empty text={announcements.length ? 'No announcements match this search.' : 'No published announcements.'}/>}
  </section>;
}
function Metric({label,value}:{label:string;value?:string|number}){return <article className="metric-card"><div className="metric-icon lavender" aria-hidden="true"><Activity size={18}/></div><span>{label}</span><strong>{value??'—'}</strong></article>}
function Empty({text}:{text:string}){return <div className="empty-inline"><Users size={17} aria-hidden="true"/>{text}</div>}
function Notice({text}:{text:string}){return <div className="notice error-notice" role="alert"><AlertCircle size={16} aria-hidden="true"/>{text}</div>}
