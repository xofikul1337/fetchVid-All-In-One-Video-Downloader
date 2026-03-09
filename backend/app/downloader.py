from __future__ import annotations

import asyncio
import html
import logging
import re
import shutil
from dataclasses import dataclass
from pathlib import Path
from urllib.error import URLError
from urllib.parse import unquote, urlparse
from urllib.request import Request, urlopen

import yt_dlp

from .config import Settings
from .models import DownloadJob, MediaKind, PlatformKind
from .store import JobStore

logger = logging.getLogger(__name__)

PLATFORM_DOMAINS: dict[PlatformKind, tuple[str, ...]] = {
    PlatformKind.youtube: ("youtube.com", "youtu.be"),
    PlatformKind.facebook: ("facebook.com", "fb.watch"),
    PlatformKind.instagram: ("instagram.com", "instagr.am"),
    PlatformKind.tiktok: ("tiktok.com", "tiktokv.com"),
}

AUDIO_BITRATES = [64, 96, 128, 192, 256, 320]
COMMON_VIDEO_QUALITIES = [144, 240, 360, 480, 720, 1080, 1440, 2160]
THUMBNAIL_HOST_SUFFIXES = (
    "fbcdn.net",
    "instagram.com",
    "cdninstagram.com",
    "ytimg.com",
    "ggpht.com",
    "tiktokcdn.com",
    "tiktokv.com",
    "muscdn.com",
    "ibyteimg.com",
)


class InvalidMediaURL(ValueError):
    pass


@dataclass
class ExtractionResult:
    info: dict[str, object]
    used_url: str


def fetch_thumbnail_bytes(url: str) -> tuple[bytes, str]:
    parsed = urlparse(url)
    scheme = (parsed.scheme or "").lower()
    host = (parsed.hostname or "").lower()
    if scheme not in {"http", "https"} or not host:
        raise InvalidMediaURL("Invalid thumbnail URL.")
    if not any(_match_domain(host, suffix) for suffix in THUMBNAIL_HOST_SUFFIXES):
        raise InvalidMediaURL("Unsupported thumbnail host.")

    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
        ),
        "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
    }
    req = Request(url, headers=headers)
    try:
        with urlopen(req, timeout=12) as response:
            content_type = (response.headers.get("Content-Type") or "image/jpeg").split(";")[0].strip()
            blob = response.read(3_000_001)
    except (OSError, URLError) as exc:
        raise RuntimeError(f"Could not fetch thumbnail: {exc}") from exc

    if len(blob) > 3_000_000:
        raise InvalidMediaURL("Thumbnail is too large.")
    if not blob:
        raise InvalidMediaURL("Empty thumbnail response.")
    return blob, content_type or "image/jpeg"


def _match_domain(host: str, domain: str) -> bool:
    return host == domain or host.endswith(f".{domain}")


def _detect_platform(host: str) -> PlatformKind:
    for platform, domains in PLATFORM_DOMAINS.items():
        if any(_match_domain(host, domain) for domain in domains):
            return platform
    raise InvalidMediaURL("Only YouTube, Facebook, Instagram, and TikTok URLs are supported.")


def ensure_supported_url(url: str, expected_platform: PlatformKind = PlatformKind.auto) -> PlatformKind:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if not host:
        raise InvalidMediaURL("Invalid media URL.")
    detected_platform = _detect_platform(host)
    if expected_platform != PlatformKind.auto and detected_platform != expected_platform:
        raise InvalidMediaURL(
            f"URL is '{detected_platform.value}', but selected platform is '{expected_platform.value}'."
        )
    return detected_platform


def _apply_platform_auth_opts(
    ydl_opts: dict[str, object],
    *,
    platform: PlatformKind,
    settings: Settings | None,
) -> None:
    if platform != PlatformKind.youtube or settings is None:
        return

    cookie_file = settings.get_youtube_cookie_file()
    if cookie_file:
        ydl_opts["cookiefile"] = cookie_file

    extractor_args = settings.youtube_extractor_args_map
    if extractor_args:
        ydl_opts["extractor_args"] = {"youtube": extractor_args}


