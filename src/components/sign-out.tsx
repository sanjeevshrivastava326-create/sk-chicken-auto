"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { LogOut } from "lucide-react";
import { authClient } from "@/lib/auth-client";
export function SignOut({ role }: { role?: string }) {
  const router = useRouter();
  const [error, setError] = useState(false);
  return (
    <>
      <button
        className="signout"
        role={role}
        onClick={async () => {
          try {
            const result = await authClient.signOut();
            if (result.error) {
              setError(true);
              return;
            }
            router.replace("/login");
            router.refresh();
          } catch {
            setError(true);
          }
        }}
      >
        <LogOut size={15} aria-hidden="true" />
        Sign out
      </button>
      {error && <p role="alert">Sign out failed. Try again.</p>}
    </>
  );
}
