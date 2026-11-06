import { Logo } from "@/ui/logo";
// Brief branded loading state; it never delays rendering once data is ready.
export default function Loading() {
  return (
    <div className="boot" role="status" aria-label="Loading your workspace">
      <span className="boot-logo">
        <Logo size={56} label={false} />
      </span>
      <span className="boot-bar" aria-hidden="true" />
    </div>
  );
}
