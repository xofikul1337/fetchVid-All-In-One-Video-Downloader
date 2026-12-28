"use client";

import {
  CSSProperties,
  ClipboardEvent,
  FormEvent,
  KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";

import { apiRequest, buildFileUrl, getApiBase, getFrontendBase } from "@/lib/api";

type Platform = "auto" | "youtube" | "facebook" | "instagram" | "tiktok" | "pinterest";
type UiLanguage = "en" | "bn";
type InfoPanelType = "privacy" | "developer" | "scanner" | null;

type ProbeResponse = {
  platform_detected: Platform;
  title: string;
  duration_seconds?: number | null;
  thumbnail?: string | null;
  thumbnail_proxy_url?: string | null;
  audio_bitrates: number[];
  video_qualities: number[];
};

type JobResponse = {
  id: string;
  platform: Platform;
  kind: "mp3" | "video";
  status: "queued" | "running" | "completed" | "failed";
  progress: number;
  message?: string | null;
  error?: string | null;
  file_name?: string | null;
  download_url?: string | null;
  created_at: string;
  updated_at: string;
};

type ScannerScan = {
  id: string;
  value: string;
  created_at: string;
};

type ScannerBoxResponse = {
  name: string;
  combined_value: string;
  created_at: string;
  updated_at: string;
  scans: ScannerScan[];
};

type BulkJobStatus = "pending" | "running" | "completed" | "failed";
type BulkJobTitleStatus = "loading" | "ready" | "missing";

type BulkJobItem = {
  url: string;
  title: string | null;
  titleStatus: BulkJobTitleStatus;
  status: BulkJobStatus;
  progress: number;
  message: string;
  platform: Platform;
  fileName: string | null;
  downloadUrl: string | null;
};

type FeatureCard = {
  code: string;
  title: string;
  description: string;
};

type ApiDocItem = {
  method: string;
  path: string;
  summary: string;
  requestBody?: string;
  successBody: string;
  fetchExample: string;
  curlExample: string;
  notes?: string[];
};

type HowStep = {
  title: string;
  description: string;
};

type CopyPack = {
  brandTagline: string;
  language: string;
  moreOptions: string;
  privacyPolicy: string;
  developerInfo: string;
  onlineScanner: string;
  close: string;
  privacyTitle: string;
  privacyParagraphs: string[];
  developerTitle: string;
  developerParagraphs: string[];
  scannerTitle: string;
  scannerIntro: string;
  scannerNameLabel: string;
  scannerNamePlaceholder: string;
  scannerUseName: string;
  scannerNameHint: string;
  scannerPhoneLink: string;
  scannerOpenPhone: string;
  scannerCopyLink: string;
  scannerLinkCopied: string;
  scannerLinkHint: string;
  scannerLocalhostWarning: string;
  scannerLatest: string;
  scannerEmpty: string;
  scannerCopyUrls: string;
  scannerUrlsCopied: string;
  scannerClearUrls: string;
  heroDescription: string;
  videoUrlLabel: string;
  enterUrlPlaceholder: string;
  paste: string;
  detectedPlatform: string;
  detectingPreview: string;
  pasteHint: string;
  duration: string;
  platform: string;
  outputType: string;
  audioBitrate: string;
  videoQuality: string;
  autoDetect: string;
  mp3: string;
  videoMp4: string;
  downloadVideo: string;
  queueing: string;
  status: string;
  message: string;
  processing: string;
  download: string;
  fileFallback: string;
  unknown: string;
  articleTitle: string;
  articleIntro: string;
  articleParagraphOne: string;
  articleParagraphTwo: string;
  featureCards: FeatureCard[];
  howTitle: string;
  howSteps: HowStep[];
  footerTagline: string;
  footerPolicy: string;
  footerBuilt: string;
  invalidUrlError: string;
  clipboardUnavailable: string;
  clipboardEmpty: string;
  clipboardPermissionError: string;
  bulkTitle: string;
  bulkHelper: string;
  bulkInputPlaceholder: string;
  addToQueue: string;
  clearQueue: string;
  startQueue: string;
  runningQueue: string;
  queueEmpty: string;
  queueStatus: string;
  queueTitle: string;
  queueTitleLoading: string;
  queueTitleUnknown: string;
  queueLink: string;
  queueProgress: string;
  queueInvalidWarning: string;
  removeLink: string;
  bulkStatusPending: string;
  bulkStatusRunning: string;
  bulkStatusCompleted: string;
  bulkStatusFailed: string;
  bulkToggleShow: string;
  bulkToggleHide: string;
};

const AUDIO_BITRATES = [128, 192, 256, 320];
const VIDEO_HEIGHTS = [360, 720, 1080];
const LANG_COOKIE = "fetchvid_lang";
const SCANNER_NAME_KEY = "fetchvid_scanner_name";

function extractCandidateLinks(raw: string): string[] {
  return raw
    .split(/[\n,]+/)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

async function copyText(value: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fall back to execCommand for insecure LAN/http contexts.
    }
  }

  if (typeof document === "undefined") {
    return false;
  }

  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.setAttribute("readonly", "true");
  textarea.style.position = "fixed";
  textarea.style.left = "-9999px";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  textarea.setSelectionRange(0, textarea.value.length);

  let success = false;
  try {
    success = document.execCommand("copy");
  } catch {
    success = false;
  } finally {
    textarea.remove();
  }

  return success;
}

function normalizeScannerName(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 40);
}

