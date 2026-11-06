import Image from "next/image";

// The only place that decides how the SK Chicken logo appears. The supplied
// badge has a cream background and no dark, white or mark-only variant yet, so
// both themes show it unaltered on its own cream tile (docs/brand-tokens.md).
export function Logo({
  size = 36,
  label = true,
}: {
  size?: number;
  label?: boolean;
}) {
  return (
    <span className="logo">
      <span className="logo-tile" style={{ width: size, height: size }}>
        <Image
          src="/brand/icons/icon-192.png"
          alt="SK Chicken"
          width={size}
          height={size}
          priority
        />
      </span>
      {label && (
        <span className="logo-text">
          SK Chicken<small>Business desk</small>
        </span>
      )}
    </span>
  );
}
