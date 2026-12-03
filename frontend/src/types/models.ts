export type Role = 'parent' | 'teacher' | 'admin';
export type Student = { id: string; studentId?: string; schoolId: string; admissionNumber: string; name: string; classId: string; classIds?: string[]; section?: string; parentIds: string[]; teacherIds: string[]; status: 'active' | 'inactive' };
export type Attendance = { id: string; schoolId: string; studentId: string; date: string; status: 'present' | 'absent' | 'leave'; subject?: string; markedBy: string };
export type Mark = { id: string; schoolId: string; studentId: string; examId: string; subject: string; marksObtained: number; maximumMarks: number; grade?: string };
export type Announcement = { id: string; schoolId: string; title: string; content: string; category: string; priority: 'normal' | 'important' | 'urgent'; publishedAt?: string; audienceUids?: string[]; targetAudience: Role[] };
export type Exam = { id: string; schoolId: string; title: string; subject: string; startsAt: string; room?: string; syllabus?: string; classIds?: string[]; status?: 'scheduled' | 'cancelled' };
export type Notification = { id: string; title: string; body: string; read: boolean; type: string; createdAt?: string };
export type AIMessage = { id: string; role: 'user' | 'assistant'; content: string; sourceIds?: string[] };