def _render_download_error(error: Exception, *, platform: PlatformKind, settings: Settings) -> str:
    message = str(error)
    if platform != PlatformKind.youtube or "not a bot" not in message.lower():
        return f"Download error: {message}"

    has_youtube_auth = bool(
        settings.youtube_cookie_file_path.strip()
        or settings.youtube_cookies.strip()
        or settings.youtube_cookies_b64.strip()
        or settings.youtube_extractor_args.strip()
    )
    if has_youtube_auth:
        return (
            "Download error: YouTube rejected the configured authentication/session. "
            f"Refresh your cookies or PO token. Original error: {message}"
        )

    return (
        "Download error: YouTube blocked this server as a bot session. "
        "Set YOUTUBE_COOKIES or YOUTUBE_COOKIES_B64 in Render, and optionally "
        f"YOUTUBE_EXTRACTOR_ARGS. Original error: {message}"
    )


def probe_media(
    url: str,
    platform: PlatformKind = PlatformKind.auto,
    *,
    settings: Settings | None = None,
) -> dict[str, object]:
    detected_platform = ensure_supported_url(url, platform)

    ydl_opts = {
        "quiet": True,
        "skip_download": True,
        "noplaylist": True,
        "no_warnings": True,
    }
    _apply_platform_auth_opts(ydl_opts, platform=detected_platform, settings=settings)
    info: dict[str, object] = {}
    try:
        extraction = _extract_info_with_fallback(url=url, platform=detected_platform, ydl_opts=ydl_opts)
        info = extraction.info
    except Exception:
        # Preview-only fallback for share links/pages where yt-dlp probe is flaky.
        og = _open_graph_probe(url)
        if og:
            return {
                "platform_detected": detected_platform,
                "title": og.get("title") or "Unknown title",
                "duration_seconds": None,
                "thumbnail": og.get("thumbnail"),
                "audio_bitrates": AUDIO_BITRATES,
                "video_qualities": [360, 720, 1080],
            }
        raise

    formats = info.get("formats") or []
    heights = sorted(
        {
            int(fmt["height"])
            for fmt in formats
            if fmt.get("height")
            and fmt.get("vcodec") not in (None, "none")
            and int(fmt["height"]) <= 4320
        }
    )
    max_height = max(heights) if heights else 1080
    discovered = [height for height in COMMON_VIDEO_QUALITIES if height <= max_height]
    # Always expose common target sizes so UI can stay simple (backend falls back to nearest <= target).
    video_qualities = sorted({360, 720, 1080, *discovered})

    duration_raw = info.get("duration")
    duration_seconds = None
    if isinstance(duration_raw, (int, float)):
        duration_seconds = int(duration_raw)

    og_fallback = _open_graph_probe(url)
    return {
        "platform_detected": detected_platform,
        "title": info.get("title") or (og_fallback or {}).get("title") or "Unknown title",
        "duration_seconds": duration_seconds,
        "thumbnail": info.get("thumbnail") or (og_fallback or {}).get("thumbnail"),
        "audio_bitrates": AUDIO_BITRATES,
        "video_qualities": video_qualities,
    }


def _candidate_urls(url: str, platform: PlatformKind) -> list[str]:
    candidates = [url]
    if platform == PlatformKind.tiktok:
        for resolved in _resolve_tiktok_share_candidates(url):
            if resolved not in candidates:
                candidates.append(resolved)
        return candidates
    if platform == PlatformKind.instagram:
        for resolved in _resolve_instagram_share_candidates(url):
            if resolved not in candidates:
                candidates.append(resolved)
        return candidates
    if platform != PlatformKind.facebook:
        return candidates

    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    path_parts = [part for part in parsed.path.split("/") if part]

    def add(value: str) -> None:
        if value not in candidates:
            candidates.append(value)

    for resolved in _resolve_facebook_share_candidates(url):
        add(resolved)

    if not path_parts:
        return candidates

    share_token: str | None = None
    if len(path_parts) >= 3 and path_parts[0] == "share" and path_parts[1] in {"v", "r"}:
        share_token = path_parts[2]
    elif host == "fb.watch":
        share_token = path_parts[0]

    if share_token:
        add(f"https://www.facebook.com/watch/?v={share_token}")
        add(f"https://www.facebook.com/video.php?v={share_token}")
        add(f"https://www.facebook.com/reel/{share_token}")

    return candidates


