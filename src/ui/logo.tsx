// The only place that decides how the SK Chicken logo appears: the emerald
// hen mark (public/brand/sk-mark.svg) and the wordmark beside it.
export function Logo({
  size = 36,
  label = true,
}: {
  size?: number;
  label?: boolean;
}) {
  return (
    <span className="logo">
      <span className="logo-mark" style={{ width: size, height: size }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/sk-mark.svg" alt="SK Chicken" width={size} height={size} />
      </span>
      {label && (
        <span className="logo-text">
          SK Chicken<small>Wholesale &amp; retail</small>
        </span>
      )}
    </span>
  );
}
