import Image from "next/image";
import { LoginForm } from "@/components/login-form";
export const metadata = { title: "Sign in" };
export default function Login() {
  return (
    <main className="login-page">
      <section className="login-story">
        <div className="login-mark rise" style={{ animationDelay: "40ms" }}>
          {/* The supplied badge, unaltered, on its own cream tile. */}
          <Image
            src="/brand/sk-chicken-logo.jpg"
            alt="SK Chicken, premium, established 2015"
            width={512}
            height={382}
            priority
          />
        </div>
        <div className="rise" style={{ animationDelay: "120ms" }}>
          <p className="eyebrow">Your business. One clear view.</p>
          <h1>
            A fresh start.
            <br />
            Every day.
          </h1>
          <p>
            From the first order to the final cash handover. Keep your team and
            your numbers together.
          </p>
        </div>
        <p className="muted rise" style={{ animationDelay: "200ms" }}>
          Orders · Delivery · Billing · Payments · Reporting
        </p>
      </section>
      <section className="login-panel">
        <div className="login-box rise" style={{ animationDelay: "80ms" }}>
          <p className="eyebrow">Welcome back</p>
          <h2>Sign in to your workspace</h2>
          <p className="muted">
            Use the account provided by your business owner.
          </p>
          <LoginForm />
          <div className="notice">
            Private workspace for SK Chicken employees.
            <br />
            Need access? Contact your owner.
          </div>
        </div>
      </section>
    </main>
  );
}