const COPY: Record<UiLanguage, CopyPack> = {
  en: {
    brandTagline: "Smart downloads across social platforms.",
    language: "Language",
    moreOptions: "More options",
    privacyPolicy: "Privacy Policy",
    developerInfo: "Developer API",
    onlineScanner: "Online Scanner",
    close: "Close",
    privacyTitle: "Privacy Policy",
    privacyParagraphs: [
      "fetchVid processes only the link, selected format, and technical job data needed to complete your download request.",
      "Downloaded files are stored temporarily and cleaned automatically after expiration. We do not sell or share personal usage data.",
      "Language preference is saved in a browser cookie so your selected UI language remains after refresh."
    ],
    developerTitle: "Developer API",
    developerParagraphs: [
      "Use the local backend endpoints below to probe URLs, create jobs, poll status, and download files.",
      "All examples are ready for the default local setup: frontend on port 3000 and backend on port 8000.",
      "Base URL updates automatically to match the current hostname."
    ],
    scannerTitle: "Online Scanner",
    scannerIntro:
      "Open the phone link below, allow camera access on your phone, and scan QR codes. The latest scanned URL will appear on this desktop instantly.",
    scannerNameLabel: "ENTER URL NAME",
    scannerNamePlaceholder: "Enter url name",
    scannerUseName: "Use Name",
    scannerNameHint: "This name becomes your permanent scanner link. Example: shofiul",
    scannerPhoneLink: "PHONE LINK",
    scannerOpenPhone: "Open Scanner",
    scannerCopyLink: "Copy Link",
    scannerLinkCopied: "Phone link copied.",
    scannerLinkHint: "Use this page on your phone to scan QR codes and stream the result back to this desktop.",
    scannerLocalhostWarning:
      "This page is currently opened on localhost. For phone access, open fetchVid from your PC IP instead of localhost.",
    scannerLatest: "Latest scanned URL",
    scannerEmpty: "No scan received yet.",
    scannerCopyUrls: "Copy URLs",
    scannerUrlsCopied: "Scanned URLs copied.",
    scannerClearUrls: "Clear URLs",
    heroDescription:
      "Download videos from YouTube, Facebook, Instagram, TikTok, or Pinterest. Pick MP3/MP4 quality, start a job, and auto-download when the queue is done.",
    videoUrlLabel: "VIDEO URL",
    enterUrlPlaceholder: "Enter video URL",
    paste: "Paste",
    detectedPlatform: "Detected platform",
    detectingPreview: "Detecting link and fetching preview...",
    pasteHint: "Paste a supported URL to show thumbnail, title, and platform.",
    duration: "Duration",
    platform: "Platform",
    outputType: "OUTPUT TYPE",
    audioBitrate: "AUDIO BITRATE",
    videoQuality: "VIDEO QUALITY",
    autoDetect: "Auto Detect",
    mp3: "MP3",
    videoMp4: "Video (MP4)",
    downloadVideo: "Download Video",
    queueing: "Queueing...",
    status: "Status",
    message: "Message",
    processing: "Processing...",
    download: "Download",
    fileFallback: "file",
    unknown: "Unknown",
    articleTitle: "Best Multi-Platform Video Downloader",
    articleIntro:
      "fetchVid is built for fast and simple media downloads from YouTube, Facebook, Instagram, TikTok, and Pinterest. The interface is designed to be clear for first-time users and efficient for daily use.",
    articleParagraphOne:
      "With fetchVid, you can download MP4 video or convert to MP3 audio in just a few clicks. Paste your link, select output quality, and let the downloader handle the queue. Live progress and thumbnail preview make the full process transparent.",
    articleParagraphTwo:
      "The platform is optimized for speed and usability across desktop and mobile devices. fetchVid keeps the flow minimal while still giving you the options you actually need: platform detection, quality control, and automatic file delivery when the job finishes.",
    featureCards: [
      {
        code: "FAST",
        title: "Quick Queue and Download",
        description:
          "fetchVid starts jobs fast and keeps progress visible, so you know exactly when your file is ready."
      },
      {
        code: "SMART",
        title: "Auto Platform Detection",
        description:
          "Paste a link and fetchVid detects YouTube, Facebook, Instagram, TikTok, or Pinterest automatically."
      },
      {
        code: "HD",
        title: "Multiple MP4 and MP3 Options",
        description:
          "Choose quality and output type based on your need, from audio extraction to high-quality video."
      },
      {
        code: "SAFE",
        title: "Clean and Simple Workflow",
        description:
          "No confusing steps. One panel for link, preview, format selection, and live download status."
      }
    ],
    howTitle: "How fetchVid Works",
    howSteps: [
      {
        title: "Paste Your Link",
        description: "Drop any supported platform URL into the input box and tap download."
      },
      {
        title: "Pick Quality",
        description: "Select MP3 or MP4 output and choose bitrate or video quality before starting."
      },
      {
        title: "Track and Save",
        description: "Watch live progress and get your file automatically when the job is completed."
      }
    ],
    footerTagline: "Fast. Clean. Human-friendly video downloads.",
    footerPolicy: "Use fetchVid only for content you own or are allowed to download.",
    footerBuilt: "fetchVid. Built for creators.",
    invalidUrlError: "Please provide a valid YouTube, Facebook, Instagram, TikTok, or Pinterest URL.",
    clipboardUnavailable: "Clipboard paste is not available in this browser.",
    clipboardEmpty: "Clipboard is empty.",
    clipboardPermissionError: "Could not read clipboard. Allow clipboard permission and try again.",
    bulkTitle: "Multi-Link Queue Downloader",
    bulkHelper: "Paste one or many links. Use Enter or comma to convert each link into queue tags.",
    bulkInputPlaceholder: "Paste link and press Enter or comma",
    addToQueue: "Add to Queue",
    clearQueue: "Clear Queue",
    startQueue: "Start Queue Download",
    runningQueue: "Queue Running...",
    queueEmpty: "No links added yet.",
    queueStatus: "Status",
    queueTitle: "Title",
    queueTitleLoading: "Loading title...",
    queueTitleUnknown: "Unknown title",
    queueLink: "Link",
    queueProgress: "Progress",
    queueInvalidWarning: "Some links were skipped because they are not supported.",
    removeLink: "Remove link",
    bulkStatusPending: "PENDING",
    bulkStatusRunning: "RUNNING",
    bulkStatusCompleted: "COMPLETED",
    bulkStatusFailed: "FAILED",
    bulkToggleShow: "Show Queue",
    bulkToggleHide: "Hide Queue"
  },
  bn: {
    brandTagline: "সোশ্যাল প্ল্যাটফর্ম জুড়ে স্মার্ট ডাউনলোড।",
    language: "ভাষা",
    moreOptions: "আরও অপশন",
    privacyPolicy: "প্রাইভেসি পলিসি",
    developerInfo: "Developer API",
    onlineScanner: "অনলাইন স্ক্যানার",
    close: "বন্ধ করুন",
    privacyTitle: "প্রাইভেসি পলিসি",
    privacyParagraphs: [
      "fetchVid আপনার ডাউনলোড সম্পন্ন করতে প্রয়োজনীয় লিংক, ফরম্যাট ও টেকনিক্যাল জব ডেটা প্রক্রিয়া করে।",
      "ডাউনলোড ফাইল অস্থায়ীভাবে সংরক্ষণ করা হয় এবং মেয়াদ শেষ হলে স্বয়ংক্রিয়ভাবে মুছে ফেলা হয়। ব্যক্তিগত ব্যবহার ডেটা বিক্রি বা শেয়ার করা হয় না।",
      "আপনার UI ভাষা মনে রাখতে browser cookie-তে language preference সংরক্ষণ করা হয়।"
    ],
    developerTitle: "Developer API",
    developerParagraphs: [
      "নিচের local backend endpoints use করে URL probe, job create, status poll এবং file download করতে পারবেন।",
      "সব example default local setup-এর জন্য তৈরি: frontend port 3000 এবং backend port 8000।",
      "Base URL current hostname অনুযায়ী নিজে থেকেই update হয়।"
    ],
    scannerTitle: "অনলাইন স্ক্যানার",
    scannerIntro:
      "নিচের phone link মোবাইলে খুলুন, camera permission দিন, তারপর QR code scan করুন। scan হওয়া URL সাথে সাথে এই desktop page-এ দেখাবে।",
    scannerNameLabel: "URL NAME",
    scannerNamePlaceholder: "url name দিন",
    scannerUseName: "নাম ব্যবহার করুন",
    scannerNameHint: "এই নামটাই permanent scanner link হবে। যেমন: shofiul",
    scannerPhoneLink: "PHONE LINK",
    scannerOpenPhone: "স্ক্যানার খুলুন",
    scannerCopyLink: "লিংক কপি",
    scannerLinkCopied: "Phone link কপি হয়েছে।",
    scannerLinkHint: "এই page মোবাইলে খুলে QR code scan করলে result desktop-এ sync হবে।",
    scannerLocalhostWarning:
      "এখন page localhost-এ খোলা আছে। ফোন থেকে use করতে চাইলে localhost-এর বদলে PC IP দিয়ে fetchVid খুলুন।",
    scannerLatest: "সর্বশেষ scan করা URL",
    scannerEmpty: "এখনও কোনো scan আসেনি।",
    scannerCopyUrls: "URL কপি",
    scannerUrlsCopied: "Scan করা URL কপি হয়েছে।",
    scannerClearUrls: "URL মুছুন",
    heroDescription:
      "YouTube, Facebook, Instagram, TikTok এবং Pinterest থেকে ভিডিও ডাউনলোড করুন। MP3/MP4 কোয়ালিটি বেছে জব শুরু করুন, জব শেষ হলে ফাইল অটো ডাউনলোড হবে।",
    videoUrlLabel: "ভিডিও URL",
    enterUrlPlaceholder: "ভিডিও লিংক দিন",
    paste: "পেস্ট",
    detectedPlatform: "ডিটেক্টেড প্ল্যাটফর্ম",
    detectingPreview: "লিংক ডিটেক্ট ও প্রিভিউ আনা হচ্ছে...",
    pasteHint: "সাপোর্টেড URL পেস্ট করলে thumbnail, title এবং platform দেখাবে।",
    duration: "দৈর্ঘ্য",
    platform: "প্ল্যাটফর্ম",
    outputType: "আউটপুট টাইপ",
    audioBitrate: "অডিও বিটরেট",
    videoQuality: "ভিডিও কোয়ালিটি",
    autoDetect: "অটো ডিটেক্ট",
    mp3: "MP3",
    videoMp4: "ভিডিও (MP4)",
    downloadVideo: "ভিডিও ডাউনলোড",
    queueing: "কিউ করা হচ্ছে...",
    status: "স্ট্যাটাস",
    message: "মেসেজ",
    processing: "প্রসেসিং চলছে...",
    download: "ডাউনলোড",
    fileFallback: "ফাইল",
    unknown: "অজানা",
    articleTitle: "সেরা মাল্টি-প্ল্যাটফর্ম ভিডিও ডাউনলোডার",
    articleIntro:
      "fetchVid দ্রুত এবং সহজভাবে YouTube, Facebook, Instagram, TikTok ও Pinterest থেকে মিডিয়া ডাউনলোডের জন্য তৈরি। নতুন ব্যবহারকারী থেকে নিয়মিত ব্যবহারকারী সবার জন্য ইন্টারফেসটি সহজ রাখা হয়েছে।",
    articleParagraphOne:
      "fetchVid দিয়ে কয়েক ক্লিকেই MP4 ভিডিও ডাউনলোড বা MP3 অডিও বের করতে পারবেন। লিংক পেস্ট করুন, কোয়ালিটি বেছে নিন, তারপর বাকি কাজ কিউ সিস্টেম করে দেবে। live progress এবং thumbnail preview থাকায় পুরো প্রক্রিয়া পরিষ্কার বোঝা যায়।",
    articleParagraphTwo:
      "ডেস্কটপ ও মোবাইল দুই জায়গাতেই দ্রুত ও ব্যবহারবান্ধব অভিজ্ঞতা দিতে প্ল্যাটফর্মটি অপ্টিমাইজ করা হয়েছে। fetchVid প্রয়োজনীয় অপশনগুলোই রাখে: platform detection, quality control, এবং জব শেষ হলে automatic file delivery।",
    featureCards: [
      {
        code: "FAST",
        title: "দ্রুত কিউ ও ডাউনলোড",
        description:
          "fetchVid দ্রুত জব শুরু করে এবং live progress দেখায়, ফলে ফাইল কখন প্রস্তুত হবে সহজে বোঝা যায়।"
      },
      {
        code: "SMART",
        title: "অটো প্ল্যাটফর্ম ডিটেকশন",
        description:
          "লিংক পেস্ট করলেই fetchVid নিজে থেকেই YouTube, Facebook, Instagram, TikTok বা Pinterest চিনে নেয়।"
      },
      {
        code: "HD",
        title: "MP4 এবং MP3 একাধিক অপশন",
        description:
          "আপনার প্রয়োজন অনুযায়ী ভিডিও কোয়ালিটি বা অডিও বিটরেট বেছে নিতে পারবেন।"
      },
      {
        code: "SAFE",
        title: "সহজ ও পরিষ্কার ওয়ার্কফ্লো",
        description:
          "কোনো জটিলতা নেই। এক জায়গাতেই link, preview, format select আর live status।"
      }
    ],
    howTitle: "fetchVid যেভাবে কাজ করে",
    howSteps: [
      {
        title: "লিংক পেস্ট করুন",
        description: "সাপোর্টেড প্ল্যাটফর্মের URL ইনপুট বক্সে দিন এবং ডাউনলোড চাপুন।"
      },
      {
        title: "কোয়ালিটি নির্বাচন করুন",
        description: "MP3 বা MP4 বেছে বিটরেট/ভিডিও কোয়ালিটি সেট করে জব শুরু করুন।"
      },
      {
        title: "প্রগ্রেস দেখে সেভ করুন",
        description: "লাইভ প্রগ্রেস দেখুন, জব শেষ হলে ফাইল স্বয়ংক্রিয়ভাবে ডাউনলোড হবে।"
      }
    ],
    footerTagline: "দ্রুত। পরিষ্কার। ব্যবহারবান্ধব ভিডিও ডাউনলোড।",
    footerPolicy: "শুধুমাত্র আপনার নিজের বা অনুমতিপ্রাপ্ত কনটেন্ট ডাউনলোড করুন।",
    footerBuilt: "fetchVid. ক্রিয়েটরদের জন্য তৈরি।",
    invalidUrlError: "একটি valid YouTube, Facebook, Instagram, TikTok বা Pinterest URL দিন।",
    clipboardUnavailable: "এই ব্রাউজারে clipboard paste সাপোর্টেড না।",
    clipboardEmpty: "Clipboard খালি আছে।",
    clipboardPermissionError: "Clipboard পড়া যায়নি। permission allow করে আবার চেষ্টা করুন।",
    bulkTitle: "মাল্টি-লিংক কিউ ডাউনলোডার",
    bulkHelper: "এক বা একাধিক লিংক দিন। Enter বা comma দিলে প্রতিটি লিংক queue tag হিসেবে যোগ হবে।",
    bulkInputPlaceholder: "লিংক দিন, তারপর Enter বা comma চাপুন",
    addToQueue: "কিউতে যোগ করুন",
    clearQueue: "কিউ খালি করুন",
    startQueue: "কিউ ডাউনলোড শুরু",
    runningQueue: "কিউ চলছে...",
    queueEmpty: "এখনও কোনো লিংক যোগ করা হয়নি।",
    queueStatus: "স্ট্যাটাস",
    queueTitle: "টাইটেল",
    queueTitleLoading: "টাইটেল লোড হচ্ছে...",
    queueTitleUnknown: "অজানা টাইটেল",
    queueLink: "লিংক",
    queueProgress: "প্রগ্রেস",
    queueInvalidWarning: "কিছু লিংক সাপোর্টেড না হওয়ায় বাদ দেওয়া হয়েছে।",
    removeLink: "লিংক মুছুন",
    bulkStatusPending: "পেন্ডিং",
    bulkStatusRunning: "চলছে",
    bulkStatusCompleted: "সম্পন্ন",
    bulkStatusFailed: "ফেইলড",
    bulkToggleShow: "কিউ দেখুন",
    bulkToggleHide: "কিউ লুকান"
  }
};

