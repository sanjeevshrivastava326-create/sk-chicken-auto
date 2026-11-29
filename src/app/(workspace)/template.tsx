// Re-mounts on every navigation, so each screen eases in once when opened.
export default function PageIn({ children }: { children: React.ReactNode }) {
  return <div className="page-in">{children}</div>;
}
