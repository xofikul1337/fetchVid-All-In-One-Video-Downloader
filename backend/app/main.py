from __future__ import annotations

import asyncio
import json
import logging
import re
import shutil
from contextlib import asynccontextmanager, suppress
from pathlib import Path
from urllib.parse import quote

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response, StreamingResponse
from starlette.background import BackgroundTask

from .config import settings
from .downloader import (
    InvalidMediaURL,
    cleanup_artifacts,
    cleanup_orphan_files,
    purge_download_dir,
    ensure_supported_url,
    fetch_thumbnail_bytes,
    probe_media,
    run_download_job,
)
from .models import DownloadJob, JobStatus, PlatformKind
from .schemas import (
    CreateJobRequest,
    JobResponse,
    ProbeRequest,
    ProbeResponse,
    ScannerBoxResponse,
    ScannerSubmitRequest,
)
from .store import JobStore

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)

SCANNER_NAME_PATTERN = re.compile(r"^[a-z0-9][a-z0-9_-]{1,39}$")
store = JobStore(scanner_store_file=settings.scanner_store_file)


def serialize_job(job: DownloadJob) -> JobResponse:
    download_url = None
    if job.status == JobStatus.completed:
        download_url = f"/api/v1/jobs/{job.id}/download"
    return JobResponse(
        id=job.id,
        platform=job.platform,
        kind=job.kind,
        status=job.status,
        progress=round(job.progress, 2),
        message=job.message,
        error=job.error,
        file_name=job.file_name,
        download_url=download_url,
        created_at=job.created_at,
        updated_at=job.updated_at,
    )


def normalize_scanner_name(scanner_name: str) -> str:
    normalized = scanner_name.strip().lower()
    if not SCANNER_NAME_PATTERN.fullmatch(normalized):
        raise HTTPException(
            status_code=400,
            detail="Scanner name must be 2-40 chars and use only lowercase letters, numbers, dash, or underscore.",
        )
    return normalized


def serialize_scanner_box(scanner_name: str) -> ScannerBoxResponse:
    box = store.ensure_scanner_box(scanner_name)
    return ScannerBoxResponse(
        name=box.name,
        combined_value=", ".join(record.value for record in box.scans),
        created_at=box.created_at,
        updated_at=box.updated_at,
        scans=[
            {
                "id": record.id,
                "value": record.value,
                "created_at": record.created_at,
            }
            for record in box.scans
        ],
    )


def _cleanup_served_download(job_id: str, file_path: str) -> None:
    target = Path(file_path)
    try:
        if target.exists():
            target.unlink(missing_ok=True)
        if target.parent.exists():
            shutil.rmtree(target.parent, ignore_errors=True)
    except OSError:
        logger.warning("Failed cleaning served file for job %s", job_id, exc_info=True)
    finally:
        store.remove(job_id)


async def _cleanup_loop() -> None:
    while True:
        await asyncio.sleep(settings.cleanup_interval_seconds)
        try:
            removed = cleanup_artifacts(store)
            orphans = cleanup_orphan_files(store, settings.download_dir)
        except Exception:
            logger.warning("Cleanup pass failed", exc_info=True)
            continue
        if removed or orphans:
            logger.info("Cleaned %s expired jobs, %s orphan items", removed, orphans)


@asynccontextmanager
async def lifespan(_: FastAPI):
    Path(settings.download_dir).mkdir(parents=True, exist_ok=True)
    # Jobs live in memory only, so anything on disk at startup is a leftover from a crash/restart.
    purge_download_dir(settings.download_dir)
    cleanup_task = asyncio.create_task(_cleanup_loop())
    try:
        yield
    finally:
        cleanup_task.cancel()
        with suppress(asyncio.CancelledError):
            await cleanup_task


