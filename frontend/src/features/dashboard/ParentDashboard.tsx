import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { AlertCircle, CalendarDays, GraduationCap, Percent, Users } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Announcement, Attendance, Exam, Mark, Student } from '../../types/models';

type Props = { students: Student[]; attendance: Attendance[]; marks: Mark[]; announcements: Announcement[]; exams: Exam[]; loading: boolean; error: string | null; unreadCount?: number; view?: string };

export function ParentDashboard({ students, attendance, marks, announcements, exams, loading, error, unreadCount = 0, view = 'dashboard' }: Props) {
  const [studentId, setStudentId] = useState('');
  const selected = students.find(student => student.id === studentId) || students[0];
  const childAttendance = attendance.filter(record => record.studentId === selected?.id);
  const childMarks = marks.filter(record => record.studentId === selected?.id);
  const validAttendance = childAttendance.filter(record => ['present', 'absent'].includes(record.status));
  const attendanceRate = validAttendance.length ? validAttendance.filter(record => record.status === 'present').length / validAttendance.length * 100 : null;
  const averageMarks = childMarks.length ? childMarks.reduce((sum, mark) => sum + mark.marksObtained / mark.maximumMarks * 100, 0) / childMarks.length : null;
  const chart = useMemo(() => {
    const months = new Map<string, { present: number; absent: number }>();
    for (const row of childAttendance) { const month = row.date.slice(0, 7); if (!month) continue; const count = months.get(month) || { present: 0, absent: 0 }; if (row.status === 'present') count.present++; if (row.status === 'absent') count.absent++; months.set(month, count); }
    return [...months].sort(([a], [b]) => a.localeCompare(b)).slice(-6).map(([month, count]) => {
      const [year, monthIndex] = month.split('-').map(Number);
      const label = year && monthIndex ? new Date(year, monthIndex - 1, 1).toLocaleDateString(undefined, { month: 'short' }) : month;
      return { month: label, ...count };
    });
  }, [childAttendance]);
  const relevantExams = exams.filter(exam => !exam.classIds?.length || exam.classIds?.includes(selected?.classId || ''));
  if (loading) return <div className="dashboard-grid" role="status" aria-label="Loading dashboard"><div className="skeleton-card"/><div className="skeleton-card"/><div className="skeleton-card"/></div>;
  if (view === 'attendance') return <div className="dashboard-view">{error && <div className="notice error-notice" role="alert"><AlertCircle size={17} aria-hidden="true"/>{error}</div>}<section className="panel"><div className="panel-heading"><div><h2>Attendance summary</h2><p>{selected?.name || 'Linked student'}</p></div><strong className="large-stat">{attendanceRate === null ? '—' : `${attendanceRate.toFixed(1)}%`}</strong></div>{chart.length ? <><div className="chart-wrap" role="img" aria-label="Monthly present and absent attendance counts; detailed attendance records appear below"><ResponsiveContainer width="100%" height="100%"><BarChart data={chart}><CartesianGrid vertical={false} stroke="#eceef4"/><XAxis dataKey="month" axisLine={false} tickLine={false}/><YAxis axisLine={false} tickLine={false}/><Tooltip/><Bar dataKey="present" fill="#2b6f73" radius={[4,4,0,0]}/><Bar dataKey="absent" fill="#7657a7" radius={[4,4,0,0]}/></BarChart></ResponsiveContainer></div><ChartLegend/></> : <div className="empty-inline">No attendance entries are available yet.</div>}<div className="table-wrap"><table><thead><tr><th scope="col">Date</th><th scope="col">Subject</th><th scope="col">Status</th></tr></thead><tbody>{childAttendance.slice().sort((a,b)=>b.date.localeCompare(a.date)).slice(0,30).map(row=><tr key={row.id}><td>{row.date}</td><td>{row.subject||'School day'}</td><td>{row.status}</td></tr>)}</tbody></table></div></section></div>;
  if (view === 'marks') return <div className="dashboard-view">{error && <div className="notice error-notice" role="alert"><AlertCircle size={17} aria-hidden="true"/>{error}</div>}<section className="panel"><div className="panel-heading"><div><h2>Learning results</h2><p>{selected?.name || 'Linked student'}</p></div><strong className="large-stat">{averageMarks === null ? '—' : `${averageMarks.toFixed(1)}%`}</strong></div>{childMarks.length ? <div className="table-wrap"><table><thead><tr><th scope="col">Subject</th><th scope="col">Exam</th><th scope="col">Score</th><th scope="col">Percentage</th><th scope="col">Grade</th></tr></thead><tbody>{childMarks.map(mark=><tr key={mark.id}><td>{mark.subject}</td><td>{mark.examId}</td><td>{mark.marksObtained} / {mark.maximumMarks}</td><td>{(mark.marksObtained/mark.maximumMarks*100).toFixed(1)}%</td><td>{mark.grade||'—'}</td></tr>)}</tbody></table></div>:<div className="empty-inline">No marks have been published for this student.</div>}</section></div>;
  return <div className="dashboard-view">
    {error && <div className="notice error-notice" role="alert"><AlertCircle size={17} aria-hidden="true"/>{error}</div>}
    {students.length > 1 && <label className="child-select">Viewing child<select value={selected?.id || ''} onChange={event => setStudentId(event.target.value)}>{students.map(student => <option key={student.id} value={student.id}>{student.name} · {student.classId} {student.section}</option>)}</select></label>}
    {!selected ? <div className="empty-state"><Users size={25} aria-hidden="true"/><h3>No linked student profile</h3><p>Your school administrator needs to link your child to your account.</p></div> : <>
      <div className="metric-grid"><Metric icon={<Percent/>} label="Attendance" value={attendanceRate === null ? '—' : `${attendanceRate.toFixed(1)}%`} tone="lavender" detail={`${validAttendance.length} recorded days`}/><Metric icon={<GraduationCap/>} label="Average marks" value={averageMarks === null ? '—' : `${averageMarks.toFixed(1)}%`} tone="mint" detail={`${childMarks.length} subject results`}/><Metric icon={<CalendarDays/>} label="Upcoming exams" value={relevantExams.length.toString()} tone="peach" detail="Published schedule"/><Metric icon={<Users/>} label="Unread updates" value={unreadCount.toString()} tone="blue" detail="Unread notifications"/></div>
      <div className="content-grid"><section className="panel chart-panel"><div className="panel-heading"><div><h2>Attendance trend</h2><p>Recorded present and absent days</p></div><span className="subtle-badge">{selected.classId} · {selected.section}</span></div>{chart.length ? <><div className="chart-wrap" role="img" aria-label="Monthly present and absent attendance counts; detailed attendance records appear below"><ResponsiveContainer width="100%" height="100%"><BarChart data={chart}><CartesianGrid vertical={false} stroke="#eceef4"/><XAxis dataKey="month" axisLine={false} tickLine={false} tick={{fontSize:11,fill:'#9297a8'}}/><YAxis axisLine={false} tickLine={false} tick={{fontSize:10,fill:'#9297a8'}}/><Tooltip/><Bar dataKey="present" fill="#2b6f73" radius={[4,4,0,0]}/><Bar dataKey="absent" fill="#7657a7" radius={[4,4,0,0]}/></BarChart></ResponsiveContainer></div><ChartLegend/></> : <div className="empty-inline">Attendance records will appear here when your school publishes them.</div>}</section>
        <section className="panel"><div className="panel-heading"><div><h2>Upcoming exams</h2><p>For {selected.name}</p></div></div>{relevantExams.length ? <div className="list-stack">{relevantExams.slice(0,5).map(exam=><article className="list-row" key={exam.id}><div className="list-icon lavender" aria-hidden="true"><CalendarDays size={17}/></div><div className="list-body"><b>{exam.subject}</b><span>{exam.title}{exam.room ? ` · ${exam.room}` : ''}</span></div><time>{new Date(exam.startsAt).toLocaleDateString()}</time></article>)}</div> : <div className="empty-inline">No upcoming exams have been published.</div>}</section>
        <section className="panel"><div className="panel-heading"><div><h2>Recent marks</h2><p>Latest results by subject</p></div></div>{childMarks.length ? <div className="table-wrap"><table><thead><tr><th scope="col">Subject</th><th scope="col">Score</th><th scope="col">Grade</th></tr></thead><tbody>{childMarks.slice(0,8).map(mark=><tr key={mark.id}><td>{mark.subject}</td><td>{mark.marksObtained} / {mark.maximumMarks}</td><td><span className="grade-pill">{mark.grade || `${Math.round(mark.marksObtained / mark.maximumMarks * 100)}%`}</span></td></tr>)}</tbody></table></div> : <div className="empty-inline">Marks will appear when teachers publish results.</div>}</section>
        <section className="panel"><div className="panel-heading"><div><h2>School announcements</h2><p>Updates shared with your family</p></div></div>{announcements.length ? <div className="list-stack">{announcements.slice(0,6).map(item=><article className="announcement-row" key={item.id}><span className={`priority-dot ${item.priority}`} aria-hidden="true"/><span className="sr-only">{item.priority} priority</span><div><b>{item.title}</b><p>{item.content}</p><small>{item.publishedAt ? new Date(item.publishedAt).toLocaleDateString() : 'School update'}</small></div></article>)}</div> : <div className="empty-inline">No announcements for your account yet.</div>}</section>
      </div>
    </>}
  </div>;
}

function Metric({ icon, label, value, detail, tone }: { icon: ReactNode; label: string; value: string; detail: string; tone: string }) { return <article className="metric-card"><div className={`metric-icon ${tone}`} aria-hidden="true">{icon}</div><span>{label}</span><strong>{value}</strong><small>{detail}</small></article>; }

function ChartLegend() {
  return <div className="chart-legend" role="list" aria-label="Attendance chart legend">
    <span role="listitem"><i className="legend-present" aria-hidden="true"/>Present</span>
    <span role="listitem"><i className="legend-absent" aria-hidden="true"/>Absent</span>
  </div>;
}
