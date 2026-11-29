import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { Anek_Latin, Ultra } from "next/font/google";
import { UiProviders } from "@/ui/providers";
import "../styles/tokens.css";
import "./globals.css";
// Headings and every rupee figure: Anek (Ek Type, an Indian foundry),
// heavy and narrow, like the figures in a ledger.
const display = Anek_Latin({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--font-anek",
  display: "swap",
});
// The business name, in the heavy slab serif the owner chose for "SK CHICKEN".
const brand = Ultra({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-brand",
  display: "swap",
});
export const metadata: Metadata = {
  title: { default: "SK Chicken", template: "%s · SK Chicken" },
  description: "SK Chicken business desk",
  robots: { index: false, follow: false },
  manifest: "/manifest.webmanifest",
  // Installed on an iPhone home screen it opens full screen like an app.
  appleWebApp: {
    capable: true,
    title: "SK Chicken",
    statusBarStyle: "default",
  },
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: "/brand/icons/icon-16.png?v=3", sizes: "16x16", type: "image/png" },
      { url: "/brand/icons/icon-32.png?v=3", sizes: "32x32", type: "image/png" },
      { url: "/brand/icons/icon-192.png?v=3", sizes: "192x192", type: "image/png" },
    ],
    apple: "/brand/icons/icon-180.png?v=3",
  },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Content goes under the notch / home bar; the shell pads with safe areas.
  viewportFit: "cover",
  themeColor: "#f7f6f2",
};
// Applies saved theme (light by default) and sidebar preferences before first paint (no flash or layout shift).
// Registers the offline/installable service worker (production builds only).
const sw =
  process.env.NODE_ENV === "production"
    ? `if("serviceWorker" in navigator)addEventListener("load",function(){navigator.serviceWorker.register("/sw.js").catch(function(){})})`
    : "";
// Light is the default; dark or "system" only when the owner picks it.
const prefs = `try{var t=localStorage.getItem("skc-theme")||"light";if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t);if(localStorage.getItem("skc-sidebar")==="collapsed")document.documentElement.setAttribute("data-sidebar","collapsed")}catch(e){}`;
export default function Layout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en-IN"
      className={`${GeistSans.variable} ${GeistMono.variable} ${display.variable} ${brand.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: prefs }} />
        {sw && <script dangerouslySetInnerHTML={{ __html: sw }} />}
      </head>
      <body>
        <UiProviders>{children}</UiProviders>
      </body>
    </html>
  );
}