function detectPlatformFromUrl(value: string): Platform | null {
  const lower = value.toLowerCase();
  if (lower.includes("youtube.com/") || lower.includes("youtu.be/")) {
    return "youtube";
  }
  if (lower.includes("facebook.com/") || lower.includes("fb.watch/")) {
    return "facebook";
  }
  if (lower.includes("instagram.com/") || lower.includes("instagr.am/")) {
    return "instagram";
  }
  if (lower.includes("tiktok.com/")) {
    return "tiktok";
  }
  if (/pinterest\.[a-z.]+\//.test(lower) || lower.includes("pin.it/")) {
    return "pinterest";
  }
  return null;
}

function isLikelySupportedUrl(value: string): boolean {
  return detectPlatformFromUrl(value) !== null;
}

function readCookie(name: string): string | null {
  if (typeof document === "undefined") {
    return null;
  }

  const token = document.cookie
    .split(";")
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(`${name}=`));

  if (!token) {
    return null;
  }

  return decodeURIComponent(token.slice(name.length + 1));
}

function writeCookie(name: string, value: string): void {
  if (typeof document === "undefined") {
    return;
  }

  document.cookie = `${name}=${encodeURIComponent(value)}; Max-Age=31536000; Path=/; SameSite=Lax`;
}

function formatDuration(seconds: number | null | undefined, lang: UiLanguage): string {
  if (!seconds || Number.isNaN(seconds)) {
    return COPY[lang].unknown;
  }

  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return lang === "bn" ? `${m}মি ${s}সে` : `${m}m ${s}s`;
}

function platformLabel(platform: Platform, lang: UiLanguage): string {
  if (lang === "bn") {
    switch (platform) {
      case "youtube":
        return "ইউটিউব";
      case "facebook":
        return "ফেসবুক";
      case "instagram":
        return "ইনস্টাগ্রাম";
      case "tiktok":
        return "টিকটক";
      case "pinterest":
        return "পিন্টারেস্ট";
      default:
        return COPY.bn.autoDetect;
    }
  }

  switch (platform) {
    case "youtube":
      return "YouTube";
    case "facebook":
      return "Facebook";
    case "instagram":
      return "Instagram";
    case "tiktok":
      return "TikTok";
    case "pinterest":
      return "Pinterest";
    default:
      return COPY.en.autoDetect;
  }
}

function getDeveloperApiBase(): string {
  if (typeof window === "undefined") {
    return "http://127.0.0.1:8000";
  }

  const host = window.location.hostname || "127.0.0.1";
  return `http://${host}:8000`;
}

