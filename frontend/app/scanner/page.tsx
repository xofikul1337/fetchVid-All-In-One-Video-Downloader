"use client";

import { ChangeEvent, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import jsQR from "jsqr";

import { apiRequest } from "@/lib/api";

type ScannerBoxResponse = {
  combined_value: string;
  created_at: string;
  updated_at: string;
  scans: Array<{
    id: string;
    value: string;
    created_at: string;
  }>;
};

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value.trim());
}

function decodeQrFromSource(source: CanvasImageSource, width: number, height: number): string | null {
  if (!width || !height) {
    return null;
  }

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    return null;
  }

  const centerSize = Math.max(180, Math.floor(Math.min(width, height) * 0.66));
  const attempts = [
    {
      sx: Math.max(0, Math.floor((width - centerSize) / 2)),
      sy: Math.max(0, Math.floor((height - centerSize) / 2)),
      sw: Math.min(width, centerSize),
      sh: Math.min(height, centerSize),
      dw: 720,
      dh: 720
    },
    {
      sx: 0,
      sy: 0,
      sw: width,
      sh: height,
      dw: Math.min(width, 1280),
      dh: Math.min(height, 1280)
    }
  ];

  for (const attempt of attempts) {
    canvas.width = attempt.dw;
    canvas.height = attempt.dh;
    context.clearRect(0, 0, attempt.dw, attempt.dh);
    context.drawImage(
      source,
      attempt.sx,
      attempt.sy,
      attempt.sw,
      attempt.sh,
      0,
      0,
      attempt.dw,
      attempt.dh
    );
    const imageData = context.getImageData(0, 0, attempt.dw, attempt.dh);
    const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
      inversionAttempts: "attemptBoth"
    });
    const value = decoded?.data?.trim();
    if (value) {
      return value;
    }
  }

  return null;
}

