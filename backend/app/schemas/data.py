from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class RecordBase(BaseModel):
    model_config = ConfigDict(extra="forbid")


class StudentCreate(RecordBase):
    admission_number: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=120)
    class_id: str = Field(min_length=1, max_length=80)
    section: str = Field(default="", max_length=40)
    date_of_birth: date | None = None
    parent_ids: list[str] = Field(default_factory=list, max_length=10)
    teacher_ids: list[str] = Field(default_factory=list, max_length=20)
    profile_photo: str | None = Field(default=None, max_length=1000)


class StudentPatch(RecordBase):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    class_id: str | None = Field(default=None, min_length=1, max_length=80)
    section: str | None = Field(default=None, max_length=40)
    parent_ids: list[str] | None = Field(default=None, max_length=10)
    teacher_ids: list[str] | None = Field(default=None, max_length=20)
    profile_photo: str | None = Field(default=None, max_length=1000)
    status: Literal["active", "inactive"] | None = None


class AttendanceInput(RecordBase):
    student_id: str
    date: date
    status: Literal["present", "absent", "leave"]
    subject: str | None = Field(default=None, max_length=100)


class MarkInput(RecordBase):
    student_id: str
    exam_id: str = Field(min_length=1, max_length=100)
    subject: str = Field(min_length=1, max_length=100)
    marks_obtained: float = Field(ge=0)
    maximum_marks: float = Field(gt=0)
    grade: str | None = Field(default=None, max_length=10)

    @model_validator(mode="after")
    def marks_in_range(self):
        if self.marks_obtained > self.maximum_marks:
            raise ValueError("marks_obtained cannot exceed maximum_marks")
        return self


class AnnouncementInput(RecordBase):
    title: str = Field(min_length=1, max_length=160)
    content: str = Field(min_length=1, max_length=10000)
    category: Literal["general", "exam", "holiday", "event", "fee", "emergency"] = "general"
    priority: Literal["normal", "important", "urgent"] = "normal"
    target_audience: list[Literal["parent", "teacher", "admin"]] = Field(default_factory=lambda: ["parent", "teacher"])
    class_ids: list[str] = Field(default_factory=list, max_length=100)
    expires_at: datetime | None = None


class KnowledgeInput(RecordBase):
    title: str = Field(min_length=1, max_length=200)
    content: str = Field(min_length=1, max_length=12000)
    category: Literal["fees", "exams", "holidays", "attendance", "rules", "transport", "events", "general", "emergency"] = "general"
    language: Literal["en", "ta"] = "en"
    tags: list[str] = Field(default_factory=list, max_length=30)
    allowed_roles: list[Literal["parent", "teacher", "admin"]] = Field(default_factory=lambda: ["parent", "teacher", "admin"])
    status: Literal["draft", "published"] = "published"
    effective_until: datetime | None = None


class ExamInput(RecordBase):
    title: str = Field(min_length=1, max_length=160)
    subject: str = Field(min_length=1, max_length=100)
    starts_at: datetime
    room: str | None = Field(default=None, max_length=80)
    syllabus: str | None = Field(default=None, max_length=4000)
    class_ids: list[str] = Field(default_factory=list, max_length=100)


class ExamPatch(RecordBase):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    subject: str | None = Field(default=None, min_length=1, max_length=100)
    starts_at: datetime | None = None
    room: str | None = Field(default=None, max_length=80)
    syllabus: str | None = Field(default=None, max_length=4000)
    class_ids: list[str] | None = Field(default=None, max_length=100)


class UserInvite(RecordBase):
    email: str = Field(min_length=5, max_length=254, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
    display_name: str = Field(min_length=1, max_length=120)
    role: Literal["parent", "teacher"]
    student_ids: list[str] = Field(default_factory=list, max_length=20)
    class_ids: list[str] = Field(default_factory=list, max_length=20)


class UserPatch(RecordBase):
    active: bool | None = None
    student_ids: list[str] | None = Field(default=None, max_length=20)
    class_ids: list[str] | None = Field(default=None, max_length=20)


class CommunicationMessageInput(RecordBase):
    student_id: str = Field(min_length=1, max_length=80)
    contact_user_id: str = Field(min_length=1, max_length=128)
    body: str = Field(min_length=1, max_length=5000)

    @field_validator("body")
    @classmethod
    def message_body_is_not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Message cannot be blank")
        return value


class ClassInput(RecordBase):
    class_id: str = Field(min_length=1, max_length=80, pattern="^[a-zA-Z0-9_-]+$")
    name: str = Field(min_length=1, max_length=80)
    grade: str = Field(min_length=1, max_length=40)
    section: str = Field(default="", max_length=40)


class ClassPatch(RecordBase):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    grade: str | None = Field(default=None, min_length=1, max_length=40)
    section: str | None = Field(default=None, max_length=40)


class MarkRead(BaseModel):
    id: str
    studentId: str
    examId: str
    subject: str
    marksObtained: float
    maximumMarks: float
    grade: str | None = None
    schoolId: str
