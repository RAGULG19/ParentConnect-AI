import asyncio
import unittest
from unittest.mock import Mock, patch

from fastapi import HTTPException

from app.api.routes import communications
from app.schemas.auth import CurrentUser
from app.schemas.data import CommunicationMessageInput


class Snapshot:
    def __init__(self, document_id: str, data: dict | None):
        self.id = document_id
        self.exists = data is not None
        self._data = data

    def to_dict(self):
        return self._data


class CommunicationTests(unittest.TestCase):
    def setUp(self):
        self.parent = CurrentUser(uid="parent-a", role="parent", school_id="school-a", student_ids=["student-a"])
        self.thread_id = communications._thread_id("school-a", "student-a", "parent-a", "teacher-a")
        self.db, self.batch, self.message_ref = self._parent_db({
            "schoolId": "school-a", "status": "active", "classId": "class-a",
            "parentIds": ["parent-a"], "name": "Fictional Student",
        })

    def test_parent_can_message_only_the_active_teacher_of_a_linked_student(self):
        item = CommunicationMessageInput(
            student_id="student-a", contact_user_id="teacher-a", body="Please share the homework details.",
        )
        with patch.object(communications, "firestore_client", return_value=self.db), \
             patch.object(communications, "record_audit") as audit:
            result = asyncio.run(communications.send_message(self.thread_id, item, self.parent))

        self.assertEqual(result["body"], "Please share the homework details.")
        self.batch.commit.assert_called_once()
        writes = [call.args for call in self.batch.set.call_args_list]
        message_write = next(data for ref, data in writes if ref is self.message_ref)
        self.assertEqual(message_write["body"], item.body)
        notification = next(data for ref, data in writes if ref is not self.message_ref and "userId" in data)
        self.assertEqual(notification["userId"], "teacher-a")
        self.assertNotIn(item.body, notification["body"])
        audit.assert_called_once_with(self.db, self.parent, "communication.message_sent", "communications", self.thread_id)

    def test_unlinked_parent_cannot_read_or_send_a_message(self):
        self.db, self.batch, _ = self._parent_db({
            "schoolId": "school-a", "status": "active", "classId": "class-a",
            "parentIds": ["parent-b"], "name": "Fictional Student",
        })
        with patch.object(communications, "firestore_client", return_value=self.db):
            with self.assertRaises(HTTPException) as result:
                asyncio.run(communications.list_messages(self.thread_id, self.parent))
            self.assertEqual(result.exception.status_code, 404)

            with self.assertRaises(HTTPException) as send_result:
                asyncio.run(communications.send_message(
                    self.thread_id,
                    CommunicationMessageInput(student_id="student-a", contact_user_id="teacher-a", body="Hello"),
                    self.parent,
                ))
            self.assertEqual(send_result.exception.status_code, 404)
        self.batch.commit.assert_not_called()

    def test_parent_cannot_message_a_teacher_outside_the_student_class(self):
        self.db, self.batch, _ = self._parent_db(
            {"schoolId": "school-a", "status": "active", "classId": "class-a", "parentIds": ["parent-a"]},
            teacher_data={"schoolId": "school-a", "role": "teacher", "active": True, "classIds": ["class-b"]},
        )
        with patch.object(communications, "firestore_client", return_value=self.db):
            with self.assertRaises(HTTPException) as result:
                asyncio.run(communications.send_message(
                    self.thread_id,
                    CommunicationMessageInput(student_id="student-a", contact_user_id="teacher-a", body="Hello"),
                    self.parent,
                ))
        self.assertEqual(result.exception.status_code, 404)
        self.batch.commit.assert_not_called()

    def test_assigned_teacher_can_reply_to_a_linked_parent(self):
        teacher = CurrentUser(uid="teacher-a", role="teacher", school_id="school-a", class_ids=["class-a"])
        db, batch = self._teacher_db()
        with patch.object(communications, "firestore_client", return_value=db), \
             patch.object(communications, "record_audit"):
            result = asyncio.run(communications.send_message(
                self.thread_id,
                CommunicationMessageInput(student_id="student-a", contact_user_id="parent-a", body="The reading is pages 12 to 18."),
                teacher,
            ))
        self.assertEqual(result["sender_uid"], "teacher-a")
        self.assertEqual(result["body"], "The reading is pages 12 to 18.")
        batch.commit.assert_called_once()
        notifications = [data for ref, data in (call.args for call in batch.set.call_args_list) if data.get("type") == "MESSAGE"]
        self.assertEqual(notifications[0]["userId"], "parent-a")

    def test_administrators_cannot_read_direct_parent_teacher_messages(self):
        admin = CurrentUser(uid="admin-a", role="admin", school_id="school-a")
        with self.assertRaises(HTTPException) as result:
            communications._eligible_contacts(self.db, admin)
        self.assertEqual(result.exception.status_code, 403)

    @staticmethod
    def _parent_db(student_data: dict, teacher_data: dict | None = None):
        student_ref = Mock()
        student_ref.get.return_value = Snapshot("student-a", student_data)
        students = Mock()
        students.document.return_value = student_ref

        class_ref = Mock()
        class_ref.get.return_value = Snapshot("class-a", {"schoolId": "school-a", "active": True})
        classes = Mock()
        classes.document.return_value = class_ref

        teacher = Snapshot("teacher-a", teacher_data or {
            "schoolId": "school-a", "role": "teacher", "active": True,
            "classIds": ["class-a"], "displayName": "Fictional Teacher",
        })
        teacher_query = Mock()
        teacher_query.where.return_value = teacher_query
        teacher_query.limit.return_value.stream.return_value = [teacher]
        users = Mock()
        users.where.return_value = teacher_query

        thread_snapshot = Mock(exists=False)
        thread_ref = Mock()
        thread_ref.get.return_value = thread_snapshot
        messages = Mock()
        message_ref = Mock(id="message-a")
        messages.document.return_value = message_ref
        thread_ref.collection.return_value = messages
        thread_query = Mock()
        thread_query.where.return_value = thread_query
        thread_query.limit.return_value.stream.return_value = []
        communications_collection = Mock()
        communications_collection.where.return_value = thread_query
        communications_collection.document.return_value = thread_ref

        notifications = Mock()
        notifications.document.return_value = Mock(id="notification-a")
        collections = {
            "students": students,
            "classes": classes,
            "users": users,
            "communications": communications_collection,
            "notifications": notifications,
        }
        db = Mock()
        db.collection.side_effect = lambda name: collections[name]
        batch = Mock()
        db.batch.return_value = batch
        return db, batch, message_ref

    @staticmethod
    def _teacher_db():
        class_row = Snapshot("class-a", {"schoolId": "school-a", "active": True})
        class_query = Mock()
        class_query.limit.return_value.stream.return_value = [class_row]
        class_query.where.return_value = class_query
        classes = Mock()
        classes.where.return_value = class_query

        student = Snapshot("student-a", {
            "schoolId": "school-a", "status": "active", "classId": "class-a",
            "parentIds": ["parent-a"], "name": "Fictional Student",
        })
        roster_query = Mock()
        roster_query.where.return_value = roster_query
        roster_query.limit.return_value.stream.return_value = [student]
        students = Mock()
        students.where.return_value = roster_query

        parent_ref = Mock()
        parent_ref.get.return_value = Snapshot("parent-a", {
            "schoolId": "school-a", "role": "parent", "active": True, "displayName": "Fictional Parent",
        })
        users = Mock()
        users.document.return_value = parent_ref

        thread_ref = Mock()
        thread_ref.get.return_value = Mock(exists=False)
        messages = Mock()
        messages.document.return_value = Mock(id="message-teacher")
        thread_ref.collection.return_value = messages
        thread_query = Mock()
        thread_query.where.return_value = thread_query
        thread_query.limit.return_value.stream.return_value = []
        communications_collection = Mock()
        communications_collection.where.return_value = thread_query
        communications_collection.document.return_value = thread_ref
        notifications = Mock()
        notifications.document.return_value = Mock(id="notification-teacher")

        collections = {
            "classes": classes, "students": students, "users": users,
            "communications": communications_collection, "notifications": notifications,
        }
        db = Mock()
        db.collection.side_effect = lambda name: collections[name]
        batch = Mock()
        db.batch.return_value = batch
        return db, batch
