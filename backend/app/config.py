from __future__ import annotations

import base64
import binascii
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "Media Downloader API"
    env: str = "development"
    api_key: str = ""
    cors_origins: str = "http://localhost:3000,http://localhost:3001,http://127.0.0.1:3000,http://127.0.0.1:3001"
    download_dir: str = "tmp/downloads"
    runtime_dir: str = "tmp/runtime"
    file_ttl_minutes: int = 60
    cleanup_interval_seconds: int = 300
    max_concurrent_jobs: int = 4
    youtube_cookie_file_path: str = ""
    youtube_cookies: str = ""
    youtube_cookies_b64: str = ""
    youtube_extractor_args: str = ""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    def get_youtube_cookie_file(self) -> str | None:
        configured_path = self.youtube_cookie_file_path.strip()
        if configured_path:
            return configured_path

        cookie_text = self.youtube_cookies
        encoded_cookie_text = self.youtube_cookies_b64.strip()
        if not cookie_text and encoded_cookie_text:
            try:
                cookie_text = base64.b64decode(encoded_cookie_text).decode("utf-8")
            except (binascii.Error, UnicodeDecodeError) as exc:
                raise ValueError("YOUTUBE_COOKIES_B64 is not valid base64-encoded text.") from exc

        cookie_text = cookie_text.strip()
        if not cookie_text:
            return None

        runtime_dir = Path(self.runtime_dir)
        runtime_dir.mkdir(parents=True, exist_ok=True)
        cookie_file = runtime_dir / "youtube-cookies.txt"
        cookie_file.write_text(cookie_text, encoding="utf-8", newline="\n")
        return str(cookie_file)

    @property
    def youtube_extractor_args_map(self) -> dict[str, list[str]]:
        raw = self.youtube_extractor_args.strip()
        if not raw:
            return {}

        if raw.startswith("youtube:"):
            raw = raw.split(":", 1)[1]

        parsed: dict[str, list[str]] = {}
        for segment in raw.split(";"):
            segment = segment.strip()
            if not segment:
                continue

            key, separator, value = segment.partition("=")
            normalized_key = key.strip().replace("-", "_")
            if not normalized_key:
                continue

            values = [item.strip() for item in value.split(",") if item.strip()] if separator else []
            parsed[normalized_key] = values

        return parsed


settings = Settings()
