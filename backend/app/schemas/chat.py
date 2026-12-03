from pydantic import BaseModel, Field


class ChatTurn(BaseModel):
    role: str = Field(pattern="^(user|assistant)$")
    text: str = Field(min_length=1, max_length=4000)


class ChatRequest(BaseModel):
    question: str = Field(min_length=1, max_length=4000)
    conversation_id: str = Field(min_length=8, max_length=100, pattern="^[a-zA-Z0-9_-]+$")
    locale: str = Field(default="en", pattern="^(en|ta)$")
