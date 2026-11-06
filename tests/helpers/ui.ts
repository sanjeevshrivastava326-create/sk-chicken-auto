import type { Page } from "@playwright/test";

// The app confirms irreversible actions with an in-page alert dialog (role
// "alertdialog", marked data-confirm-dialog) instead of window.confirm. This is
// the test equivalent of `page.on("dialog", d => d.accept())`: whenever such a
// dialog appears, its confirm button is pressed. Installed for future documents
// and for the current one.
const observer = `(() => {
  if (window.__skcAutoConfirm) return;
  window.__skcAutoConfirm = true;
  const press = () => {
    const button = document.querySelector("[data-confirm-dialog] [data-confirm]");
    if (button) button.click();
  };
  const start = () => new MutationObserver(press).observe(document.documentElement, { childList: true, subtree: true });
  if (document.documentElement) start(); else document.addEventListener("DOMContentLoaded", start);
})()`;
const installed = new WeakSet<Page>();
export async function acceptConfirmations(page: Page) {
  if (!installed.has(page)) {
    installed.add(page);
    await page.addInitScript(observer);
  }
  await page.evaluate(observer).catch(() => undefined);
}

// Sign out now lives in the profile ("Account menu") dropdown.
export async function signOut(page: Page) {
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
}
