import { LoginForm } from "@/components/login-form";
import { AnimatedMark } from "@/ui/animated-mark";
import { Tilt } from "@/ui/tilt";
export const metadata = { title: "Sign in" };
export default function Login() {
  return (
    <main className="skl">
      <section className="skl-brand" aria-label="SK Chicken">
        <Tilt className="skl-tilt" max={10}>
          <AnimatedMark size={132} />
        </Tilt>
        <p className="skl-name">SK Chicken</p>
        <p className="skl-line">Wholesale &amp; retail chicken supplier</p>
      </section>
      <section className="skl-panel">
        <div className="skl-box">
          <h1>Sign in</h1>
          <p className="muted">Your deliveries, dues and profit, every day.</p>
          <LoginForm />
          <p className="skl-note">
            Private to SK Chicken. Forgot your password? Ask the owner.
          </p>
        </div>
      </section>
    </main>
  );
}
