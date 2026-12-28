from typing import Optional
from pydantic import computed_field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    POSTGRES_USER: str = "gymbot2_user"
    POSTGRES_PASSWORD: str = "gymbot2_pass"
    POSTGRES_DB: str = "gymbot2_db"
    DATABASE_URL_OVERRIDE: Optional[str] = None

    BOT_TOKEN: str = ""
    BOT_USERNAME: str = "My_GYM_Program_bot"
    MEDIA_DIR: str = "/app/media"
    REDIS_URL: str = "redis://redis:6379/0"
    INTERNAL_API_SECRET: str = "gymbot-internal-dev-secret"
    INIT_DATA_MAX_AGE_SECONDS: int = 86400
    SYSTEM_ADMIN_TG_IDS: str = "572430509"
    DEV_AUTH_BYPASS: bool = False
    SQL_ECHO: bool = False

    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.5-flash-lite"
    GEMINI_TRANSCRIBE_MODEL: str = "gemini-transcribe-1"
    GEMINI_IMAGE_MODEL: str = "gemini-nano-banana-2.1"
    GEMINI_VIDEO_MODEL: str = "gemini-omni-1.2-flash"

    @computed_field
    @property
    def DATABASE_URL(self) -> str:
        if self.DATABASE_URL_OVERRIDE:
            return self.DATABASE_URL_OVERRIDE
        return f"postgresql+asyncpg://{self.POSTGRES_USER}:{self.POSTGRES_PASSWORD}@db:5432/{self.POSTGRES_DB}"

    @property
    def admin_tg_ids(self) -> set[int]:
        ids: set[int] = set()
        for part in self.SYSTEM_ADMIN_TG_IDS.split(","):
            part = part.strip()
            if part.isdigit():
                ids.add(int(part))
        return ids

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")


settings = Settings()
