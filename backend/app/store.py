from __future__ import annotations

import asyncio
import json
import threading
import uuid
from datetime import datetime
from pathlib import Path

from .models import DownloadJob, JobStatus, MediaKind, PlatformKind, ScanRecord, ScannerBox, utc_now


class JobStore:
    def __init__(self, *, scanner_store_file: str) -> None:
        self._jobs: dict[str, DownloadJob] = {}
        self._scanner_boxes: dict[str, ScannerBox] = {}
        self._scanner_subscribers: dict[str, set[asyncio.Queue[ScannerBox]]] = {}
        self._scanner_store_file = Path(scanner_store_file)
        self._lock = threading.Lock()
        self._load_scanner_boxes()

    def _clone_box(self, box: ScannerBox) -> ScannerBox:
        return ScannerBox(
            name=box.name,
            scans=list(box.scans),
            created_at=box.created_at,
            updated_at=box.updated_at,
        )

    def _load_scanner_boxes(self) -> None:
        if not self._scanner_store_file.exists():
            return

        try:
            raw = json.loads(self._scanner_store_file.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return

        boxes: dict[str, ScannerBox] = {}
        for item in raw.get("boxes", []):
            name = str(item.get("name", "")).strip()
            if not name:
                continue
            scans = [
                ScanRecord(
                    id=str(scan.get("id", uuid.uuid4().hex[:12])),
                    value=str(scan.get("value", "")).strip(),
                    created_at=datetime.fromisoformat(scan["created_at"]),
                )
                for scan in item.get("scans", [])
                if str(scan.get("value", "")).strip() and scan.get("created_at")
            ]
            boxes[name] = ScannerBox(
                name=name,
                scans=scans,
                created_at=datetime.fromisoformat(item["created_at"]) if item.get("created_at") else utc_now(),
                updated_at=datetime.fromisoformat(item["updated_at"]) if item.get("updated_at") else utc_now(),
            )
        self._scanner_boxes = boxes

    def _save_scanner_boxes(self) -> None:
        self._scanner_store_file.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "boxes": [
                {
                    "name": box.name,
                    "created_at": box.created_at.isoformat(),
                    "updated_at": box.updated_at.isoformat(),
                    "scans": [
                        {
                            "id": record.id,
                            "value": record.value,
                            "created_at": record.created_at.isoformat(),
                        }
                        for record in box.scans
                    ],
                }
                for box in self._scanner_boxes.values()
            ]
        }
        self._scanner_store_file.write_text(json.dumps(payload, indent=2), encoding="utf-8")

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

    def ensure_scanner_box(self, name: str) -> ScannerBox:
        with self._lock:
            box = self._scanner_boxes.get(name)
            if box is None:
                box = ScannerBox(name=name)
                self._scanner_boxes[name] = box
                self._save_scanner_boxes()
            return self._clone_box(box)

    def get_scanner_box(self, name: str) -> ScannerBox | None:
        with self._lock:
            box = self._scanner_boxes.get(name)
            return self._clone_box(box) if box else None

    def record_scan(self, name: str, value: str) -> ScannerBox:
        clean_value = value.strip()
        with self._lock:
            box = self._scanner_boxes.get(name)
            if box is None:
                box = ScannerBox(name=name)
                self._scanner_boxes[name] = box

            if clean_value not in {record.value for record in box.scans}:
                box.scans.append(ScanRecord(id=uuid.uuid4().hex[:12], value=clean_value))
                box.scans = box.scans[-100:]
            box.touch()
            self._save_scanner_boxes()
            snapshot = self._clone_box(box)
            subscribers = list(self._scanner_subscribers.get(name, set()))

        for queue in subscribers:
            try:
                if queue.full():
                    queue.get_nowait()
                queue.put_nowait(snapshot)
            except asyncio.QueueFull:
                continue
        return snapshot

    def clear_scanner_box(self, name: str) -> ScannerBox:
        with self._lock:
            box = self._scanner_boxes.get(name)
            if box is None:
                box = ScannerBox(name=name)
                self._scanner_boxes[name] = box
            box.scans = []
            box.touch()
            self._save_scanner_boxes()
            snapshot = self._clone_box(box)
            subscribers = list(self._scanner_subscribers.get(name, set()))

        for queue in subscribers:
            try:
                if queue.full():
                    queue.get_nowait()
                queue.put_nowait(snapshot)
            except asyncio.QueueFull:
                continue
        return snapshot

    def subscribe_scanner(self, name: str) -> asyncio.Queue[ScannerBox]:
        queue: asyncio.Queue[ScannerBox] = asyncio.Queue(maxsize=1)
        with self._lock:
            self._scanner_subscribers.setdefault(name, set()).add(queue)
        return queue

    def unsubscribe_scanner(self, name: str, queue: asyncio.Queue[ScannerBox]) -> None:
        with self._lock:
            listeners = self._scanner_subscribers.get(name)
            if not listeners:
                return
            listeners.discard(queue)
            if not listeners:
                self._scanner_subscribers.pop(name, None)
