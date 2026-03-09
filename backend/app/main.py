from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager, suppress
from pathlib import Path
from urllib.parse import quote

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response

from .config import settings
from .downloader import (
    InvalidMediaURL,
    cleanup_artifacts,
    ensure_supported_url,
    fetch_thumbnail_bytes,
    probe_media,
    run_download_job,
)
from .models import DownloadJob, JobStatus, PlatformKind
from .schemas import CreateJobRequest, JobResponse, ProbeRequest, ProbeResponse
from .store import JobStore

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)

store = JobStore()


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


async def _cleanup_loop() -> None:
    while True:
        await asyncio.sleep(settings.cleanup_interval_seconds)
        removed = cleanup_artifacts(store)
        if removed:
            logger.info("Cleaned %s expired jobs", removed)


@asynccontextmanager
async def lifespan(_: FastAPI):
    Path(settings.download_dir).mkdir(parents=True, exist_ok=True)
    cleanup_task = asyncio.create_task(_cleanup_loop())
    try:
        yield
    finally:
        cleanup_task.cancel()
        with suppress(asyncio.CancelledError):
            await cleanup_task


app = FastAPI(title=settings.app_name, version="1.0.0", lifespan=lifespan)
allow_origins = settings.cors_origin_list or ["*"]
if "*" in allow_origins:
    allow_origins = ["*"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allow_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.state.job_semaphore = asyncio.Semaphore(settings.max_concurrent_jobs)


@app.middleware("http")
async def verify_api_key(request, call_next):
    if request.url.path == "/health":
        return await call_next(request)

    expected_api_key = settings.api_key.strip()
    if expected_api_key:
        provided_api_key = request.headers.get("x-api-key", "").strip()
        if provided_api_key != expected_api_key:
            return JSONResponse(status_code=401, content={"detail": "Unauthorized"})

    return await call_next(request)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/v1/probe", response_model=ProbeResponse)
async def probe(request: ProbeRequest) -> ProbeResponse:
    try:
        data = await asyncio.to_thread(probe_media, str(request.url), request.platform, settings=settings)
        thumbnail = data.get("thumbnail")
        if isinstance(thumbnail, str) and thumbnail:
            data["thumbnail_proxy_url"] = f"/api/v1/thumbnail?url={quote(thumbnail, safe='')}"
        return ProbeResponse(**data)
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