app = FastAPI(title=settings.app_name, version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.state.job_semaphore = asyncio.Semaphore(settings.max_concurrent_jobs)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/v1/probe", response_model=ProbeResponse)
async def probe(request: ProbeRequest) -> ProbeResponse:
    try:
        data = await asyncio.wait_for(
            asyncio.to_thread(probe_media, str(request.url), request.platform, settings=settings),
            timeout=settings.probe_timeout_seconds,
        )
        thumbnail = data.get("thumbnail")
        if isinstance(thumbnail, str) and thumbnail:
            data["thumbnail_proxy_url"] = f"/api/v1/thumbnail?url={quote(thumbnail, safe='')}"
        return ProbeResponse(**data)
    except asyncio.TimeoutError as exc:
        raise HTTPException(status_code=504, detail="Preview timed out. Please try downloading directly.") from exc
    except InvalidMediaURL as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not probe media: {exc}") from exc


@app.post("/api/v1/jobs", response_model=JobResponse, status_code=202)
async def create_job(payload: CreateJobRequest) -> JobResponse:
    try:
        detected_platform = ensure_supported_url(str(payload.url), payload.platform)
    except InvalidMediaURL as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    resolved_platform = payload.platform
    if payload.platform == PlatformKind.auto:
        resolved_platform = detected_platform

    job = store.create_job(
        url=str(payload.url),
        platform=resolved_platform,
        kind=payload.kind,
        audio_bitrate=payload.audio_bitrate,
        video_height=payload.video_height,
    )
    asyncio.create_task(
        run_download_job(
            job=job,
            store=store,
            settings=settings,
            semaphore=app.state.job_semaphore,
        )
    )
    return serialize_job(job)


@app.get("/api/v1/jobs/{job_id}", response_model=JobResponse)
async def get_job(job_id: str) -> JobResponse:
    job = store.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return serialize_job(job)


@app.get("/api/v1/jobs/{job_id}/download")
async def download_file(job_id: str) -> FileResponse:
    job = store.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    if job.status != JobStatus.completed:
        raise HTTPException(status_code=409, detail="Job is not completed yet")
    if not job.file_path or not Path(job.file_path).exists():
        raise HTTPException(status_code=410, detail="File expired")

    return FileResponse(
        path=job.file_path,
        filename=job.file_name or "media.bin",
        media_type="application/octet-stream",
        background=BackgroundTask(_cleanup_served_download, job.id, job.file_path),
    )


@app.get("/api/v1/thumbnail")
async def thumbnail_proxy(url: str) -> Response:
    try:
        content, media_type = await asyncio.to_thread(fetch_thumbnail_bytes, url)
    except InvalidMediaURL as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=404, detail=f"Thumbnail unavailable: {exc}") from exc

    return Response(
        content=content,
        media_type=media_type,
        headers={"Cache-Control": "public, max-age=900"},
    )


@app.put("/api/v1/scanner/boxes/{scanner_name}", response_model=ScannerBoxResponse)
async def ensure_scanner_box(scanner_name: str) -> ScannerBoxResponse:
    normalized = normalize_scanner_name(scanner_name)
    return serialize_scanner_box(normalized)


@app.get("/api/v1/scanner/boxes/{scanner_name}", response_model=ScannerBoxResponse)
async def get_scanner_box(scanner_name: str) -> ScannerBoxResponse:
    normalized = normalize_scanner_name(scanner_name)
    return serialize_scanner_box(normalized)


@app.post("/api/v1/scanner/boxes/{scanner_name}/scan", response_model=ScannerBoxResponse)
async def submit_scanner_result(scanner_name: str, payload: ScannerSubmitRequest) -> ScannerBoxResponse:
    normalized = normalize_scanner_name(scanner_name)
    store.record_scan(normalized, payload.value)
    return serialize_scanner_box(normalized)


@app.delete("/api/v1/scanner/boxes/{scanner_name}", response_model=ScannerBoxResponse)
async def clear_scanner_box(scanner_name: str) -> ScannerBoxResponse:
    normalized = normalize_scanner_name(scanner_name)
    store.clear_scanner_box(normalized)
    return serialize_scanner_box(normalized)


@app.get("/api/v1/scanner/stream/{scanner_name}")
async def stream_scanner_box(scanner_name: str) -> StreamingResponse:
    normalized = normalize_scanner_name(scanner_name)
    queue = store.subscribe_scanner(normalized)
    initial_payload = serialize_scanner_box(normalized).model_dump(mode="json")

    async def event_generator():
        try:
            yield f"data: {json.dumps(initial_payload)}\n\n"
            while True:
                try:
                    box = await asyncio.wait_for(queue.get(), timeout=20)
                    payload = ScannerBoxResponse(
                        name=box.name,
                        combined_value=", ".join(record.value for record in box.scans),
                        created_at=box.created_at,
                        updated_at=box.updated_at,
                        scans=[
                            {
                                "id": record.id,
                                "value": record.value,
                                "created_at": record.created_at,
                            }
                            for record in box.scans
                        ],
                    ).model_dump(mode="json")
                    yield f"data: {json.dumps(payload)}\n\n"
                except asyncio.TimeoutError:
                    yield ": keep-alive\n\n"
        finally:
            store.unsubscribe_scanner(normalized, queue)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
