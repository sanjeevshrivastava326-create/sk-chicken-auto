import Link from "next/link";
import { Logo } from "@/ui/logo";
export const metadata = { title: "Page not found" };
export default function NotFound() {
  return (
    <main className="system-page">
      <Logo size={64} label={false} />
      <p className="eyebrow">Error 404</p>
      <h1>Page not found</h1>
      <p className="muted">
        The page may have moved, or the link is incomplete.
      </p>
      <Link className="button primary" href="/dashboard">
        Return to overview →
      </Link>
    </main>
  );
}
