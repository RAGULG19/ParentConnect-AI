from typing import Annotated

from fastapi import APIRouter, Depends

from app.api.deps import current_user
from app.schemas.auth import CurrentUser

router = APIRouter()


@router.get("/me", response_model=CurrentUser)
async def profile(user: Annotated[CurrentUser, Depends(current_user)]):
    return user