def _resolve_facebook_share_candidates(url: str) -> list[str]:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    path = (parsed.path or "").lower()
    is_share_like = host == "fb.watch" or path.startswith("/share/")
    if not is_share_like:
        return []

    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
        ),
        "Accept-Language": "en-US,en;q=0.9",
    }
    req = Request(url, headers=headers)
    try:
        with urlopen(req, timeout=12) as response:
            final_url = response.geturl()
            raw_html = response.read(300_000).decode("utf-8", errors="ignore")
    except (OSError, URLError):
        return []

    out: list[str] = []

    def add(candidate: str | None) -> None:
        if not candidate:
            return
        clean = candidate.strip().strip("\"' ")
        if clean and clean not in out:
            out.append(clean)

    add(final_url)
    for candidate in _extract_facebook_video_urls_from_html(raw_html):
        add(candidate)
    return out


def _resolve_instagram_share_candidates(url: str) -> list[str]:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    path = (parsed.path or "").lower()
    is_share_like = (
        _match_domain(host, "instagram.com")
        and (path.startswith("/share/") or "igshid=" in parsed.query or "igsh=" in parsed.query)
    )
    if not is_share_like:
        return []

    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
        ),
        "Accept-Language": "en-US,en;q=0.9",
    }
    req = Request(url, headers=headers)
    try:
        with urlopen(req, timeout=12) as response:
            final_url = response.geturl()
            raw_html = response.read(300_000).decode("utf-8", errors="ignore")
    except (OSError, URLError):
        return []

    out: list[str] = []

    def add(candidate: str | None) -> None:
        if not candidate:
            return
        clean = candidate.strip().strip("\"' ")
        if clean and clean not in out:
            out.append(clean)

    add(final_url)
    for candidate in _extract_instagram_video_urls_from_html(raw_html):
        add(candidate)
    return out


def _resolve_tiktok_share_candidates(url: str) -> list[str]:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    path = parsed.path or ""
    is_share_like = (
        _match_domain(host, "tiktok.com")
        and (host.startswith("vm.") or host.startswith("vt.") or path.startswith("/t/"))
    )

    out: list[str] = []

    def add(candidate: str | None) -> None:
        if not candidate:
            return
        clean = candidate.strip().strip("\"' ")
        if clean and clean not in out:
            out.append(clean)

    # Always add query-free canonical candidate first.
    add(f"https://www.tiktok.com{path}" if path else None)

    if not is_share_like:
        return out

    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
        ),
        "Accept-Language": "en-US,en;q=0.9",
    }
    req = Request(url, headers=headers)
    try:
        with urlopen(req, timeout=12) as response:
            final_url = response.geturl()
            raw_html = response.read(300_000).decode("utf-8", errors="ignore")
    except (OSError, URLError):
        return out

    add(final_url)
    for candidate in _extract_tiktok_video_urls_from_html(raw_html):
        add(candidate)
    return out


def _extract_tiktok_video_urls_from_html(page_html: str) -> list[str]:
    text = html.unescape(page_html)
    urls: list[str] = []

    def add(candidate: str | None) -> None:
        if not candidate:
            return
        value = candidate.strip().strip("\"' ")
        if not value:
            return
        value = value.replace("\\/", "/")
        value = unquote(value)
        if value not in urls:
            urls.append(value)

    og_match = re.search(r'property=["\']og:url["\'][^>]*content=["\']([^"\']+)["\']', text)
    if og_match:
        add(og_match.group(1))

    canonical_match = re.search(r'rel=["\']canonical["\'][^>]*href=["\']([^"\']+)["\']', text)
    if canonical_match:
        add(canonical_match.group(1))

    for pattern in [
        r"https://(?:www|m)\.tiktok\.com/@[^/\"'\s]+/video/\d+",
        r"https://(?:www|m)\.tiktok\.com/t/[A-Za-z0-9]+/?",
    ]:
        for match in re.finditer(pattern, text):
            add(match.group(0))

    return urls