function ScannerPageContent() {
  const params = useSearchParams();
  const scannerName = useMemo(() => {
    const raw = params.get("name") ?? "";
    return raw.trim().toLowerCase();
  }, [params]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastSentRef = useRef<string>("");
  const busyRef = useRef(false);

  const [status, setStatus] = useState("Preparing scanner...");
  const [latestValue, setLatestValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [liveScanAvailable, setLiveScanAvailable] = useState(false);
  const [fallbackHint, setFallbackHint] = useState<string | null>(null);
  const [isProcessingImage, setIsProcessingImage] = useState(false);

  const statusTone = useMemo(() => {
    const lower = status.toLowerCase();
    if (lower.includes("sent") || lower.includes("already sent")) {
      return "success";
    }
    if (
      lower.includes("failed") ||
      lower.includes("error") ||
      lower.includes("missing") ||
      lower.includes("could not")
    ) {
      return "danger";
    }
    if (lower.includes("reading") || lower.includes("sending") || lower.includes("preparing")) {
      return "warning";
    }
    return "neutral";
  }, [status]);

  const sendScanResult = useCallback(
    async (raw: string) => {
      busyRef.current = true;
      setStatus("Sending scanned URL to your desktop...");
      await apiRequest<ScannerBoxResponse>(`/api/v1/scanner/boxes/${encodeURIComponent(scannerName)}/scan`, {
        method: "POST",
        body: JSON.stringify({ value: raw })
      });
      lastSentRef.current = raw;
      setLatestValue(raw);
      setError(null);
      setStatus("Sent. Scan another QR code if needed.");
      busyRef.current = false;
    },
    [scannerName]
  );

  async function handleImageCapture(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }

    setIsProcessingImage(true);
    setError(null);
    setStatus("Reading QR image...");

    try {
      const imageUrl = URL.createObjectURL(file);
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const element = new Image();
        element.onload = () => resolve(element);
        element.onerror = () => reject(new Error("Could not read the selected image."));
        element.src = imageUrl;
      });

      const raw = decodeQrFromSource(image, image.naturalWidth, image.naturalHeight);
      URL.revokeObjectURL(imageUrl);

      if (!raw) {
        throw new Error("No QR code was found in that image. Keep the QR inside the frame and use better light.");
      }
      if (!isHttpUrl(raw)) {
        throw new Error("QR detected, but it is not an http(s) URL.");
      }
      if (raw === lastSentRef.current) {
        setStatus("That QR URL was already sent.");
        return;
      }

      await sendScanResult(raw);
    } catch (scanError) {
      setError((scanError as Error).message);
      setStatus("QR image scan failed");
    } finally {
      busyRef.current = false;
      setIsProcessingImage(false);
    }
  }

  useEffect(() => {
    if (!scannerName) {
      setError("Missing scanner name in URL. Open this page from the desktop Online Scanner panel.");
      setStatus("Scanner name missing");
      return;
    }

    const supportsCamera = Boolean(navigator.mediaDevices?.getUserMedia);
    const secureContextAvailable = window.isSecureContext;
    const canUseLiveScanner = Boolean(supportsCamera && secureContextAvailable);
    setLiveScanAvailable(canUseLiveScanner);

    if (!canUseLiveScanner) {
      if (!secureContextAvailable) {
        setFallbackHint(
          "Inline web camera scanning needs HTTPS or localhost. This LAN page is HTTP, so the browser blocks direct camera access."
        );
      } else if (!supportsCamera) {
        setFallbackHint("Camera API is unavailable here. Use the QR image fallback below.");
      }
      setStatus("Use the QR image fallback below.");
      return;
    }

    let cancelled = false;
    let scanTimer: number | null = null;

    async function startScanner() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" }
          },
          audio: false
        });

        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setFallbackHint("Keep the QR code inside the center frame. Text around the QR will be ignored as much as possible.");
        setError(null);
        setStatus("Point the camera at the QR code inside the frame.");

        scanTimer = window.setInterval(async () => {
          if (cancelled || busyRef.current || !videoRef.current || videoRef.current.readyState < 2) {
            return;
          }

          try {
            const raw = decodeQrFromSource(
              videoRef.current,
              videoRef.current.videoWidth,
              videoRef.current.videoHeight
            );
            if (!raw || raw === lastSentRef.current) {
              return;
            }

            if (!isHttpUrl(raw)) {
              setStatus("QR detected, but it is not an http(s) URL.");
              return;
            }

            await sendScanResult(raw);
          } catch (scanError) {
            setError((scanError as Error).message);
            setStatus("Scan failed");
          } finally {
            busyRef.current = false;
          }
        }, 500);
      } catch (cameraError) {
        setError((cameraError as Error).message || "Could not open the camera.");
        setStatus("Camera error");
      }
    }

    void startScanner();

    return () => {
      cancelled = true;
      if (scanTimer) {
        window.clearInterval(scanTimer);
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, [scannerName, sendScanResult]);

  return (
    <div className="page-shell" data-vibe="neutral">
      <main className="page-main scanner-route">
        <section className="scanner-route-card">
          <header className="scanner-route-head">
            <p className="scanner-route-kicker">fetchVid Online Scanner</p>
            <h1>Scan QR on your phone</h1>
            <p>
              Keep the desktop scanner panel open. This phone page will send each scanned URL to your computer
              instantly.
            </p>
            {scannerName && <p className="scanner-route-hint mono">{`Scanner name: ${scannerName}`}</p>}
          </header>

          {liveScanAvailable ? (
            <div className="scanner-camera-shell">
              <video autoPlay className="scanner-camera" muted playsInline ref={videoRef} />
              <div className="scanner-camera-overlay" aria-hidden="true">
                <span className="scanner-scan-frame" />
              </div>
            </div>
          ) : (
            <div className="scanner-fallback-card">
              <h2>QR image fallback</h2>
              <p>
                On plain HTTP LAN links, mobile browsers block direct inline camera access. Use the button below to
                open the camera/photo picker, capture the QR, and fetchVid will decode the QR only.
              </p>
              <label className="scanner-capture-btn" htmlFor="scanner-capture-input">
                {isProcessingImage ? "Scanning image..." : "Open Camera / Choose Photo"}
              </label>
              <input
                accept="image/*"
                capture="environment"
                className="scanner-capture-input"
                disabled={isProcessingImage}
                id="scanner-capture-input"
                onChange={handleImageCapture}
                type="file"
              />
            </div>
          )}

          <div className="scanner-route-meta">
            <p className={`scanner-status-pill scanner-status-pill-${statusTone}`}>{status}</p>
            {fallbackHint && <p className="scanner-route-hint">{fallbackHint}</p>}
            {latestValue && (
              <div className="scanner-route-result">
                <h2>Last sent URL</h2>
                <p className="mono">{latestValue}</p>
              </div>
            )}
            {error && <p className="error-banner">{error}</p>}
          </div>
        </section>
      </main>
    </div>
  );
}

export default function ScannerPage() {
  return (
    <Suspense
      fallback={
        <div className="page-shell" data-vibe="neutral">
          <main className="page-main scanner-route">
            <section className="scanner-route-card">
              <header className="scanner-route-head">
                <p className="scanner-route-kicker">fetchVid Online Scanner</p>
                <h1>Loading scanner...</h1>
              </header>
            </section>
          </main>
        </div>
      }
    >
      <ScannerPageContent />
    </Suspense>
  );
}
