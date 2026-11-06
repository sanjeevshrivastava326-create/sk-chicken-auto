import { notFound } from "next/navigation";
import { DesignSystem } from "./showcase";
// Developer reference for the component kit; not available in production builds.
export const metadata = { title: "Design system" };
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <DesignSystem />;
}
