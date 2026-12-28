from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from enum import Enum


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class MediaKind(str, Enum):
    mp3 = "mp3"
    video = "video"


class PlatformKind(str, Enum):
    auto = "auto"
    youtube = "youtube"
    facebook = "facebook"
    instagram = "instagram"
    tiktok = "tiktok"
    pinterest = "pinterest"


class JobStatus(str, Enum):
    queued = "queued"
    running = "running"
    completed = "completed"
    failed = "failed"


@dataclass
class DownloadJob:
    id: str
    url: str
    kind: MediaKind
    platform: PlatformKind = PlatformKind.auto
    audio_bitrate: int | None = None
    video_height: int | None = None
    status: JobStatus = JobStatus.queued
    progress: float = 0.0
    message: str | None = "Queued"
    error: str | None = None
    file_name: str | None = None
    file_path: str | None = None
    created_at: datetime = field(default_factory=utc_now)
    updated_at: datetime = field(default_factory=utc_now)
    expires_at: datetime | None = None

    def touch(self) -> None:
        self.updated_at = utc_now()

    def set_ttl(self, ttl_minutes: int) -> None:
        self.expires_at = utc_now() + timedelta(minutes=ttl_minutes)


@dataclass
class ScanRecord:
    id: str
    value: str
    created_at: datetime = field(default_factory=utc_now)


@dataclass
class ScannerBox:
    name: str
    scans: list[ScanRecord] = field(default_factory=list)
    created_at: datetime = field(default_factory=utc_now)
    updated_at: datetime = field(default_factory=utc_now)

    def touch(self) -> None:
        self.updated_at = utc_now()

                                    