def _extract_instagram_video_urls_from_html(page_html: str) -> list[str]:
    text = html.unescape(page_html)
    urls: list[str] = []

    def add(candidate: str | None) -> None:
        if not candidate:
            return
        value = candidate.strip().strip("\"' ")
        if not value:
            return
        value = value.replace("\\/", "/")
        value = unquote(value)
        if value not in urls:
            urls.append(value)

    og_match = re.search(r'property=["\']og:url["\'][^>]*content=["\']([^"\']+)["\']', text)
    if og_match:
        add(og_match.group(1))

    canonical_match = re.search(r'rel=["\']canonical["\'][^>]*href=["\']([^"\']+)["\']', text)
    if canonical_match:
        add(canonical_match.group(1))

    for pattern in [
        r"https://(?:www|m)\.instagram\.com/reel/[A-Za-z0-9._-]+/?",
        r"https://(?:www|m)\.instagram\.com/p/[A-Za-z0-9._-]+/?",
        r"https://(?:www|m)\.instagram\.com/tv/[A-Za-z0-9._-]+/?",
    ]:
        for match in re.finditer(pattern, text):
            add(match.group(0))

    return urls


def _open_graph_probe(url: str) -> dict[str, str | None]:
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
        ),
        "Accept-Language": "en-US,en;q=0.9",
    }
    req = Request(url, headers=headers)
    try:
        with urlopen(req, timeout=12) as response:
            raw_html = response.read(300_000).decode("utf-8", errors="ignore")
    except (OSError, URLError):
        return {}

    text = html.unescape(raw_html)
    title = _meta_content(text, "og:title")
    thumbnail = _meta_content(text, "og:image")
    return {"title": title, "thumbnail": thumbnail}


def _meta_content(text: str, property_name: str) -> str | None:
    pattern = (
        rf'property=["\']{re.escape(property_name)}["\'][^>]*content=["\']([^"\']+)["\']|'
        rf'content=["\']([^"\']+)["\'][^>]*property=["\']{re.escape(property_name)}["\']'
    )
    match = re.search(pattern, text, flags=re.IGNORECASE)
    if not match:
        return None
    value = match.group(1) or match.group(2)
    if not value:
        return None
    return value.strip()


def _extract_facebook_video_urls_from_html(page_html: str) -> list[str]:
    text = html.unescape(page_html)
    urls: list[str] = []

    def add(candidate: str | None) -> None:
        if not candidate:
            return
        value = candidate.strip().strip("\"' ")
        if not value:
            return
        value = value.replace("\\/", "/")
        value = unquote(value)
        if value not in urls:
            urls.append(value)

    og_match = re.search(r'property=["\']og:url["\'][^>]*content=["\']([^"\']+)["\']', text)
    if og_match:
        add(og_match.group(1))

    canonical_match = re.search(r'rel=["\']canonical["\'][^>]*href=["\']([^"\']+)["\']', text)
    if canonical_match:
        add(canonical_match.group(1))

    for pattern in [
        r"https://(?:www|m)\.facebook\.com/reel/[A-Za-z0-9._-]+",
        r"https://(?:www|m)\.facebook\.com/watch/\?v=[A-Za-z0-9._-]+",
        r"https://(?:www|m)\.facebook\.com/video\.php\?v=[A-Za-z0-9._-]+",
        r"https://(?:www|m)\.facebook\.com/[^/\"'\s]+/videos/[A-Za-z0-9._-]+",
    ]:
        for match in re.finditer(pattern, text):
            add(match.group(0))

    return urls


def _extract_info_with_fallback(
    *,
    url: str,
    platform: PlatformKind,
    ydl_opts: dict[str, object],
) -> ExtractionResult:
    errors: list[str] = []
    for candidate in _candidate_urls(url, platform):
        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(candidate, download=False)
            return ExtractionResult(info=info, used_url=candidate)
        except Exception as exc:
            errors.append(f"{candidate}: {exc}")
    raise RuntimeError("No valid media found for provided URL. " + " | ".join(errors[:2]))


def _video_format_selector(platform: PlatformKind, height: int) -> str:
    if platform == PlatformKind.tiktok:
        # Prefer direct play_* formats (typically no-watermark) before generic download variants.
        return (
            f"best[format_id^=play_addr][height<={height}]/"
            f"best[format_id!=download_addr][format_id!=download][height<={height}]/"
            f"best[height<={height}]/best"
        )
    if platform in {PlatformKind.facebook, PlatformKind.instagram}:
        # Social platforms often expose progressive MP4; prefer that first for speed.
        return (
            f"best[ext=mp4][height<={height}]/"
            f"best[vcodec^=avc1][height<={height}]/"
            f"best[height<={height}]/best"
        )
    return (
        f"bestvideo[vcodec^=avc1][height<={height}]+bestaudio[acodec^=mp4a]/"
        f"bestvideo[height<={height}]+bestaudio/"
        f"best[height<={height}]/best"
    )


