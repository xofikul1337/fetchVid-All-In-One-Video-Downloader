from __future__ import annotations

import threading
import uuid
from datetime import datetime

from .models import DownloadJob, JobStatus, MediaKind, PlatformKind, utc_now


class JobStore:
    def __init__(self) -> None:
        self._jobs: dict[str, DownloadJob] = {}
        self._lock = threading.Lock()

    def create_job(
        self,
        *,
        url: str,
        platform: PlatformKind = PlatformKind.auto,
        kind: MediaKind,
        audio_bitrate: int | None = None,
        video_height: int | None = None,
    ) -> DownloadJob:
        job_id = uuid.uuid4().hex[:12]
        job = DownloadJob(
            id=job_id,
            url=url,
            platform=platform,
            kind=kind,
            audio_bitrate=audio_bitrate,
            video_height=video_height,
        )
        with self._lock:
            self._jobs[job_id] = job
        return job

    def get(self, job_id: str) -> DownloadJob | None:
        with self._lock:
            return self._jobs.get(job_id)

    def all(self) -> list[DownloadJob]:
        with self._lock:
            return list(self._jobs.values())

    def remove(self, job_id: str) -> None:
        with self._lock:
            self._jobs.pop(job_id, None)

    def mark_running(self, job_id: str) -> None:
        with self._lock:
            job = self._jobs[job_id]
            job.status = JobStatus.running
            job.message = "Downloading media"
            job.touch()

    def update_progress(self, job_id: str, progress: float, message: str | None = None) -> None:
        with self._lock:
            job = self._jobs[job_id]
            job.progress = max(0.0, min(100.0, progress))
            if message:
                job.message = message
            job.touch()

    def mark_completed(self, job_id: str, *, file_name: str, file_path: str, ttl_minutes: int) -> None:
        with self._lock:
            job = self._jobs[job_id]
            job.status = JobStatus.completed
            job.progress = 100.0
            job.file_name = file_name
            job.file_path = file_path
            job.message = "Ready for download"
            job.set_ttl(ttl_minutes)
            job.touch()

    def mark_failed(self, job_id: str, error: str) -> None:
        with self._lock:
            job = self._jobs[job_id]
            job.status = JobStatus.failed
            job.error = error
            job.message = "Job failed"
            job.touch()

    def expired_jobs(self, at: datetime | None = None) -> list[DownloadJob]:
        moment = at or utc_now()
        with self._lock:
            return [
                job
                for job in self._jobs.values()
                if job.expires_at is not None and job.expires_at <= moment
            ]