function buildApiDocs(lang: UiLanguage, apiBase: string): ApiDocItem[] {
  const probeRequest = `{
  "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  "platform": "auto"
}`;

  const probeResponse = `{
  "platform_detected": "youtube",
  "title": "Example title",
  "duration_seconds": 213,
  "thumbnail": "https://i.ytimg.com/vi/.../maxresdefault.jpg",
  "thumbnail_proxy_url": "/api/v1/thumbnail?url=...",
  "audio_bitrates": [128, 192, 256, 320],
  "video_qualities": [360, 720, 1080]
}`;

  const mp3JobRequest = `{
  "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  "platform": "auto",
  "kind": "mp3",
  "audio_bitrate": 192
}`;

  const videoJobRequest = `{
  "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  "platform": "auto",
  "kind": "video",
  "video_height": 1080
}`;

  const jobResponse = `{
  "id": "ab12cd34ef56",
  "platform": "youtube",
  "kind": "mp3",
  "status": "queued",
  "progress": 0,
  "message": "Queued",
  "error": null,
  "file_name": null,
  "download_url": null,
  "created_at": "2026-03-14T09:12:00Z",
  "updated_at": "2026-03-14T09:12:00Z"
}`;

  const completedJobResponse = `{
  "id": "ab12cd34ef56",
  "platform": "youtube",
  "kind": "mp3",
  "status": "completed",
  "progress": 100,
  "message": "Ready for download",
  "error": null,
  "file_name": "example.mp3",
  "download_url": "/api/v1/jobs/ab12cd34ef56/download",
  "created_at": "2026-03-14T09:12:00Z",
  "updated_at": "2026-03-14T09:12:25Z"
}`;

  if (lang === "bn") {
    return [
      {
        method: "GET",
        path: "/health",
        summary: "Backend live আছে কিনা check করার সবচেয়ে সহজ endpoint।",
        successBody: `{
  "status": "ok"
}`,
        fetchExample: `fetch("${apiBase}/health")
  .then((response) => response.json())
  .then((data) => console.log(data));`,
        curlExample: `curl "${apiBase}/health"`
      },
      {
        method: "POST",
        path: "/api/v1/probe",
        summary: "Video URL probe করে title, duration, thumbnail আর available quality ফেরত দেয়।",
        requestBody: probeRequest,
        successBody: probeResponse,
        fetchExample: `fetch("${apiBase}/api/v1/probe", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(${probeRequest})
})
  .then((response) => response.json())
  .then((data) => console.log(data));`,
        curlExample: `curl -X POST "${apiBase}/api/v1/probe" ^
  -H "Content-Type: application/json" ^
  -d "${probeRequest.replace(/\n/g, "").replace(/"/g, '\\"')}"`,
        notes: [
          `"platform" এ "auto", "youtube", "facebook", "instagram", "tiktok", "pinterest" দেওয়া যায়।`,
          `Thumbnail দরকার হলে "thumbnail_proxy_url" use করুন।`
        ]
      },
      {
        method: "POST",
        path: "/api/v1/jobs",
        summary: "Download job create করে। MP3 বা MP4 দুই ভাবেই request করা যায়।",
        requestBody: `${mp3JobRequest}

// অথবা video request
${videoJobRequest}`,
        successBody: jobResponse,
        fetchExample: `fetch("${apiBase}/api/v1/jobs", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(${mp3JobRequest})
})
  .then((response) => response.json())
  .then((job) => console.log(job.id));`,
        curlExample: `curl -X POST "${apiBase}/api/v1/jobs" ^
  -H "Content-Type: application/json" ^
  -d "${mp3JobRequest.replace(/\n/g, "").replace(/"/g, '\\"')}"`,
        notes: [
          '"kind": "mp3" হলে `audio_bitrate` দিন।',
          '"kind": "video" হলে `video_height` দিন।'
        ]
      },
      {
        method: "GET",
        path: "/api/v1/jobs/{job_id}",
        summary: "Job status poll করে progress, message, completed হলে download URL ফেরত দেয়।",
        successBody: completedJobResponse,
        fetchExample: `const jobId = "ab12cd34ef56";

fetch("${apiBase}/api/v1/jobs/" + jobId)
  .then((response) => response.json())
  .then((job) => console.log(job.status, job.progress, job.download_url));`,
        curlExample: `curl "${apiBase}/api/v1/jobs/ab12cd34ef56"`,
        notes: [`Status values: "queued", "running", "completed", "failed"`]
      },
      {
        method: "GET",
        path: "/api/v1/jobs/{job_id}/download",
        summary: "Completed file direct download করে। Browser-এ direct open বা `window.location` দিয়েও call করা যায়।",
        successBody: `Binary file response`,
        fetchExample: `const jobId = "ab12cd34ef56";
window.location.href = "${apiBase}/api/v1/jobs/" + jobId + "/download";`,
        curlExample: `curl -L "${apiBase}/api/v1/jobs/ab12cd34ef56/download" -o output.mp3`,
        notes: [`Job completed না হলে 409 বা 410 response আসতে পারে।`]
      }
    ];
  }

  return [
    {
      method: "GET",
      path: "/health",
      summary: "Use this to verify that the backend is online before sending download requests.",
      successBody: `{
  "status": "ok"
}`,
      fetchExample: `fetch("${apiBase}/health")
  .then((response) => response.json())
  .then((data) => console.log(data));`,
      curlExample: `curl "${apiBase}/health"`
    },
    {
      method: "POST",
      path: "/api/v1/probe",
      summary: "Probe a media URL and get title, duration, thumbnail, and available quality options.",
      requestBody: probeRequest,
      successBody: probeResponse,
      fetchExample: `fetch("${apiBase}/api/v1/probe", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(${probeRequest})
})
  .then((response) => response.json())
  .then((data) => console.log(data));`,
      curlExample: `curl -X POST "${apiBase}/api/v1/probe" ^
  -H "Content-Type: application/json" ^
  -d "${probeRequest.replace(/\n/g, "").replace(/"/g, '\\"')}"`,
      notes: [
        `Valid platform values: "auto", "youtube", "facebook", "instagram", "tiktok", "pinterest".`,
        `Use "thumbnail_proxy_url" if you want a browser-safe thumbnail URL.`
      ]
    },
    {
      method: "POST",
      path: "/api/v1/jobs",
      summary: "Create a new download job for MP3 or MP4 output.",
      requestBody: `${mp3JobRequest}

// or a video job
${videoJobRequest}`,
      successBody: jobResponse,
      fetchExample: `fetch("${apiBase}/api/v1/jobs", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(${mp3JobRequest})
})
  .then((response) => response.json())
  .then((job) => console.log(job.id));`,
      curlExample: `curl -X POST "${apiBase}/api/v1/jobs" ^
  -H "Content-Type: application/json" ^
  -d "${mp3JobRequest.replace(/\n/g, "").replace(/"/g, '\\"')}"`,
      notes: [
        `For MP3 jobs send "kind": "mp3" with "audio_bitrate".`,
        `For MP4 jobs send "kind": "video" with "video_height".`
      ]
    },
    {
      method: "GET",
      path: "/api/v1/jobs/{job_id}",
      summary: "Poll a job until it becomes completed or failed.",
      successBody: completedJobResponse,
      fetchExample: `const jobId = "ab12cd34ef56";

fetch("${apiBase}/api/v1/jobs/" + jobId)
  .then((response) => response.json())
  .then((job) => console.log(job.status, job.progress, job.download_url));`,
      curlExample: `curl "${apiBase}/api/v1/jobs/ab12cd34ef56"`,
      notes: [`Status values: "queued", "running", "completed", "failed".`]
    },
    {
      method: "GET",
      path: "/api/v1/jobs/{job_id}/download",
      summary: "Download the finished file directly once the job is completed.",
      successBody: `Binary file response`,
      fetchExample: `const jobId = "ab12cd34ef56";
window.location.href = "${apiBase}/api/v1/jobs/" + jobId + "/download";`,
      curlExample: `curl -L "${apiBase}/api/v1/jobs/ab12cd34ef56/download" -o output.mp3`,
      notes: [`If the file is not ready yet, the backend can return 409 or 410.`]
    }
  ];
}

