// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore';

let environment: RulesTestEnvironment;

beforeAll(async () => {
  const rules = await readFile(new URL('../../../firestore.rules', import.meta.url), 'utf8');
  environment = await initializeTestEnvironment({
    projectId: 'demo-parentconnect-rules-test',
    firestore: { rules, host: '127.0.0.1', port: 8080 },
  });
});

beforeEach(async () => {
  await environment.clearFirestore();
  await environment.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, 'users/parent-a'), { schoolId: 'school-a', role: 'parent', classIds: ['class-a'] });
    await setDoc(doc(db, 'users/parent-b'), { schoolId: 'school-a', role: 'parent', classIds: ['class-b'] });
    await setDoc(doc(db, 'users/teacher-a'), { schoolId: 'school-a', role: 'teacher', classIds: ['class-a'] });
    await setDoc(doc(db, 'users/teacher-b'), { schoolId: 'school-a', role: 'teacher', classIds: ['class-b'] });
    await setDoc(doc(db, 'users/admin-a'), { schoolId: 'school-a', role: 'admin', classIds: [] });
    await setDoc(doc(db, 'students/student-a'), {
      schoolId: 'school-a', parentIds: ['parent-a'], teacherIds: [], classId: 'class-a', classIds: ['class-a'],
    });
    await setDoc(doc(db, 'students/student-b'), {
      schoolId: 'school-a', parentIds: ['parent-b'], teacherIds: [], classId: 'class-b', classIds: ['class-b'],
    });
    await setDoc(doc(db, 'students/student-other-school'), {
      schoolId: 'school-b', parentIds: ['parent-a'], teacherIds: [], classId: 'class-a', classIds: ['class-a'],
    });
    await setDoc(doc(db, 'classes/class-a'), { schoolId: 'school-a', active: true, teacherIds: [] });
    await setDoc(doc(db, 'classes/class-b'), { schoolId: 'school-a', teacherIds: [] });
    await setDoc(doc(db, 'classes/class-other-school'), { schoolId: 'school-b', teacherIds: ['teacher-a'] });
    await setDoc(doc(db, 'attendance/attendance-a'), { schoolId: 'school-a', studentId: 'student-a' });
    await setDoc(doc(db, 'attendance/attendance-b'), { schoolId: 'school-a', studentId: 'student-b' });
    await setDoc(doc(db, 'marks/marks-a'), { schoolId: 'school-a', studentId: 'student-a' });
    await setDoc(doc(db, 'marks/marks-b'), { schoolId: 'school-a', studentId: 'student-b' });
    await setDoc(doc(db, 'notifications/notice-a'), { schoolId: 'school-a', userId: 'parent-a', read: false });
    await setDoc(doc(db, 'notifications/notice-b'), { schoolId: 'school-a', userId: 'parent-b', read: false });
    await setDoc(doc(db, 'users/parent-a/announcementInbox/notice-a'), { schoolId: 'school-a', title: 'Family notice' });
    await setDoc(doc(db, 'aiConversations/convo-a'), { schoolId: 'school-a', userId: 'parent-a' });
    await setDoc(doc(db, 'aiConversations/convo-b'), { schoolId: 'school-a', userId: 'parent-b' });
    await setDoc(doc(db, 'aiConversations/convo-a/messages/message-a'), { role: 'assistant', content: 'Hello' });
    await setDoc(doc(db, 'schoolKnowledge/knowledge-a'), {
      schoolId: 'school-a', status: 'published', allowedRoles: ['parent', 'teacher'], title: 'School hours',
    });
    await setDoc(doc(db, 'schoolKnowledge/knowledge-admin'), {
      schoolId: 'school-a', status: 'published', allowedRoles: ['admin'], title: 'Admin note',
    });
    await setDoc(doc(db, 'schoolKnowledge/knowledge-other-school'), {
      schoolId: 'school-b', status: 'published', allowedRoles: ['parent'], title: 'Other school',
    });
  });
});

afterAll(async () => environment?.cleanup());

const asUser = (uid: string, role: string, schoolId = 'school-a') =>
  environment.authenticatedContext(uid, { role, school_id: schoolId }).firestore();

