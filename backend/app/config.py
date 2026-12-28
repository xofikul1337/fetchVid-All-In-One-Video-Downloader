from __future__ import annotations

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "Media Downloader API"
    env: str = "development"
    api_key: str = ""
    cors_origins: str = "http://localhost:3000,http://localhost:3001,http://127.0.0.1:3000,http://127.0.0.1:3001"
    download_dir: str = "tmp/downloads"
    scanner_store_file: str = "data/scanner-boxes.json"
    file_ttl_minutes: int = 1
    cleanup_interval_seconds: int = 30
    max_concurrent_jobs: int = 4
    probe_timeout_seconds: int = 15

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


settings = Settings()
