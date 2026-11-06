"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
export function LoginForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const form = new FormData(event.currentTarget);
    try {
      const result = await authClient.signIn.email({
        email: String(form.get("email")),
        password: String(form.get("password")),
      });
      if (result.error) {
        setError("Unable to sign in. Check your details or try again shortly.");
        setBusy(false);
      } else {
        router.replace("/dashboard");
        router.refresh();
      }
    } catch {
      setError("Connection unavailable. Please try again.");
      setBusy(false);
    }
  }
  return (
    <form method="post" onSubmit={submit} className="login-form">
      <noscript>
        JavaScript is required to sign in securely. Please enable it and reload.
      </noscript>
      <label>
        Email address
        <input
          type="email"
          name="email"
          required
          autoComplete="username"
          placeholder="you@skchicken.local"
          maxLength={254}
        />
      </label>
      <label>
        Password
        <input
          type="password"
          name="password"
          required
          autoComplete="current-password"
          minLength={12}
          maxLength={128}
        />
      </label>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <button className="primary" disabled={busy}>
        {busy ? "Signing in…" : "Sign in →"}
      </button>
    </form>
  );
}
