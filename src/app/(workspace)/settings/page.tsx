import { requireUser } from "@/lib/session";
import { getSettings } from "@/lib/book/queries";
import { SettingsForm } from "@/components/book/payroll-forms";
export const metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requireUser("bookAdmin");
  const settings = await getSettings();
  return (
    <div className="bk-page narrow">
      <header className="bk-title-row">
        <h1>Receipt settings</h1>
      </header>
      <p className="muted">
        What shops see on every receipt and on the WhatsApp receipt link.
      </p>
      {user.role === "OWNER" ? (
        <SettingsForm initial={settings} />
      ) : (
        <p className="bk-empty-box">Only the owner can change these.</p>
      )}
    </div>
  );
}
