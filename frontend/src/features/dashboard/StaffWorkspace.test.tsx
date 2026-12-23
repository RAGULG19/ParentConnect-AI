import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StaffWorkspace } from './StaffWorkspace';
import type { Announcement, Attendance, Exam, Mark, Student } from '../../types/models';
import { apiFetch } from '../../lib/api';

vi.mock('../../lib/api', () => ({ apiFetch: vi.fn() }));

const student = {
  id: 'student-1', name: 'Asha Kumar', admissionNumber: 'A-100', classId: 'grade-6-a',
  section: 'A', status: 'active',
} as Student;

describe('teacher class workspace', () => {
  beforeEach(() => vi.mocked(apiFetch).mockReset());
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('loads assigned class metadata and shows the matching roster', async () => {
    vi.mocked(apiFetch).mockResolvedValue({
      ok: true,
      json: async () => [{ id: 'grade-6-a', name: 'Grade 6 A', grade: 'Grade 6', section: 'A' }],
    } as Response);

    render(<StaffWorkspace role="teacher" path="/teacher/classes" students={[student]} attendance={[]} marks={[]} announcements={[]}/>);

    expect(await screen.findByRole('heading', { name: 'Grade 6 A' })).toBeInTheDocument();
    expect(screen.getByText('Asha Kumar')).toBeInTheDocument();
    expect(screen.getByText(/1 assigned students/)).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith('/classes');
  });

  it('shows a retry action when assigned classes cannot be loaded', async () => {
    vi.mocked(apiFetch)
      .mockResolvedValueOnce({ ok: false } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => [] } as Response);
    render(<StaffWorkspace role="teacher" path="/teacher/classes" students={[]} attendance={[]} marks={[]} announcements={[]}/>);

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load your assigned classes.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No active classes are assigned to your account.')).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it('loads the selected date attendance before allowing edits and saves an update', async () => {
    const savedRecord: Attendance = {
      id: 'attendance-1', schoolId: 'school-1', studentId: 'student-1', date: '', status: 'absent', markedBy: 'teacher-1',
    };
    vi.mocked(apiFetch).mockImplementation(async (path = '', init) => {
      if (path.startsWith('/attendance?')) {
        const params = new URLSearchParams(path.split('?')[1]);
        savedRecord.date = params.get('from_date') || '';
        return { ok: true, json: async () => [savedRecord] } as Response;
      }
      if (path === '/attendance' && init?.method === 'POST') return { ok: true } as Response;
      return { ok: false } as Response;
    });

    render(<StaffWorkspace role="teacher" path="/teacher/attendance" students={[student]} attendance={[]} marks={[]} announcements={[]}/>);

    const status = await screen.findByLabelText('Attendance status for Asha Kumar');
    expect(status).toHaveValue('absent');
    fireEvent.change(status, { target: { value: 'leave' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save attendance' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Attendance saved. Parent dashboards update live.');
    const [readPath] = vi.mocked(apiFetch).mock.calls.find(([path]) => path.startsWith('/attendance?')) || [];
    expect(readPath).toContain('from_date=');
    const writeCall = vi.mocked(apiFetch).mock.calls.find(([path, init]) => path === '/attendance' && init?.method === 'POST');
    expect(JSON.parse(String(writeCall?.[1]?.body))).toEqual([
      { student_id: 'student-1', date: savedRecord.date, status: 'leave' },
    ]);
  });

  it('updates a recorded mark through the protected mark endpoint', async () => {
    const mark = {
      id: 'mark-1', schoolId: 'school-1', studentId: 'student-1', examId: 'term-2',
      subject: 'Mathematics', marksObtained: 82, maximumMarks: 100, grade: 'A',
    } as Mark;
    vi.mocked(apiFetch).mockResolvedValue({ ok: true } as Response);

    render(<StaffWorkspace role="teacher" path="/teacher/marks" students={[student]} attendance={[]} marks={[mark]} announcements={[]}/>);
    fireEvent.click(screen.getByRole('button', { name: 'Edit result Mathematics for Asha Kumar' }));
    fireEvent.change(screen.getByLabelText('Marks obtained'), { target: { value: '88' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update marks' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Result updated and published.');
    expect(apiFetch).toHaveBeenCalledWith('/marks/mark-1', expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({ student_id: 'student-1', exam_id: 'term-2', subject: 'Mathematics', marks_obtained: 88, maximum_marks: 100, grade: 'A' }),
    }));
  });

  it('loads the role-scoped exam schedule for staff', async () => {
    vi.mocked(apiFetch).mockResolvedValue({
      ok: true,
      json: async () => [{
        id: 'exam-1', schoolId: 'school-1', title: 'Midterm', subject: 'Mathematics',
        startsAt: '2026-12-10T09:00:00Z', room: 'Room 4', classIds: ['grade-6-a'],
      }],
    } as Response);

    render(<StaffWorkspace role="teacher" path="/teacher/exams" students={[student]} attendance={[]} marks={[]} announcements={[]}/>);

    expect(await screen.findByText('Mathematics · Midterm')).toBeInTheDocument();
    expect(screen.getByText('Room 4 · grade-6-a')).toBeInTheDocument();
    expect(screen.getByLabelText('Class IDs, comma-separated')).toBeRequired();
    expect(screen.queryByRole('button', { name: /Edit schedule/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel schedule' })).not.toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith('/exams');
  });

  it('lets an admin edit an exam schedule through the protected endpoint', async () => {
    let exam: Exam = {
      id: 'exam-1', schoolId: 'school-1', title: 'Midterm', subject: 'Mathematics',
      startsAt: '2026-12-10T09:00:00Z', room: 'Room 4', syllabus: 'Chapters 1 to 4', classIds: ['grade-6-a'],
      status: 'scheduled',
    };
    vi.mocked(apiFetch).mockImplementation(async (path, init) => {
      if (path === '/exams' && !init) return { ok: true, json: async () => [exam] } as Response;
      if (path === '/exams/exam-1' && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body));
        exam = { ...exam, title: body.title, subject: body.subject, startsAt: body.starts_at, room: body.room, syllabus: body.syllabus, classIds: body.class_ids };
        return { ok: true } as Response;
      }
      return { ok: false } as Response;
    });

    render(<StaffWorkspace role="admin" path="/admin/exams" students={[student]} attendance={[]} marks={[]} announcements={[]}/>);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit schedule Midterm' }));
    fireEvent.change(screen.getByLabelText('Exam title'), { target: { value: 'Final exam' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save schedule' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Exam schedule updated.');
    expect(apiFetch).toHaveBeenCalledWith('/exams/exam-1', expect.objectContaining({
      method: 'PATCH',
      body: expect.any(String),
    }));
    const patchCall = vi.mocked(apiFetch).mock.calls.find(([path, init]) => path === '/exams/exam-1' && init?.method === 'PATCH');
    const body = JSON.parse(String(patchCall?.[1]?.body));
    expect(body).toMatchObject({
      title: 'Final exam', subject: 'Mathematics', room: 'Room 4',
      syllabus: 'Chapters 1 to 4', class_ids: ['grade-6-a'],
    });
    expect(body.starts_at).toBe('2026-12-10T09:00:00.000Z');
  });

  it('requires confirmation before an admin cancels an exam schedule', async () => {
    const exam: Exam = {
      id: 'exam-1', schoolId: 'school-1', title: 'Midterm', subject: 'Mathematics',
      startsAt: '2026-12-10T09:00:00Z', status: 'scheduled',
    };
    vi.mocked(apiFetch).mockImplementation(async (path, init) => {
      if (path === '/exams' && !init) return { ok: true, json: async () => [exam] } as Response;
      if (path === '/exams/exam-1' && init?.method === 'DELETE') return { ok: true } as Response;
      return { ok: false } as Response;
    });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);

    render(<StaffWorkspace role="admin" path="/admin/exams" students={[]} attendance={[]} marks={[]} announcements={[]}/>);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel schedule' }));
    expect(confirm).toHaveBeenCalledWith('Cancel the schedule for "Midterm"?');
    expect(apiFetch).not.toHaveBeenCalledWith('/exams/exam-1', { method: 'DELETE' });

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel schedule' }));
    expect(apiFetch).toHaveBeenCalledWith('/exams/exam-1', { method: 'DELETE' });
    expect(await screen.findByText('Exam schedule cancelled.')).toBeInTheDocument();
  });

  it('saves a teacher class reassignment through the admin user API', async () => {
    const account = { uid: 'teacher-1', displayName: 'Tara Teacher', email: 'tara@example.test', classIds: ['grade-6-a'] };
    let assignedClasses = ['grade-6-a'];
    vi.mocked(apiFetch).mockImplementation(async (path, init) => {
      if (path === '/users/teacher-1') {
        assignedClasses = JSON.parse(String(init?.body)).class_ids;
        return { ok: true } as Response;
      }
      if (path === '/users?role=teacher') return { ok: true, json: async () => [{ ...account, classIds: assignedClasses }] } as Response;
      return { ok: false } as Response;
    });

    render(<StaffWorkspace role="admin" path="/admin/teachers" students={[]} attendance={[]} marks={[]} announcements={[]}/>);
    expect(await screen.findByRole('heading', { name: 'Manage teacher-class assignments' })).toBeInTheDocument();
    const classes = await screen.findByLabelText('Assigned class IDs');
    expect(classes).toHaveValue('grade-6-a');
    fireEvent.change(classes, { target: { value: 'grade-7-b' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save assignments' }));

    expect(await screen.findByText('Class assignments updated.')).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith('/users/teacher-1', expect.objectContaining({
      method: 'PATCH', body: JSON.stringify({ class_ids: ['grade-7-b'] }),
    }));
  });

  it('lets an admin update a parent student link', async () => {
    let assignedStudents = ['student-1'];
    vi.mocked(apiFetch).mockImplementation(async (path, init) => {
      if (path === '/users/parent-1') {
        assignedStudents = JSON.parse(String(init?.body)).student_ids;
        return { ok: true } as Response;
      }
      if (path === '/users?role=parent') return { ok: true, json: async () => [{
        uid: 'parent-1', displayName: 'Pia Parent', email: 'pia@example.test', studentIds: assignedStudents,
      }] } as Response;
      return { ok: false } as Response;
    });

    render(<StaffWorkspace role="admin" path="/admin/parents" students={[]} attendance={[]} marks={[]} announcements={[]}/>);
    expect(await screen.findByRole('heading', { name: 'Manage parent-student links' })).toBeInTheDocument();
    const links = await screen.findByLabelText('Linked student document IDs');
    expect(links).toHaveValue('student-1');
    fireEvent.change(links, { target: { value: 'student-2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save assignments' }));

    expect(await screen.findByText('Student links updated.')).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith('/users/parent-1', expect.objectContaining({
      method: 'PATCH', body: JSON.stringify({ student_ids: ['student-2'] }),
    }));
  });

  it('requires confirmation before an admin disables an account', async () => {
    const account = { uid: 'teacher-1', displayName: 'Tara Teacher', email: 'tara@example.test', active: true, classIds: [] };
    vi.mocked(apiFetch).mockImplementation(async path => path === '/users?role=teacher'
      ? { ok: true, json: async () => [account] } as Response
      : { ok: true } as Response);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);

    render(<StaffWorkspace role="admin" path="/admin/teachers" students={[]} attendance={[]} marks={[]} announcements={[]}/>);
    fireEvent.click(await screen.findByRole('button', { name: 'Disable' }));

    expect(confirm).toHaveBeenCalledWith('Are you sure you want to disable Tara Teacher?');
    expect(apiFetch).not.toHaveBeenCalledWith('/users/teacher-1', expect.anything());

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Disable' }));
    expect(apiFetch).toHaveBeenCalledWith('/users/teacher-1', expect.objectContaining({
      method: 'PATCH', body: JSON.stringify({ active: false }),
    }));
  });

  it('lets admins review their school notification activity', async () => {
    vi.mocked(apiFetch).mockResolvedValue({
      ok: true,
      json: async () => [{
        id: 'notification-1', schoolId: 'school-1', userId: 'parent-1', type: 'ANNOUNCEMENT',
        title: 'Sports day', body: 'Bring a water bottle.', read: false,
      }],
    } as Response);

    render(<StaffWorkspace role="admin" path="/admin/notifications" students={[]} attendance={[]} marks={[]} announcements={[]}/>);

    expect(await screen.findByRole('heading', { name: 'School notification activity' })).toBeInTheDocument();
    expect(await screen.findByText('Sports day')).toBeInTheDocument();
    expect(screen.getByText(/Recipient: parent-1/)).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith('/notifications?limit=100');
  });

  it('requires teachers to publish announcements to selected assigned classes', async () => {
    vi.mocked(apiFetch).mockImplementation(async (path, init) => {
      if (path === '/classes') return { ok: true, json: async () => [{ id: 'grade-6-a', name: 'Grade 6 A', grade: '6', section: 'A', active: true }] } as Response;
      if (path === '/announcements' && init?.method === 'POST') return { ok: true } as Response;
      return { ok: true, json: async () => [] } as Response;
    });

    render(<StaffWorkspace role="teacher" path="/teacher/announcements" students={[student]} attendance={[]} marks={[]} announcements={[]}/>);
    const classes = await screen.findByLabelText('Assigned classes');
    expect(classes).toBeRequired();
    fireEvent.change(classes, { target: { value: 'grade-6-a' } });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Sports day' } });
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Bring a water bottle.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Publish announcement' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Announcement published and notifications queued.');
    const call = vi.mocked(apiFetch).mock.calls.find(([path, init]) => path === '/announcements' && init?.method === 'POST');
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({ class_ids: ['grade-6-a'], target_audience: ['parent', 'teacher'] });
  });

  it('requires confirmation before archiving an announcement', async () => {
    vi.mocked(apiFetch).mockResolvedValue({ ok: true } as Response);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const announcement: Announcement = { id: 'announcement-1', schoolId: 'school-1', title: 'Field day', content: 'Bring a hat.', category: 'event', priority: 'normal', targetAudience: ['parent', 'teacher'] };

    render(<StaffWorkspace role="admin" path="/admin/announcements" students={[]} attendance={[]} marks={[]} announcements={[announcement]}/>);
    fireEvent.click(screen.getByRole('button', { name: 'Archive Field day' }));

    expect(confirm).toHaveBeenCalledWith('Archive "Field day"?');
    expect(apiFetch).not.toHaveBeenCalledWith('/announcements/announcement-1', expect.anything());

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Archive Field day' }));
    expect(apiFetch).toHaveBeenCalledWith('/announcements/announcement-1', { method: 'DELETE' });
  });

  it('requires confirmation before deleting a knowledge entry', async () => {
    vi.mocked(apiFetch).mockImplementation(async path => path === '/knowledge?search='
      ? { ok: true, json: async () => [{ id: 'knowledge-1', title: 'Holiday policy', content: 'School is closed.', category: 'holidays', language: 'en', status: 'published' }] } as Response
      : { ok: true } as Response);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);

    render(<StaffWorkspace role="admin" path="/admin/knowledge" students={[]} attendance={[]} marks={[]} announcements={[]}/>);
    fireEvent.click(await screen.findByRole('button', { name: /Holiday policy/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    expect(confirm).toHaveBeenCalledWith('Delete "Holiday policy"? This cannot be undone.');
    expect(apiFetch).not.toHaveBeenCalledWith('/knowledge/knowledge-1', expect.anything());

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(apiFetch).toHaveBeenCalledWith('/knowledge/knowledge-1', { method: 'DELETE' });
  });

  it('searches and paginates the admin student list', async () => {
    const students = Array.from({ length: 12 }, (_, index) => ({
      id: `student-${index + 1}`,
      schoolId: 'school-1',
      admissionNumber: `A-${index + 1}`,
      name: `Student ${index + 1}`,
      classId: 'grade-6-a',
      parentIds: [],
      teacherIds: [],
      status: 'active' as const,
    }));

    render(<StaffWorkspace role="admin" path="/admin/students" students={students} attendance={[]} marks={[]} announcements={[]}/>);

    expect(screen.getByText('Student 1')).toBeInTheDocument();
    expect(screen.queryByText('Student 11')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Student 11')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search students' }), { target: { value: 'Student 2' } });
    expect(await screen.findByText('Student 2')).toBeInTheDocument();
    expect(screen.queryByText('Student 11')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  it('lets an admin edit and deactivate a student with confirmation', async () => {
    vi.mocked(apiFetch).mockResolvedValue({ ok: true } as Response);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);

    render(<StaffWorkspace role="admin" path="/admin/students" students={[student]} attendance={[]} marks={[]} announcements={[]}/>);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Student name'), { target: { value: 'Asha Kumar Updated' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Student profile updated.')).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith('/students/student-1', expect.objectContaining({
      method: 'PATCH', body: JSON.stringify({ name: 'Asha Kumar Updated', class_id: 'grade-6-a', section: 'A', status: 'active' }),
    }));

    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    expect(confirm).toHaveBeenCalledWith('Are you sure you want to deactivate Asha Kumar? This marks the student inactive; linked family history remains available.');
    expect(apiFetch).toHaveBeenCalledWith('/students/student-1', expect.objectContaining({
      method: 'PATCH', body: JSON.stringify({ status: 'inactive' }),
    }));
  });

  it('lets an admin edit class details without changing the class ID', async () => {
    let name = 'Grade 6 A';
    vi.mocked(apiFetch).mockImplementation(async (path, init) => {
      if (path === '/classes' && !init) {
        return { ok: true, json: async () => [{ id: 'grade-6-a', name, grade: '6', section: 'A' }] } as Response;
      }
      if (path === '/classes/grade-6-a') {
        name = JSON.parse(String(init?.body)).name;
        return { ok: true } as Response;
      }
      return { ok: false } as Response;
    });

    render(<StaffWorkspace role="admin" path="/admin/classes" students={[]} attendance={[]} marks={[]} announcements={[]}/>);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    expect(screen.getByText('Class ID: grade-6-a')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Grade 6 Blue' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Class details updated.');
    expect(apiFetch).toHaveBeenCalledWith('/classes/grade-6-a', expect.objectContaining({
      method: 'PATCH', body: JSON.stringify({ name: 'Grade 6 Blue', grade: '6', section: 'A' }),
    }));
  });
});
