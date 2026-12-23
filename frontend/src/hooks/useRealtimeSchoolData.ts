import { useEffect, useState } from 'react';
import { collection, doc, getDoc, limit, onSnapshot, query, where } from 'firebase/firestore';
import { useAuth } from '../app/AuthProvider';
import { auth } from '../lib/firebaseAuth';
import { db } from '../lib/firebaseFirestore';
import type { Announcement, Attendance, Mark, Notification, Role, Student } from '../types/models';

type LiveState = { students: Student[]; attendance: Attendance[]; marks: Mark[]; announcements: Announcement[]; notifications: Notification[]; loading: boolean; error: string | null; configured: boolean };
const empty: LiveState = { students: [], attendance: [], marks: [], announcements: [], notifications: [], loading: true, error: null, configured: Boolean(db) };

export function useRealtimeSchoolData(role: Role | null): LiveState {
  const { user } = useAuth();
  const userUid = user?.uid;
  const [state, setState] = useState<LiveState>(empty);
  useEffect(() => {
    const firestore = db;
    const currentUser = userUid ? auth?.currentUser : null;
    if (!firestore || !currentUser || !role) { setState({ ...empty, loading: false, error: firestore ? null : 'Firebase is not configured.' }); return; }
    let studentRows: Student[] = []; let attendanceRows: Attendance[] = []; let markRows: Mark[] = [];
    let studentLoading = true; const nestedUnsubs: Array<() => void> = [];
    const update = (patch: Partial<LiveState>) => setState(current => ({ ...current, ...patch, loading: studentLoading }));
    let cancelled = false;
    currentUser.getIdTokenResult().then(async token => {
      if (cancelled) return;
      const school = String(token.claims.school_id || '');
      if (!school) { update({ error: 'Your account is missing its school assignment.' }); studentLoading = false; update({ loading: false }); return; }
      let teacherClassIds: string[] = [];
      if (role === 'teacher') {
        const profile = await getDoc(doc(firestore, 'users', currentUser.uid));
        const profileData = profile.data();
        if (!profile.exists() || profileData?.schoolId !== school || profileData?.role !== 'teacher') {
          throw new Error('Your trusted teacher profile could not be verified.');
        }
        teacherClassIds = Array.isArray(profileData.classIds)
          ? [...new Set(profileData.classIds.filter((value: unknown): value is string => typeof value === 'string'))].slice(0, 20)
          : [];
      }
      let studentQuery = query(collection(firestore, 'students'), where('schoolId', '==', school), limit(100));
      if (role === 'parent') studentQuery = query(collection(firestore, 'students'), where('schoolId', '==', school), where('parentIds', 'array-contains', currentUser.uid), limit(20));
      if (role === 'teacher' && teacherClassIds.length) studentQuery = query(collection(firestore, 'students'), where('schoolId', '==', school), where('classId', 'in', teacherClassIds), limit(100));
      const unsubscribeStudents = role === 'teacher' && !teacherClassIds.length ? () => undefined : onSnapshot(studentQuery, snapshot => {
        studentRows = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Student));
        update({ students: studentRows, error: null });
        studentLoading = false; update({ loading: false });
        nestedUnsubs.splice(0).forEach(unsubscribe => unsubscribe()); attendanceRows = []; markRows = [];
        if (role === 'parent' || role === 'teacher') {
          for (const student of studentRows.slice(0, 20)) {
            const byStudent = (name: string) => query(collection(firestore, name), where('schoolId', '==', school), where('studentId', '==', student.id), limit(200));
            nestedUnsubs.push(onSnapshot(byStudent('attendance'), snap => {
              attendanceRows = [...attendanceRows.filter(row => row.studentId !== student.id), ...snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Attendance))]; update({ attendance: attendanceRows });
            }, () => update({ error: 'Could not load attendance updates.' })));
            nestedUnsubs.push(onSnapshot(byStudent('marks'), snap => {
              markRows = [...markRows.filter(row => row.studentId !== student.id), ...snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Mark))]; update({ marks: markRows });
            }, () => update({ error: 'Could not load marks updates.' })));
          }
        }
        if (role === 'admin') {
          nestedUnsubs.push(onSnapshot(query(collection(firestore, 'attendance'), where('schoolId', '==', school), limit(500)), snap => update({ attendance: snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Attendance)) }), () => update({ error: 'Could not load attendance updates.' })));
          nestedUnsubs.push(onSnapshot(query(collection(firestore, 'marks'), where('schoolId', '==', school), limit(500)), snap => update({ marks: snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Mark)) }), () => update({ error: 'Could not load marks updates.' })));
        }
      }, () => { studentLoading = false; update({ loading: false, error: 'Could not load school records. Check Firestore Rules and indexes.' }); });
      if (role === 'teacher' && !teacherClassIds.length) {
        studentLoading = false;
        update({ students: [], attendance: [], marks: [], error: null });
      }
      nestedUnsubs.push(unsubscribeStudents);
      const announcementQuery = role === 'admin'
        ? query(collection(firestore, 'announcements'), where('schoolId', '==', school), where('status', '==', 'published'), limit(50))
        : query(collection(firestore, 'users', currentUser.uid, 'announcementInbox'), limit(50));
      nestedUnsubs.push(onSnapshot(announcementQuery, snap => update({ announcements: snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Announcement)) }), () => update({ error: 'Could not load announcements.' })));
      nestedUnsubs.push(onSnapshot(query(collection(firestore, 'notifications'), where('schoolId', '==', school), where('userId', '==', currentUser.uid), limit(50)), snap => update({ notifications: snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Notification)) }), () => update({ error: 'Could not load notifications.' })));
    }).catch(() => { studentLoading = false; update({ loading: false, error: 'Could not verify your account with Firebase.' }); });
    return () => { cancelled = true; nestedUnsubs.splice(0).forEach(unsubscribe => unsubscribe()); };
  }, [role, userUid]);
  return state;
}
