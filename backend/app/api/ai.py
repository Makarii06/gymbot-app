from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.database import get_db
from app.models import User
from app.schemas import (
    AiCommandRequest,
    AiCommandResponse,
    AiGenerateExerciseMediaRequest,
    AiTranscribeResponse,
    AiWorkspaceRequest,
    AiWorkspaceResponse,
)
from app.services.ai_assistant import run_ai_command, run_ai_workspace, transcribe_audio
from app.services.ai_media import generate_exercise_media

router = APIRouter(prefix="/api/ai", tags=["AI Assistant"])

MAX_AUDIO_BYTES = 15 * 1024 * 1024  # 15 MB


@router.post("/transcribe", response_model=AiTranscribeResponse)
async def ai_transcribe(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    audio_bytes = await file.read()
    if len(audio_bytes) > MAX_AUDIO_BYTES:
        raise HTTPException(
            status_code=413,
            detail="Аудіофайл перевищує ліміт 15 МБ",
        )
    text = await transcribe_audio(
        db,
        current_user,
        audio_bytes,
        file.content_type or "audio/webm",
    )
    return AiTranscribeResponse(text=text)


@router.post("/command", response_model=AiCommandResponse)
async def ai_command(
    payload: AiCommandRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return await run_ai_command(
        db,
        current_user,
        payload.text,
        today=payload.today,
    )


@router.post("/workspace", response_model=AiWorkspaceResponse)
async def ai_workspace(
    payload: AiWorkspaceRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return await run_ai_workspace(
        db,
        current_user,
        payload.text,
        model=payload.model,
        today=payload.today,
        current_drafts=payload.current_drafts,
    )


@router.post("/generate-exercise-media")
async def ai_generate_exercise_media(
    payload: AiGenerateExerciseMediaRequest,
    current_user: User = Depends(get_current_user),
):
    media_bytes, mime_type, filename = await generate_exercise_media(
        payload.name,
        description=payload.description,
        details=payload.details,
        primary_muscles=payload.primary_muscles,
        mode=payload.mode,
        duration_sec=payload.duration_sec,
    )
    return Response(
        content=media_bytes,
        media_type=mime_type,
        headers={"X-Generated-Filename": filename},
    )
