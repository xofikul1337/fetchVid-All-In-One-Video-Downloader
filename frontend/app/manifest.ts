import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "fetchVid",
    short_name: "fetchVid",
    description: "Multi-platform downloader for YouTube, Facebook, Instagram, TikTok, and Pinterest.",
    start_url: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f8f6f0",
    theme_color: "#119786",
    icons: [
      {
        src: "/brand/favicon-16.png",
        sizes: "16x16",
        type: "image/png"
      },
      {
        src: "/brand/favicon-32.png",
        sizes: "32x32",
        type: "image/png"
      },
      {
        src: "/brand/logo.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable"
      },
      {
        src: "/brand/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
        purpose: "any"
      }
    ]
  };
}
