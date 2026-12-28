from __future__ import annotations

from datetime import datetime
from urllib.parse import urlparse

from pydantic import BaseModel, Field, HttpUrl, model_validator

from .models import JobStatus, MediaKind, PlatformKind


class ProbeRequest(BaseModel):
    url: HttpUrl
    platform: PlatformKind = PlatformKind.auto


class ProbeResponse(BaseModel):
    platform_detected: PlatformKind
    title: str
    duration_seconds: int | None = None
    thumbnail: str | None = None
    thumbnail_proxy_url: str | None = None
    audio_bitrates: list[int]
    video_qualities: list[int]


class CreateJobRequest(BaseModel):
    url: HttpUrl
    platform: PlatformKind = PlatformKind.auto
    kind: MediaKind
    audio_bitrate: int | None = Field(default=192, ge=64, le=320)
    video_height: int | None = Field(default=1080, ge=144, le=4320)

    @model_validator(mode="after")
    def validate_fields(self) -> "CreateJobRequest":
        if self.kind == MediaKind.mp3:
            self.video_height = None
            if self.audio_bitrate is None:
                self.audio_bitrate = 192
        else:
            self.audio_bitrate = None
            if self.video_height is None:
                self.video_height = 1080
        return self


class JobResponse(BaseModel):
    id: str
    platform: PlatformKind
    kind: MediaKind
    status: JobStatus
    progress: float
    message: str | None = None
    error: str | None = None
    file_name: str | None = None
    download_url: str | None = None
    created_at: datetime
    updated_at: datetime


class ScannerSubmitRequest(BaseModel):
    value: str = Field(..., min_length=1, max_length=2048)

    @model_validator(mode="after")
    def validate_url(self) -> "ScannerSubmitRequest":
        parsed = urlparse(self.value.strip())
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError("Scanner accepts only http(s) URLs.")
        self.value = self.value.strip()
        return self


class ScannerScanResponse(BaseModel):
    id: str
    value: str
    created_at: datetime


class ScannerBoxResponse(BaseModel):
    name: str
    combined_value: str = ""
    created_at: datetime
    updated_at: datetime
    scans: list[ScannerScanResponse] = Field(default_factory=list)