describe('Firestore school and relationship rules', () => {
  it('denies unauthenticated reads and writes', async () => {
    const db = environment.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'students/student-a')));
    await assertFails(getDoc(doc(db, 'classes/class-a')));
    await assertFails(setDoc(doc(db, 'students/unauthenticated'), { schoolId: 'school-a' }));
    await assertFails(setDoc(doc(db, 'attendance/unauthenticated'), { schoolId: 'school-a', studentId: 'student-a' }));
  });
  it('limits parents to linked students and that student’s marks/attendance', async () => {
    const db = asUser('parent-a', 'parent');
    await assertSucceeds(getDoc(doc(db, 'students/student-a')));
    await assertSucceeds(getDoc(doc(db, 'users/parent-a')));
    await assertFails(getDoc(doc(db, 'students/student-b')));
    await assertSucceeds(getDocs(query(collection(db, 'students'), where('schoolId', '==', 'school-a'), where('parentIds', 'array-contains', 'parent-a'))));
    await assertFails(getDocs(query(collection(db, 'students'), where('schoolId', '==', 'school-a'))));
    await assertFails(getDoc(doc(db, 'students/student-other-school')));
    await assertSucceeds(getDoc(doc(db, 'attendance/attendance-a')));
    await assertFails(getDoc(doc(db, 'attendance/attendance-b')));
    await assertSucceeds(getDoc(doc(db, 'marks/marks-a')));
    await assertFails(getDoc(doc(db, 'marks/marks-b')));
    await assertFails(setDoc(doc(db, 'attendance/parent-forged'), { schoolId: 'school-a', studentId: 'student-a' }));
    await assertFails(setDoc(doc(db, 'marks/parent-forged'), { schoolId: 'school-a', studentId: 'student-a' }));
  });

  it('limits teachers to assigned students and classes', async () => {
    const db = asUser('teacher-a', 'teacher');
    await assertSucceeds(getDoc(doc(db, 'students/student-a')));
    await assertFails(getDoc(doc(db, 'students/student-b')));
    await assertSucceeds(getDoc(doc(db, 'classes/class-a')));
    await assertFails(getDoc(doc(db, 'classes/class-b')));
    await assertFails(getDoc(doc(db, 'classes/class-other-school')));
    await assertFails(getDoc(doc(db, 'students/student-other-school')));
    await assertSucceeds(getDocs(query(collection(db, 'students'), where('schoolId', '==', 'school-a'), where('classId', '==', 'class-a'))));
    await assertSucceeds(getDoc(doc(db, 'attendance/attendance-a')));
    await assertFails(getDoc(doc(db, 'attendance/attendance-b')));
    await assertFails(getDoc(doc(db, 'marks/marks-b')));
    await assertSucceeds(getDoc(doc(db, 'marks/marks-a')));
    await assertFails(setDoc(doc(db, 'attendance/teacher-forged'), { schoolId: 'school-a', studentId: 'student-a' }));
    await assertFails(setDoc(doc(db, 'attendance/teacher-arbitrary'), { schoolId: 'school-a', studentId: 'student-b' }));
    await assertFails(setDoc(doc(db, 'marks/teacher-forged'), { schoolId: 'school-a', studentId: 'student-a' }));
    await assertFails(setDoc(doc(db, 'marks/teacher-arbitrary'), { schoolId: 'school-a', studentId: 'student-b' }));
    await assertSucceeds(getDoc(doc(asUser('teacher-b', 'teacher'), 'students/student-b')));
    await assertFails(getDoc(doc(asUser('teacher-a', 'teacher', 'school-b'), 'classes/class-a')));
  });

  it('allows admins within their school and denies cross-school records', async () => {
    const db = asUser('admin-a', 'admin');
    await assertSucceeds(getDoc(doc(db, 'students/student-a')));
    await assertSucceeds(getDoc(doc(db, 'classes/class-a')));
    await assertFails(getDoc(doc(db, 'students/student-other-school')));
    await assertFails(setDoc(doc(db, 'classes/forged'), { schoolId: 'school-a' }));
    await assertFails(setDoc(doc(db, 'announcements/forged'), { schoolId: 'school-a', status: 'published' }));
    await assertFails(setDoc(doc(db, 'users/teacher-a'), { schoolId: 'school-a', role: 'admin' }));
  });

  it('restricts inbox, notifications, conversations, and client writes', async () => {
    const db = asUser('parent-a', 'parent');
    await assertSucceeds(getDoc(doc(db, 'users/parent-a/announcementInbox/notice-a')));
    await assertFails(getDoc(doc(db, 'users/parent-b/announcementInbox/notice-a')));
    await assertSucceeds(getDoc(doc(db, 'notifications/notice-a')));
    await assertFails(getDoc(doc(db, 'notifications/notice-b')));
    await assertSucceeds(updateDoc(doc(db, 'notifications/notice-a'), { read: true }));
    await assertFails(updateDoc(doc(db, 'notifications/notice-a'), { title: 'Forged' }));
    await assertSucceeds(getDoc(doc(db, 'aiConversations/convo-a')));
    await assertFails(getDoc(doc(db, 'aiConversations/convo-b')));
    await assertSucceeds(getDoc(doc(db, 'aiConversations/convo-a/messages/message-a')));
    await assertFails(setDoc(doc(db, 'marks/forged'), { schoolId: 'school-a', studentId: 'student-a' }));
    await assertFails(setDoc(doc(db, 'aiConversations/convo-a'), { schoolId: 'school-a', userId: 'parent-a' }));
    await assertFails(getDoc(doc(db, 'communications/thread-a')));
    await assertFails(getDoc(doc(db, 'communications/thread-a/messages/message-a')));
    await assertFails(setDoc(doc(db, 'communications/thread-a/messages/forged'), { body: 'client write' }));
    await assertFails(getDoc(doc(db, 'aiConversations/convo-b/messages/message-a')));
    await assertSucceeds(getDoc(doc(db, 'schoolKnowledge/knowledge-a')));
    await assertFails(getDoc(doc(db, 'schoolKnowledge/knowledge-admin')));
    await assertFails(getDoc(doc(db, 'schoolKnowledge/knowledge-other-school')));
    await assertFails(updateDoc(doc(db, 'notifications/notice-b'), { read: true }));
  });

  it('limits school knowledge to published documents and allowed roles', async () => {
    const teacherDb = asUser('teacher-a', 'teacher');
    const adminDb = asUser('admin-a', 'admin');
    await assertSucceeds(getDoc(doc(teacherDb, 'schoolKnowledge/knowledge-a')));
    await assertFails(getDoc(doc(teacherDb, 'schoolKnowledge/knowledge-admin')));
    await assertSucceeds(getDoc(doc(adminDb, 'schoolKnowledge/knowledge-admin')));
    await assertFails(setDoc(doc(adminDb, 'schoolKnowledge/client-write'), {
      schoolId: 'school-a', status: 'published', allowedRoles: ['parent'],
    }));
  });
});
