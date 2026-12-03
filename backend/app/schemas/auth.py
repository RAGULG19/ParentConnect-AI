from typing import Literal

from pydantic import BaseModel, Field

Role = Literal["parent", "teacher", "admin"]


class CurrentUser(BaseModel):
    uid: str
    role: Role
    school_id: str
    email: str | None = None
    student_ids: list[str] = Field(default_factory=list)
    class_ids: list[str] = Field(default_factory=list)
