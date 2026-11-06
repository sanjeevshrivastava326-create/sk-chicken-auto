import Link from "next/link";
import { Logo } from "@/ui/logo";
export const metadata = { title: "Not authorised" };
export default function Forbidden() {
  return (
    <main className="system-page">
      <Logo size={64} label={false} />
      <p className="eyebrow">Access restricted</p>
      <h1>This workspace needs a different role.</h1>
      <p className="muted">Contact the owner if you need access.</p>
      <Link className="button primary" href="/dashboard">
        Return to overview →
      </Link>
    </main>
  );
}
