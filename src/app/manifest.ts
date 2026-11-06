import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SK Chicken business desk",
    short_name: "SK Chicken",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#f7f6f2",
    theme_color: "#b4482f",
    icons: [
      { src: "/brand/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