export default function Home() {
  const [url, setUrl] = useState("");
  const [platform, setPlatform] = useState<Platform>("auto");
  const [kind, setKind] = useState<"mp3" | "video">("video");
  const [audioBitrate, setAudioBitrate] = useState(192);
  const [videoHeight, setVideoHeight] = useState(1080);
  const [preview, setPreview] = useState<ProbeResponse | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [job, setJob] = useState<JobResponse | null>(null);
  const [isCreatingJob, setIsCreatingJob] = useState(false);
  const [autoDownloadedJobId, setAutoDownloadedJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bulkInput, setBulkInput] = useState("");
  const [bulkLinks, setBulkLinks] = useState<string[]>([]);
  const [bulkJobs, setBulkJobs] = useState<BulkJobItem[]>([]);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [isBulkRunning, setIsBulkRunning] = useState(false);
  const [bulkCurrentIndex, setBulkCurrentIndex] = useState<number | null>(null);
  const [isBulkExpanded, setIsBulkExpanded] = useState(false);
  const [lang, setLang] = useState<UiLanguage>("en");
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [activeInfoPanel, setActiveInfoPanel] = useState<InfoPanelType>(null);
  const [isLangAnimating, setIsLangAnimating] = useState(false);
  const [scannerNameInput, setScannerNameInput] = useState("");
  const [activeScannerName, setActiveScannerName] = useState("");
  const [scannerBox, setScannerBox] = useState<ScannerBoxResponse | null>(null);
  const [scannerError, setScannerError] = useState<string | null>(null);
  const [isScannerLinkCopied, setIsScannerLinkCopied] = useState(false);
  const [isScannerUrlsCopied, setIsScannerUrlsCopied] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const bulkJobRefs = useRef<Array<HTMLElement | null>>([]);
  const langApplyTimerRef = useRef<number | null>(null);
  const langDoneTimerRef = useRef<number | null>(null);
  const scannerCopyTimerRef = useRef<number | null>(null);

  const copy = COPY[lang];
  const developerApiBase = useMemo(() => getDeveloperApiBase(), []);
  const developerApiDocs = useMemo(() => buildApiDocs(lang, developerApiBase), [developerApiBase, lang]);
  const developerFlow = useMemo(
    () =>
      lang === "bn"
        ? [
            "প্রথমে /health call করে backend live আছে কিনা check করুন।",
            "তারপর /api/v1/probe call করে title, thumbnail, quality options নিন।",
            "এরপর /api/v1/jobs দিয়ে job create করুন এবং returned id save করুন।",
            "Finally /api/v1/jobs/{job_id} poll করুন, completed হলে /download URL call করুন।"
          ]
        : [
            "Call /health first to verify that the backend is online.",
            "Use /api/v1/probe to fetch title, thumbnail, and quality options.",
            "Create a download job with /api/v1/jobs and save the returned id.",
            "Poll /api/v1/jobs/{job_id} until completed, then open the /download URL."
          ],
    [lang]
  );

  function getBulkStatusLabel(status: BulkJobStatus): string {
    if (status === "running") {
      return copy.bulkStatusRunning;
    }
    if (status === "completed") {
      return copy.bulkStatusCompleted;
    }
    if (status === "failed") {
      return copy.bulkStatusFailed;
    }
    return copy.bulkStatusPending;
  }

  function titleFromFileName(fileName: string | null | undefined): string | null {
    if (!fileName) {
      return null;
    }
    const trimmed = fileName.trim();
    if (!trimmed) {
      return null;
    }
    return trimmed.replace(/\.[^.]+$/, "");
  }

  const downloadHref = useMemo(() => {
    if (!job?.download_url) {
      return null;
    }
    return buildFileUrl(job.download_url);
  }, [job]);

  const previewThumbnailSrc = useMemo(() => {
    if (!preview) {
      return null;
    }
    const thumbnailCandidate = preview.thumbnail_proxy_url ?? preview.thumbnail ?? null;
    if (!thumbnailCandidate) {
      return null;
    }
    return buildFileUrl(thumbnailCandidate);
  }, [preview]);

  const detectedPlatform = useMemo<Platform>(() => {
    if (preview?.platform_detected && preview.platform_detected !== "auto") {
      return preview.platform_detected;
    }

    const fromUrl = detectPlatformFromUrl(url);
    if (fromUrl) {
      return fromUrl;
    }

    if (platform !== "auto") {
      return platform;
    }

    return "auto";
  }, [platform, preview, url]);

  const uiVibePlatform = useMemo<"neutral" | "youtube" | "facebook" | "instagram" | "tiktok" | "pinterest">(() => {
    const trimmed = url.trim();
    if (!trimmed || !isLikelySupportedUrl(trimmed)) {
      return "neutral";
    }
    if (detectedPlatform === "auto") {
      return "neutral";
    }
    return detectedPlatform;
  }, [detectedPlatform, url]);

  const videoOptions = useMemo(() => {
    if (!preview?.video_qualities?.length) {
      return VIDEO_HEIGHTS;
    }
    return [...new Set(preview.video_qualities)].sort((a, b) => a - b);
  }, [preview]);

  const audioOptions = useMemo(() => {
    if (!preview?.audio_bitrates?.length) {
      return AUDIO_BITRATES;
    }
    return [...new Set(preview.audio_bitrates)].sort((a, b) => a - b);
  }, [preview]);

  const ringProgress = useMemo(() => {
    if (!job) {
      return 0;
    }
    return Math.max(0, Math.min(100, job.progress));
  }, [job]);

  const ringClass = useMemo(() => {
    if (!job) {
      return "is-idle";
    }
    return `is-${job.status}`;
  }, [job]);

  const ringStyle = useMemo<CSSProperties>(
    () =>
      ({
        ["--ring-progress" as string]: `${ringProgress}%`
      }) as CSSProperties,
    [ringProgress]
  );

  const scannerPhoneUrl = useMemo(() => {
    if (!activeScannerName) {
      return "";
    }
    return `${getFrontendBase()}/scanner?name=${encodeURIComponent(activeScannerName)}`;
  }, [activeScannerName]);

  const scannerLinkReachable = useMemo(() => {
    if (!scannerPhoneUrl) {
      return false;
    }
    try {
      const parsed = new URL(scannerPhoneUrl);
      return parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1";
    } catch {
      return false;
    }
  }, [scannerPhoneUrl]);

  const triggerDirectDownload = useCallback((fileUrl: string, fileName: string) => {
    const autoLink = document.createElement("a");
    autoLink.href = fileUrl;
    autoLink.download = fileName;
    autoLink.rel = "noopener";
    document.body.appendChild(autoLink);
    autoLink.click();
    autoLink.remove();
  }, []);

  const ensureScannerBox = useCallback(async (scannerName: string) => {
    setScannerError(null);
    try {
      const latest = await apiRequest<ScannerBoxResponse>(`/api/v1/scanner/boxes/${encodeURIComponent(scannerName)}`, {
        method: "PUT"
      });
      setScannerBox(latest);
      return latest;
    } catch (scannerBoxError) {
      const message = (scannerBoxError as Error).message;
      setScannerError(message);
      throw scannerBoxError;
    }
  }, []);

  const handleCopyScannerLink = useCallback(async () => {
    if (!scannerPhoneUrl) {
      return;
    }

    try {
      const copied = await copyText(scannerPhoneUrl);
      if (!copied) {
        setScannerError(copy.clipboardPermissionError);
        return;
      }
      setIsScannerUrlsCopied(false);
      setIsScannerLinkCopied(true);
      if (scannerCopyTimerRef.current) {
        window.clearTimeout(scannerCopyTimerRef.current);
      }
      scannerCopyTimerRef.current = window.setTimeout(() => {
        setIsScannerLinkCopied(false);
      }, 1800);
    } catch {
      setScannerError(copy.clipboardPermissionError);
    }
  }, [copy.clipboardPermissionError, scannerPhoneUrl]);

  const handleOpenScannerLink = useCallback(() => {
    if (!scannerPhoneUrl) {
      return;
    }
    window.open(scannerPhoneUrl, "_blank", "noopener,noreferrer");
  }, [scannerPhoneUrl]);

  const handleCopyScannerUrls = useCallback(async () => {
    if (!scannerBox?.combined_value) {
      return;
    }

    try {
      const copied = await copyText(scannerBox.combined_value);
      if (!copied) {
        setScannerError(copy.clipboardPermissionError);
        return;
      }
      setIsScannerLinkCopied(false);
      setIsScannerUrlsCopied(true);
      if (scannerCopyTimerRef.current) {
        window.clearTimeout(scannerCopyTimerRef.current);
      }
      scannerCopyTimerRef.current = window.setTimeout(() => {
        setIsScannerUrlsCopied(false);
      }, 1800);
    } catch {
      setScannerError(copy.clipboardPermissionError);
    }
  }, [copy.clipboardPermissionError, scannerBox?.combined_value]);

  const handleClearScannerUrls = useCallback(async () => {
    if (!activeScannerName) {
      return;
    }

    try {
      const cleared = await apiRequest<ScannerBoxResponse>(
        `/api/v1/scanner/boxes/${encodeURIComponent(activeScannerName)}`,
        {
          method: "DELETE"
        }
      );
      setScannerBox(cleared);
      setIsScannerUrlsCopied(false);
      setScannerError(null);
    } catch (clearError) {
      setScannerError((clearError as Error).message);
    }
  }, [activeScannerName]);

  const infoTitle =
    activeInfoPanel === "developer"
      ? copy.developerTitle
      : activeInfoPanel === "scanner"
        ? copy.scannerTitle
        : copy.privacyTitle;
  const infoParagraphs =
    activeInfoPanel === "developer"
      ? copy.developerParagraphs
      : activeInfoPanel === "scanner"
        ? [copy.scannerIntro]
        : copy.privacyParagraphs;

  useEffect(() => {
    const savedLang = readCookie(LANG_COOKIE);
    if (savedLang === "en" || savedLang === "bn") {
      setLang(savedLang);
    }
    setKind("video");
    if (typeof window !== "undefined") {
      const savedScannerName = window.localStorage.getItem(SCANNER_NAME_KEY) ?? "";
      if (savedScannerName) {
        setScannerNameInput(savedScannerName);
        setActiveScannerName(savedScannerName);
      }
    }
  }, []);

  useEffect(() => {
    writeCookie(LANG_COOKIE, lang);
    if (typeof document !== "undefined") {
      document.documentElement.lang = lang;
    }
  }, [lang]);

  useEffect(() => {
    return () => {
      if (langApplyTimerRef.current) {
        window.clearTimeout(langApplyTimerRef.current);
      }
      if (langDoneTimerRef.current) {
        window.clearTimeout(langDoneTimerRef.current);
      }
      if (scannerCopyTimerRef.current) {
        window.clearTimeout(scannerCopyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (!menuRef.current || menuRef.current.contains(target)) {
        return;
      }
      setIsMenuOpen(false);
    };

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
    };
  }, []);

  useEffect(() => {
    if (bulkCurrentIndex === null || !isBulkExpanded) {
      return;
    }

    const timer = window.setTimeout(() => {
      const activeCard = bulkJobRefs.current[bulkCurrentIndex];
      activeCard?.scrollIntoView({
        behavior: "smooth",
        block: "center",
        inline: "nearest",
      });
    }, 120);

    return () => {
      window.clearTimeout(timer);
    };
  }, [bulkCurrentIndex, isBulkExpanded, bulkJobs.length]);

  useEffect(() => {
    if (activeInfoPanel !== "scanner") {
      return;
    }

    if (!activeScannerName) {
      return;
    }

    void ensureScannerBox(activeScannerName);

    const streamUrl = `${getApiBase()}/api/v1/scanner/stream/${encodeURIComponent(activeScannerName)}`;
    const source = new EventSource(streamUrl);
    source.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as ScannerBoxResponse;
        setScannerBox(payload);
        setScannerError(null);
      } catch {
        setScannerError("Could not read scanner stream data.");
      }
    };
    source.onerror = () => {
      setScannerError("Scanner stream disconnected. Trying to reconnect...");
    };

    return () => {
      source.close();
    };
  }, [activeInfoPanel, activeScannerName, ensureScannerBox]);

  function handleScannerNameSubmit() {
    const normalized = normalizeScannerName(scannerNameInput);
    if (!normalized) {
      setScannerError("Enter a valid scanner name first.");
      return;
    }
    setScannerError(null);
    setScannerNameInput(normalized);
    setActiveScannerName(normalized);
    setScannerBox(null);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(SCANNER_NAME_KEY, normalized);
    }
  }

  useEffect(() => {
    if (!job?.id) {
      return;
    }

    if (job.status === "completed" || job.status === "failed") {
      return;
    }

    const timer = window.setInterval(async () => {
      try {
        const next = await apiRequest<JobResponse>(`/api/v1/jobs/${job.id}`, {
          method: "GET"
        });
        setJob(next);
      } catch (pollError) {
        setError((pollError as Error).message);
      }
    }, 1800);

    return () => window.clearInterval(timer);
  }, [job]);

  useEffect(() => {
    const targetUrl = url.trim();

    if (!targetUrl || !isLikelySupportedUrl(targetUrl)) {
      setPreview(null);
      setIsPreviewLoading(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 18000);
      setIsPreviewLoading(true);
      try {
        const response = await apiRequest<ProbeResponse>("/api/v1/probe", {
          method: "POST",
          signal: controller.signal,
          body: JSON.stringify({ url: targetUrl, platform })
        });
        if (!cancelled) {
          setPreview(response);
        }
      } catch {
        if (!cancelled) {
          setPreview(null);
        }
      } finally {
        if (!cancelled) {
          setIsPreviewLoading(false);
        }
        window.clearTimeout(timeout);
      }
    }, 450);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [platform, url]);

  useEffect(() => {
    if (!job?.id || job.status !== "completed" || !job.download_url) {
      return;
    }

    if (autoDownloadedJobId === job.id) {
      return;
    }

    triggerDirectDownload(buildFileUrl(job.download_url), job.file_name ?? "media.bin");
    setAutoDownloadedJobId(job.id);
  }, [autoDownloadedJobId, job, triggerDirectDownload]);

  async function handlePasteFromClipboard() {
    setError(null);

    if (!navigator.clipboard || !navigator.clipboard.readText) {
      setError(copy.clipboardUnavailable);
      return;
    }

    try {
      const clipboardText = (await navigator.clipboard.readText()).trim();
      if (!clipboardText) {
        setError(copy.clipboardEmpty);
        return;
      }
      setUrl(clipboardText);
    } catch {
      setError(copy.clipboardPermissionError);
    }
  }

  async function handleStartDownload(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (!url.trim()) {
      setError(copy.invalidUrlError);
      return;
    }

    setIsCreatingJob(true);
    try {
      const payload =
        kind === "mp3"
          ? { url, platform, kind, audio_bitrate: audioBitrate }
          : { url, platform, kind, video_height: videoHeight };

      const created = await apiRequest<JobResponse>("/api/v1/jobs", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      setJob(created);
      setAutoDownloadedJobId(null);
    } catch (createError) {
      setError((createError as Error).message);
    } finally {
      setIsCreatingJob(false);
    }
  }

  function addLinksToQueue(raw: string): number {
    const parsed = extractCandidateLinks(raw);
    if (!parsed.length) {
      return 0;
    }

    const valid = parsed.filter((item) => isLikelySupportedUrl(item));
    const invalidCount = parsed.length - valid.length;

    if (invalidCount > 0) {
      setBulkError(copy.queueInvalidWarning);
    } else {
      setBulkError(null);
    }

    if (!valid.length) {
      return 0;
    }

    setBulkLinks((prev) => {
      const next = [...prev];
      for (const link of valid) {
        if (!next.includes(link)) {
          next.push(link);
        }
      }
      return next;
    });
    return valid.length;
  }

  function handleBulkInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter" && event.key !== ",") {
      return;
    }
    event.preventDefault();
    const added = addLinksToQueue(bulkInput);
    if (added > 0 || bulkInput.trim()) {
      setBulkInput("");
    }
  }

  function handleBulkInputPaste(event: ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData.getData("text");
    if (!pasted.includes("\n") && !pasted.includes(",")) {
      return;
    }
    event.preventDefault();
    addLinksToQueue(pasted);
  }

  function removeQueuedLink(index: number) {
    if (isBulkRunning) {
      return;
    }
    setBulkLinks((prev) => prev.filter((_, i) => i !== index));
  }

  function clearBulkQueue() {
    if (isBulkRunning) {
      return;
    }
    setBulkLinks([]);
    setBulkJobs([]);
    setBulkInput("");
    setBulkError(null);
    setBulkCurrentIndex(null);
  }

  async function startBulkQueueDownload() {
    if (isBulkRunning) {
      return;
    }

    setIsBulkExpanded(true);

    const addedFromInput = addLinksToQueue(bulkInput);
    if (addedFromInput > 0 || bulkInput.trim()) {
      setBulkInput("");
    }

    const queueLinks = [...bulkLinks, ...extractCandidateLinks(bulkInput).filter(isLikelySupportedUrl)].filter(
      (link, index, arr) => arr.indexOf(link) === index
    );
    if (!queueLinks.length) {
      setBulkError(copy.queueEmpty);
      return;
    }

    const initialItems: BulkJobItem[] = queueLinks.map((link) => ({
      url: link,
      title: null,
      titleStatus: "loading",
      status: "pending",
      progress: 0,
      message: copy.bulkStatusPending,
      platform: detectPlatformFromUrl(link) ?? "auto",
      fileName: null,
      downloadUrl: null
    }));

    setBulkLinks(queueLinks);
    setBulkJobs(initialItems);
    setBulkError(null);
    setIsBulkRunning(true);

    queueLinks.forEach((link, index) => {
      void (async () => {
        try {
          const probe = await apiRequest<ProbeResponse>("/api/v1/probe", {
            method: "POST",
            body: JSON.stringify({ url: link, platform })
          });
          setBulkJobs((prev) =>
            prev.map((item, itemIndex) =>
              itemIndex === index
                ? {
                    ...item,
                    title: probe.title?.trim() || null,
                    titleStatus: probe.title?.trim() ? "ready" : "missing",
                    platform: probe.platform_detected !== "auto" ? probe.platform_detected : item.platform
                  }
                : item
            )
          );
        } catch {
          setBulkJobs((prev) =>
            prev.map((item, itemIndex) =>
              itemIndex === index
                ? {
                    ...item,
                    titleStatus: "missing"
                  }
                : item
            )
          );
        }
      })();
    });

    for (let index = 0; index < queueLinks.length; index += 1) {
      const link = queueLinks[index];
      setBulkCurrentIndex(index);
      setBulkJobs((prev) =>
        prev.map((item, itemIndex) =>
          itemIndex === index ? { ...item, status: "running", progress: 0, message: copy.bulkStatusRunning } : item
        )
      );

      try {
        const payload =
          kind === "mp3"
            ? { url: link, platform, kind, audio_bitrate: audioBitrate }
            : { url: link, platform, kind, video_height: videoHeight };

        const created = await apiRequest<JobResponse>("/api/v1/jobs", {
          method: "POST",
          body: JSON.stringify(payload)
        });

        let latest = created;
        while (latest.status === "queued" || latest.status === "running") {
          setBulkJobs((prev) =>
            prev.map((item, itemIndex) =>
              itemIndex === index
                ? {
                    ...item,
                    status: "running",
                    progress: Math.max(0, Math.min(100, latest.progress)),
                    message: latest.message ?? copy.processing,
                    platform: latest.platform
                  }
                : item
            )
          );
          await sleep(1500);
          latest = await apiRequest<JobResponse>(`/api/v1/jobs/${created.id}`, {
            method: "GET"
          });
        }

        if (latest.status === "completed" && latest.download_url) {
          const resolvedUrl = buildFileUrl(latest.download_url);
          triggerDirectDownload(resolvedUrl, latest.file_name ?? "media.bin");
          setBulkJobs((prev) =>
            prev.map((item, itemIndex) =>
              itemIndex === index
                ? {
                    ...item,
                    status: "completed",
                    progress: 100,
                    message: latest.message ?? copy.bulkStatusCompleted,
                    platform: latest.platform,
                    title: item.title ?? titleFromFileName(latest.file_name),
                    titleStatus: item.title ? item.titleStatus : titleFromFileName(latest.file_name) ? "ready" : "missing",
                    fileName: latest.file_name ?? null,
                    downloadUrl: resolvedUrl
                  }
                : item
            )
          );
        } else {
          setBulkJobs((prev) =>
            prev.map((item, itemIndex) =>
              itemIndex === index
                ? {
                    ...item,
                    status: "failed",
                    progress: Math.max(0, Math.min(100, latest.progress)),
                    message: latest.error ?? latest.message ?? copy.bulkStatusFailed,
                    platform: latest.platform
                  }
                : item
            )
          );
        }
      } catch (bulkJobError) {
        const text = (bulkJobError as Error).message || copy.bulkStatusFailed;
        setBulkJobs((prev) =>
          prev.map((item, itemIndex) =>
            itemIndex === index ? { ...item, status: "failed", message: text, progress: 0 } : item
          )
        );
      }
    }

    setIsBulkRunning(false);
    setBulkCurrentIndex(null);
  }

  function openInfoPanel(type: Exclude<InfoPanelType, null>) {
    setActiveInfoPanel(type);
    setIsMenuOpen(false);
  }

  function handleLanguageChange(nextLang: UiLanguage) {
    if (nextLang === lang) {
      return;
    }

    if (langApplyTimerRef.current) {
      window.clearTimeout(langApplyTimerRef.current);
    }
    if (langDoneTimerRef.current) {
      window.clearTimeout(langDoneTimerRef.current);
    }

    setIsLangAnimating(true);
    setIsMenuOpen(false);

    langApplyTimerRef.current = window.setTimeout(() => {
      setLang(nextLang);
    }, 120);

    langDoneTimerRef.current = window.setTimeout(() => {
      setIsLangAnimating(false);
    }, 320);
  }

  const currentYear = new Date().getFullYear();

  return (
    <div className="page-shell" data-vibe={uiVibePlatform}>
      <div className={`localized-content ${isLangAnimating ? "is-changing" : ""}`}>
        <main className="page-main">
        <header className="top-header">
          <div className="brand-lockup">
            <div className="brand-row">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img alt="fetchVid logo" className="brand-icon" src="/brand/logo.png" />
              <p className="brand-title">fetchVid</p>
            </div>
            <p className="brand-sub">{copy.brandTagline}</p>
          </div>

          <div className="header-actions">
            <div className="lang-switch" aria-label={copy.language} role="group">
              <span className="lang-indicator" data-lang={lang} />
              <button
                className={`lang-btn ${lang === "en" ? "active" : ""}`}
                onClick={() => handleLanguageChange("en")}
                type="button"
              >
                EN
              </button>
              <button
                className={`lang-btn ${lang === "bn" ? "active" : ""}`}
                onClick={() => handleLanguageChange("bn")}
                type="button"
              >
                বাংলা
              </button>
            </div>

            <div className="menu-wrap" ref={menuRef}>
              <button
                aria-expanded={isMenuOpen}
                aria-label={copy.moreOptions}
                className="menu-btn"
                onClick={() => setIsMenuOpen((prev) => !prev)}
                type="button"
              >
                <svg aria-hidden="true" className="menu-icon" viewBox="0 0 24 24">
                  <path
                    d="M6 7.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm6 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm6 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3ZM6 13.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm6 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm6 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3ZM6 19.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm6 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm6 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Z"
                    fill="currentColor"
                  />
                </svg>
              </button>
              {isMenuOpen && (
                <div className="menu-dropdown" role="menu">
                  <button className="menu-item" onClick={() => openInfoPanel("privacy")} type="button">
                    {copy.privacyPolicy}
                  </button>
                  <button className="menu-item" onClick={() => openInfoPanel("scanner")} type="button">
                    {copy.onlineScanner}
                  </button>
                  <button className="menu-item" onClick={() => openInfoPanel("developer")} type="button">
                    {copy.developerInfo}
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {activeInfoPanel && (
          <section className="info-panel" aria-live="polite">
            <div className="info-head">
              <h2>{infoTitle}</h2>
              <button className="info-close" onClick={() => setActiveInfoPanel(null)} type="button">
                {copy.close}
              </button>
            </div>
            {activeInfoPanel === "developer" ? (
              <div className="info-body api-docs">
                <div className="api-doc-intro">
                  {infoParagraphs.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </div>

                <section className="api-doc-block">
                  <h3>{lang === "bn" ? "Base URL" : "Base URL"}</h3>
                  <p>{lang === "bn" ? "Local backend run করলে এই base URL use করুন।" : "Use this base URL when your local backend is running."}</p>
                  <pre className="api-code-block">
                    <code>{developerApiBase}</code>
                  </pre>
                </section>

                <section className="api-doc-block">
                  <h3>{lang === "bn" ? "Recommended Flow" : "Recommended Flow"}</h3>
                  <ol className="api-flow-list">
                    {developerFlow.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                </section>

                <div className="api-doc-grid">
                  {developerApiDocs.map((item) => (
                    <article className="api-doc-card" key={`${item.method}-${item.path}`}>
                      <div className="api-doc-topline">
                        <span className={`api-method api-method-${item.method.toLowerCase()}`}>{item.method}</span>
                        <code className="api-path">{item.path}</code>
                      </div>
                      <p className="api-summary">{item.summary}</p>

                      {item.requestBody && (
                        <div className="api-doc-section">
                          <h4>{lang === "bn" ? "Request Body" : "Request Body"}</h4>
                          <pre className="api-code-block">
                            <code>{item.requestBody}</code>
                          </pre>
                        </div>
                      )}

                      <div className="api-doc-section">
                        <h4>{lang === "bn" ? "Success Response" : "Success Response"}</h4>
                        <pre className="api-code-block">
                          <code>{item.successBody}</code>
                        </pre>
                      </div>

                      <div className="api-doc-section">
                        <h4>{lang === "bn" ? "Fetch Example" : "Fetch Example"}</h4>
                        <pre className="api-code-block">
                          <code>{item.fetchExample}</code>
                        </pre>
                      </div>

                      <div className="api-doc-section">
                        <h4>{lang === "bn" ? "cURL Example" : "cURL Example"}</h4>
                        <pre className="api-code-block">
                          <code>{item.curlExample}</code>
                        </pre>
                      </div>

                      {!!item.notes?.length && (
                        <div className="api-doc-section">
                          <h4>{lang === "bn" ? "Notes" : "Notes"}</h4>
                          <ul className="api-note-list">
                            {item.notes.map((note) => (
                              <li key={note}>{note}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              </div>
            ) : activeInfoPanel === "scanner" ? (
              <div className="info-body scanner-panel">
                <p>{copy.scannerIntro}</p>

                <div className="scanner-card">
                  <div className="field-block">
                    <label className="field-label" htmlFor="scanner-name">
                      {copy.scannerNameLabel}
                    </label>
                    <div className="scanner-link-row">
                      <input
                        className="text-input mono"
                        id="scanner-name"
                        onChange={(event) => setScannerNameInput(normalizeScannerName(event.target.value))}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            handleScannerNameSubmit();
                          }
                        }}
                        placeholder={copy.scannerNamePlaceholder}
                        value={scannerNameInput}
                      />
                      <button className="paste-btn scanner-link-btn" onClick={handleScannerNameSubmit} type="button">
                        {copy.scannerUseName}
                      </button>
                    </div>
                    <p className="scanner-helper">{copy.scannerNameHint}</p>
                  </div>

                  <div className="field-block">
                    <label className="field-label" htmlFor="scanner-phone-link">
                      {copy.scannerPhoneLink}
                    </label>
                    <div className="scanner-link-row">
                      <input className="text-input mono" id="scanner-phone-link" readOnly value={scannerPhoneUrl} />
                      <button
                        className="paste-btn scanner-link-btn"
                        disabled={!scannerPhoneUrl}
                        onClick={handleOpenScannerLink}
                        type="button"
                      >
                        {copy.scannerOpenPhone}
                      </button>
                      <button
                        className="paste-btn scanner-link-btn"
                        disabled={!scannerPhoneUrl}
                        onClick={handleCopyScannerLink}
                        type="button"
                      >
                        {copy.scannerCopyLink}
                      </button>
                    </div>
                    <p className="scanner-helper">
                      {isScannerLinkCopied ? copy.scannerLinkCopied : copy.scannerLinkHint}
                    </p>
                    {!scannerLinkReachable && <p className="error-banner scanner-inline-error">{copy.scannerLocalhostWarning}</p>}
                  </div>

                  <article className="scanner-result-card">
                    <h3>{copy.scannerLatest}</h3>
                    {scannerBox?.combined_value ? (
                      <>
                        <textarea
                          className="scanner-url-box mono"
                          readOnly
                          rows={4}
                          value={scannerBox.combined_value}
                        />
                        <div className="scanner-url-actions">
                          <button
                            className="paste-btn scanner-copy-urls-btn"
                            disabled={!scannerBox?.combined_value}
                            onClick={handleCopyScannerUrls}
                            type="button"
                          >
                            {isScannerUrlsCopied ? copy.scannerUrlsCopied : copy.scannerCopyUrls}
                          </button>
                          <button
                            className="paste-btn scanner-copy-urls-btn"
                            disabled={!scannerBox?.combined_value}
                            onClick={handleClearScannerUrls}
                            type="button"
                          >
                            {copy.scannerClearUrls}
                          </button>
                        </div>
                      </>
                    ) : (
                      <p className="scanner-helper">{copy.scannerEmpty}</p>
                    )}
                  </article>
                </div>

                {scannerError && <p className="error-banner">{scannerError}</p>}
              </div>
            ) : (
              <div className="info-body">
                {infoParagraphs.map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </div>
            )}
          </section>
        )}

        <section className="console-card">
          <header className="console-header">
            <h1>fetchVid</h1>
            <p>{copy.heroDescription}</p>
          </header>

          <form className="downloader-stack" onSubmit={handleStartDownload}>
            <div className="field-block">
              <label className="field-label" htmlFor="url">
                {copy.videoUrlLabel}
              </label>
              <div className="url-row">
                <input
                  id="url"
                  className="text-input mono"
                  onChange={(event) => setUrl(event.target.value)}
                  placeholder={copy.enterUrlPlaceholder}
                  value={url}
                />
                <button className="paste-btn" onClick={handlePasteFromClipboard} type="button">
                  {copy.paste}
                </button>
              </div>
              <p className="detected-line">
                {copy.detectedPlatform}: <span className="mono">{platformLabel(detectedPlatform, lang)}</span>
              </p>
            </div>

            <div className="preview-panel">
              {isPreviewLoading ? (
                <p className="preview-empty">{copy.detectingPreview}</p>
              ) : preview ? (
                <div className="preview-body">
                  <div className={`preview-thumb-frame ${ringClass}`} style={ringStyle}>
                    {previewThumbnailSrc ? (
                      // Next/Image remote setup is intentionally skipped for a local-first flow.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        alt="Video thumbnail preview"
                        className="preview-thumb"
                        referrerPolicy="no-referrer"
                        src={previewThumbnailSrc}
                      />
                    ) : (
                      <div className="preview-thumb placeholder-thumb">No thumbnail</div>
                    )}
                  </div>

                  <div className="preview-meta">
                    <h3>{preview.title}</h3>
                    <p>
                      {copy.duration}: {formatDuration(preview.duration_seconds, lang)}
                    </p>
                    <p>
                      {copy.platform}: <span className="mono">{platformLabel(preview.platform_detected, lang)}</span>
                    </p>
                  </div>
                </div>
              ) : (
                <p className="preview-empty">{copy.pasteHint}</p>
              )}
            </div>

            <div className="options-grid">
              <div className="field-block">
                <label className="field-label" htmlFor="platform">
                  {copy.platform.toUpperCase()}
                </label>
                <select
                  className="text-select"
                  id="platform"
                  onChange={(event) => setPlatform(event.target.value as Platform)}
                  value={platform}
                >
                  <option value="auto">{copy.autoDetect}</option>
                  <option value="youtube">{platformLabel("youtube", lang)}</option>
                  <option value="facebook">{platformLabel("facebook", lang)}</option>
                  <option value="instagram">{platformLabel("instagram", lang)}</option>
                  <option value="tiktok">{platformLabel("tiktok", lang)}</option>
                  <option value="pinterest">{platformLabel("pinterest", lang)}</option>
                </select>
              </div>

              <div className="field-block">
                <label className="field-label" htmlFor="kind">
                  {copy.outputType}
                </label>
                <select
                  className="text-select"
                  id="kind"
                  onChange={(event) => setKind(event.target.value as "mp3" | "video")}
                  value={kind}
                >
                  <option value="video">{copy.videoMp4}</option>
                  <option value="mp3">{copy.mp3}</option>
                </select>
              </div>

              {kind === "mp3" ? (
                <div className="field-block">
                  <label className="field-label" htmlFor="bitrate">
                    {copy.audioBitrate}
                  </label>
                  <select
                    className="text-select"
                    id="bitrate"
                    onChange={(event) => setAudioBitrate(Number(event.target.value))}
                    value={audioBitrate}
                  >
                    {audioOptions.map((bitrate) => (
                      <option key={bitrate} value={bitrate}>
                        {bitrate} kbps
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="field-block">
                  <label className="field-label" htmlFor="height">
                    {copy.videoQuality}
                  </label>
                  <select
                    className="text-select"
                    id="height"
                    onChange={(event) => setVideoHeight(Number(event.target.value))}
                    value={videoHeight}
                  >
                    {videoOptions.map((height) => (
                      <option key={height} value={height}>
                        {height}p
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <button className="download-button" disabled={isCreatingJob} type="submit">
              {isCreatingJob ? copy.queueing : copy.downloadVideo}
            </button>
          </form>

          {error && <p className="error-banner">{error}</p>}

          {job && (
            <section className="status-card" id="status">
              <p>
                <strong>{copy.status}:</strong> {job.status.toUpperCase()}
              </p>
              <p>
                <strong>{copy.platform}:</strong> <span className="mono">{platformLabel(job.platform, lang)}</span>
              </p>
              <p>
                <strong>{copy.message}:</strong> {job.error ?? job.message ?? copy.processing}
              </p>

              <div className="progress-shell">
                <div
                  className="progress-fill"
                  style={{ width: `${Math.max(0, Math.min(100, job.progress))}%` }}
                />
              </div>
              <p className="progress-copy mono">{job.progress.toFixed(1)}%</p>

              {job.status === "completed" && downloadHref && (
                <a className="download-link" href={downloadHref}>
                  {copy.download} {job.file_name ?? copy.fileFallback}
                </a>
              )}
            </section>
          )}

          <section className={`bulk-card ${isBulkRunning ? "is-bulk-live" : ""}`}>
            <div className="bulk-head-row">
              <div className="bulk-head">
                <h2>{copy.bulkTitle}</h2>
                <p>{copy.bulkHelper}</p>
              </div>
              <button
                aria-expanded={isBulkExpanded}
                className={`bulk-toggle-btn ${isBulkExpanded ? "open" : ""}`}
                onClick={() => setIsBulkExpanded((prev) => !prev)}
                type="button"
              >
                <span>{isBulkExpanded ? copy.bulkToggleHide : copy.bulkToggleShow}</span>
                <svg aria-hidden="true" className="bulk-toggle-icon" viewBox="0 0 24 24">
                  <path
                    d="M6.7 9.4a1 1 0 0 1 1.4 0L12 13.3l3.9-3.9a1 1 0 0 1 1.4 1.4l-4.6 4.6a1 1 0 0 1-1.4 0L6.7 10.8a1 1 0 0 1 0-1.4Z"
                    fill="currentColor"
                  />
                </svg>
              </button>
            </div>

            <div className={`bulk-collapsible ${isBulkExpanded ? "open" : ""}`}>
              <div className="bulk-collapsible-inner">
                <div className="bulk-input-row">
                  <input
                    className="text-input mono"
                    onChange={(event) => setBulkInput(event.target.value)}
                    onKeyDown={handleBulkInputKeyDown}
                    onPaste={handleBulkInputPaste}
                    placeholder={copy.bulkInputPlaceholder}
                    value={bulkInput}
                  />
                  <button
                    className="paste-btn"
                    onClick={() => {
                      const added = addLinksToQueue(bulkInput);
                      if (added > 0 || bulkInput.trim()) {
                        setBulkInput("");
                      }
                    }}
                    type="button"
                  >
                    {copy.addToQueue}
                  </button>
                </div>

                <div className="bulk-chip-wrap">
                  {bulkLinks.length === 0 ? (
                    <p className="bulk-empty">{copy.queueEmpty}</p>
                  ) : (
                    <div className="bulk-chip-list">
                      {bulkLinks.map((link, index) => (
                        <span className="bulk-chip mono" key={`${link}-${index}`}>
                          <span>{link}</span>
                          <button
                            aria-label={copy.removeLink}
                            className="bulk-chip-remove"
                            disabled={isBulkRunning}
                            onClick={() => removeQueuedLink(index)}
                            type="button"
                          >
                            x
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bulk-actions">
                  <button
                    className="bulk-run-btn"
                    disabled={isBulkRunning || bulkLinks.length === 0}
                    onClick={startBulkQueueDownload}
                    type="button"
                  >
                    {isBulkRunning ? copy.runningQueue : copy.startQueue}
                  </button>
                  <button className="bulk-clear-btn" disabled={isBulkRunning} onClick={clearBulkQueue} type="button">
                    {copy.clearQueue}
                  </button>
                </div>

                {bulkError && <p className="error-banner bulk-error">{bulkError}</p>}

                {bulkJobs.length > 0 && (
                  <div className="bulk-jobs">
                    {bulkJobs.map((item, index) => (
                      <article
                        className={`bulk-job-item ${item.status} ${bulkCurrentIndex === index ? "active" : ""}`}
                        key={`${item.url}-${index}`}
                        ref={(node) => {
                          bulkJobRefs.current[index] = node;
                        }}
                      >
                        <p className="bulk-job-title">
                          <strong>{copy.queueTitle}:</strong>{" "}
                          {item.titleStatus === "loading"
                            ? copy.queueTitleLoading
                            : item.title ?? copy.queueTitleUnknown}
                        </p>
                        <p>
                          <strong>{copy.queueStatus}:</strong> {getBulkStatusLabel(item.status)}
                        </p>
                        <p className="mono">
                          <strong>{copy.queueLink}:</strong> {item.url}
                        </p>
                        <p>
                          <strong>{copy.platform}:</strong> {platformLabel(item.platform, lang)}
                        </p>
                        <p>
                          <strong>{copy.message}:</strong> {item.message}
                        </p>
                        <div className="progress-shell">
                          <div
                            className="progress-fill"
                            style={{ width: `${Math.max(0, Math.min(100, item.progress))}%` }}
                          />
                        </div>
                        <p className="progress-copy mono">
                          {copy.queueProgress}: {item.progress.toFixed(1)}%
                        </p>
                        {item.status === "completed" && item.downloadUrl && (
                          <a className="download-link" href={item.downloadUrl}>
                            {copy.download} {item.fileName ?? copy.fileFallback}
                          </a>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        </section>

        <section className="story-section">
          <header className="story-header">
            <h2>{copy.articleTitle}</h2>
            <p>{copy.articleIntro}</p>
          </header>

          <div className="story-copy">
            <p>{copy.articleParagraphOne}</p>
            <p>{copy.articleParagraphTwo}</p>
          </div>

          <div className="feature-grid">
            {copy.featureCards.map((feature) => (
              <article className="feature-card" key={feature.title}>
                <span className="feature-code" aria-hidden="true">
                  {feature.code}
                </span>
                <h3>{feature.title}</h3>
                <p>{feature.description}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="how-section" aria-label={copy.howTitle}>
          <h2>{copy.howTitle}</h2>
          <div className="how-grid">
            {copy.howSteps.map((step, index) => (
              <article className="how-card" key={step.title}>
                <span className="how-index">{`0${index + 1}`}</span>
                <h3>{step.title}</h3>
                <p>{step.description}</p>
              </article>
            ))}
          </div>
        </section>

        </main>

        <footer className="site-footer">
          <div className="footer-brand">
            <div className="footer-brand-row">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img alt="fetchVid logo" className="footer-icon" src="/brand/logo.png" />
              <p className="footer-logo">fetchVid</p>
            </div>
            <p>{copy.footerTagline}</p>
          </div>
          <div className="footer-meta">
            <p>{copy.footerPolicy}</p>
            <p>{`(c) ${currentYear} ${copy.footerBuilt}`}</p>
          </div>
        </footer>
      </div>
    </div>
  );
}
