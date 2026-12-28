import type { Metadata, Viewport } from "next";
import { Poppins, Space_Mono } from "next/font/google";

import PwaRegister from "./pwa-register";
import "./globals.css";

const sans = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans"
});

const mono = Space_Mono({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-mono"
});

const siteUrl = "https://fetchvid.app";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "fetchVid - Multi-Platform Video Downloader",
    template: "%s | fetchVid"
  },
  description:
    "fetchVid helps you download MP4 videos and MP3 audio from YouTube, Facebook, Instagram, TikTok, and Pinterest with fast processing, thumbnail preview, and quality selection.",
  applicationName: "fetchVid",
  referrer: "origin-when-cross-origin",
  keywords: [
    "fetchVid",
    "video downloader",
    "youtube downloader",
    "facebook video downloader",
    "instagram reel downloader",
    "tiktok video downloader",
    "pinterest video downloader",
    "mp3 downloader",
    "mp4 downloader",
    "download social media videos",
    "online video download tool"
  ],
  authors: [{ name: "fetchVid" }],
  creator: "fetchVid",
  publisher: "fetchVid",
  alternates: {
    canonical: "/"
  },
  icons: {
    icon: [
      { url: "/brand/favicon-16.png", sizes: "16x16", type: "image/png" },
      { url: "/brand/favicon-32.png", sizes: "32x32", type: "image/png" }
    ],
    shortcut: "/brand/favicon-32.png",
    apple: [{ url: "/brand/apple-touch-icon.png", sizes: "180x180", type: "image/png" }]
  },
  manifest: "/manifest.webmanifest",
  formatDetection: {
    telephone: false
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "fetchVid"
  },
  other: {
    "mobile-web-app-capable": "yes"
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1
    }
  },
  openGraph: {
    type: "website",
    url: siteUrl,
    siteName: "fetchVid",
    title: "fetchVid - Multi-Platform Video Downloader",
    description:
      "Download videos and audio from YouTube, Facebook, Instagram, TikTok, and Pinterest in multiple quality options.",
    locale: "en_US",
    images: [
      {
        url: "/brand/og-image.png",
        width: 1200,
        height: 630,
        alt: "fetchVid - Multi-Platform Video Downloader"
      }
    ]
  },
  twitter: {
    card: "summary_large_image",
    title: "fetchVid - Multi-Platform Video Downloader",
    description:
      "Fast downloader for YouTube, Facebook, Instagram, TikTok, and Pinterest with MP3/MP4 options.",
    images: ["/brand/og-image.png"]
  }
};

export const viewport: Viewport = {
  colorScheme: "light",
  themeColor: "#119786"
};

const structuredData = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "fetchVid",
  url: siteUrl,
  applicationCategory: "MultimediaApplication",
  operatingSystem: "Web",
  description:
    "fetchVid is a multi-platform media downloader for YouTube, Facebook, Instagram, TikTok, and Pinterest.",
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD"
  },
  featureList: [
    "YouTube video downloader",
    "Facebook video downloader",
    "Instagram reel downloader",
    "TikTok video downloader",
    "MP4 quality selection",
    "MP3 extraction"
  ]
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${sans.variable} ${mono.variable}`}>
        <script
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
          type="application/ld+json"
        />
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}
