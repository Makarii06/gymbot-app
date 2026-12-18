import os
import shutil
import uuid
from abc import ABC, abstractmethod
from typing import Tuple

from fastapi import HTTPException, UploadFile

from app.config import settings

ALLOWED_IMAGE_TYPES = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
}
ALLOWED_VIDEO_TYPES = {
    "video/mp4": "mp4",
    "video/quicktime": "mov",
    "video/webm": "webm",
}
MAX_FILE_SIZE_MB = 50
MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024
CHUNK_SIZE = 1024 * 1024


class StorageService(ABC):
    @abstractmethod
    async def save_exercise_media(self, upload_file: UploadFile) -> Tuple[str, str]:
        """Зберігає завантажений медіафайл та повертає (url, media_type)."""

    @abstractmethod
    def copy_media(self, url: str) -> str:
        """Створює фізичну незалежну копію медіафайлу та повертає новий url."""

    @abstractmethod
    def delete_media(self, url: str) -> None:
        """Видаляє медіафайл зі сховища, якщо він існує."""


class LocalStorageService(StorageService):
    def __init__(self, base_dir: str | None = None):
        self.base_dir = base_dir or settings.MEDIA_DIR
        self.exercises_dir = os.path.join(self.base_dir, "exercises")
        os.makedirs(self.exercises_dir, exist_ok=True)

    def _url_to_path(self, url: str) -> str:
        prefix = "/media/exercises/"
        if not url.startswith(prefix):
            raise HTTPException(status_code=400, detail="Некоректний шлях медіа")
        filename = os.path.basename(url[len(prefix):])
        return os.path.join(self.exercises_dir, filename)

    async def save_exercise_media(self, upload_file: UploadFile) -> Tuple[str, str]:
        content_type = upload_file.content_type or ""
        if content_type in ALLOWED_IMAGE_TYPES:
            media_type = "image"
            ext = ALLOWED_IMAGE_TYPES[content_type]
        elif content_type in ALLOWED_VIDEO_TYPES:
            media_type = "video"
            ext = ALLOWED_VIDEO_TYPES[content_type]
        else:
            raise HTTPException(status_code=400, detail=f"Непідтримуваний тип файлу: {content_type}")

        filename = f"{uuid.uuid4()}.{ext}"
        file_path = os.path.join(self.exercises_dir, filename)

        total_bytes = 0
        try:
            with open(file_path, "wb") as buffer:
                while True:
                    chunk = await upload_file.read(CHUNK_SIZE)
                    if not chunk:
                        break
                    total_bytes += len(chunk)
                    if total_bytes > MAX_FILE_SIZE_BYTES:
                        raise HTTPException(
                            status_code=413,
                            detail=f"Файл перевищує ліміт {MAX_FILE_SIZE_MB} MB",
                        )
                    buffer.write(chunk)
        except Exception:
            if os.path.exists(file_path):
                os.remove(file_path)
            raise

        return f"/media/exercises/{filename}", media_type

    def copy_media(self, url: str) -> str:
        src_path = self._url_to_path(url)
        if not os.path.exists(src_path):
            return url
        _, ext = os.path.splitext(src_path)
        new_filename = f"{uuid.uuid4()}{ext}"
        dst_path = os.path.join(self.exercises_dir, new_filename)
        shutil.copy2(src_path, dst_path)
        return f"/media/exercises/{new_filename}"

    def delete_media(self, url: str) -> None:
        try:
            file_path = self._url_to_path(url)
        except HTTPException:
            return
        if os.path.exists(file_path):
            os.remove(file_path)


_default_storage: StorageService | None = None


def get_storage() -> StorageService:
    global _default_storage
    if _default_storage is None:
        _default_storage = LocalStorageService()
    return _default_storage
