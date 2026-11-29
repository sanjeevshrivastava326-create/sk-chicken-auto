import type { MetadataRoute } from "next";
// Installs as an app: home-screen icon, full screen, opens on Today, with
// long-press shortcuts on Android.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "SK Chicken",
    short_name: "SK Chicken",
    description: "Deliveries, dues, expenses, staff and profit",
    start_url: "/today",
    scope: "/",
    display: "standalone",
    background_color: "#f7f6f2",
    theme_color: "#f7f6f2",
    icons: [
      {
        src: "/brand/icons/icon-192.png?v=3",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/brand/icons/icon-512.png?v=3",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/brand/icons/maskable-512.png?v=3",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      { name: "New receipt", url: "/receipts/new" },
      { name: "Collect due", url: "/collect" },
      { name: "Add expense", url: "/costs" },
    ],
  };
}