async def run_download_job(
    *,
    job: DownloadJob,
    store: JobStore,
    settings: Settings,
    semaphore: asyncio.Semaphore,
) -> None:
    async with semaphore:
        try:
            await asyncio.to_thread(_download_sync, job=job, store=store, settings=settings)
        except Exception as exc:  # pragma: no cover
            logger.exception("Download task crashed for job %s", job.id)
            store.mark_failed(job.id, f"Internal error: {exc}")


def _download_sync(*, job: DownloadJob, store: JobStore, settings: Settings) -> None:
    ensure_supported_url(job.url, job.platform)
    store.mark_running(job.id)

    job_dir = Path(settings.download_dir) / job.id
    job_dir.mkdir(parents=True, exist_ok=True)

    def progress_hook(payload: dict[str, object]) -> None:
        status = payload.get("status")
        if status == "downloading":
            downloaded = payload.get("downloaded_bytes") or 0
            total = payload.get("total_bytes") or payload.get("total_bytes_estimate") or 0
            if total:
                progress = float(downloaded) / float(total) * 100.0
                store.update_progress(job.id, min(progress, 98.0))
            else:
                store.update_progress(job.id, 30.0)
        elif status == "finished":
            store.update_progress(job.id, 99.0, "Finalizing media")

    opts: dict[str, object] = {
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "restrictfilenames": True,
        "outtmpl": str(job_dir / "%(title)s.%(ext)s"),
        "progress_hooks": [progress_hook],
        "overwrites": True,
        "concurrent_fragment_downloads": 4,
        "retries": 10,
        "fragment_retries": 10,
        "socket_timeout": 30,
    }
    _apply_platform_auth_opts(opts, platform=job.platform, settings=settings)

    if job.kind == MediaKind.mp3:
        bitrate = job.audio_bitrate or 192
        opts["format"] = "bestaudio/best"
        opts["postprocessors"] = [
            {
                "key": "FFmpegExtractAudio",
                "preferredcodec": "mp3",
                "preferredquality": str(bitrate),
            }
        ]
    else:
        height = job.video_height or 720
        opts["format"] = _video_format_selector(job.platform, height)
        opts["merge_output_format"] = "mp4"

    download_error: Exception | None = None
    for candidate in _candidate_urls(job.url, job.platform):
        try:
            with yt_dlp.YoutubeDL(opts) as ydl:
                ydl.extract_info(candidate, download=True)
            download_error = None
            break
        except Exception as exc:
            download_error = exc
            logger.warning("Download attempt failed for %s via %s: %s", job.id, candidate, exc)

    if download_error is not None:
        store.mark_failed(job.id, _render_download_error(download_error, platform=job.platform, settings=settings))
        return

    media_files = [f for f in job_dir.glob("*") if f.is_file()]
    if not media_files:
        store.mark_failed(job.id, "No output file generated.")
        return

    if job.kind == MediaKind.mp3:
        preferred = [f for f in media_files if f.suffix.lower() == ".mp3"]
    else:
        preferred = [f for f in media_files if f.suffix.lower() == ".mp4"]

    final_file = sorted(preferred or media_files, key=lambda p: p.stat().st_mtime, reverse=True)[0]

    store.mark_completed(
        job.id,
        file_name=final_file.name,
        file_path=str(final_file.resolve()),
        ttl_minutes=settings.file_ttl_minutes,
    )


def cleanup_artifacts(store: JobStore) -> int:
    removed_count = 0
    for job in store.expired_jobs():
        if job.file_path:
            target = Path(job.file_path)
            try:
                if target.exists():
                    target.unlink(missing_ok=True)
                if target.parent.exists():
                    shutil.rmtree(target.parent, ignore_errors=True)
            except OSError:
                logger.warning("Failed cleaning files for job %s", job.id, exc_info=True)
        store.remove(job.id)
        removed_count += 1
    return removed_count
