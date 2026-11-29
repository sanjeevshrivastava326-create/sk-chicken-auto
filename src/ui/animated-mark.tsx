// The SK Chicken hen mark drawn inline so it can animate: the head settles,
// the comb pops lobe by lobe, then the SK monogram writes itself in.
export function AnimatedMark({ size = 120 }: { size?: number }) {
  return (
    <svg
      className="amark"
      viewBox="0 0 512 512"
      width={size}
      height={size}
      role="img"
      aria-label="SK Chicken"
    >
      <defs>
        <linearGradient id="am-egg" x1="0" y1="0" x2=".35" y2="1">
          <stop offset="0" stopColor="#147458" />
          <stop offset="1" stopColor="#0a3a2d" />
        </linearGradient>
        <linearGradient id="am-comb" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e8573a" />
          <stop offset="1" stopColor="#b9351f" />
        </linearGradient>
        <linearGradient id="am-beak" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffcc4d" />
          <stop offset="1" stopColor="#f09a0c" />
        </linearGradient>
      </defs>
      <g fill="url(#am-comb)" className="amark-comb">
        <circle cx="200" cy="152" r="28" />
        <circle cx="234" cy="120" r="33" />
        <circle cx="278" cy="106" r="35" />
        <circle cx="320" cy="128" r="30" />
        <circle cx="258" cy="150" r="34" />
      </g>
      <g className="amark-head">
        <path
          fill="url(#am-beak)"
          d="M400 232l54 24c6 3 6 10 0 13l-52 22z"
        />
        <path
          fill="url(#am-comb)"
          d="M404 296c12 0 19 12 19 27 0 16-9 27-19 27s-17-11-17-27c0-9 5-27 17-27z"
        />
        <path
          fill="url(#am-egg)"
          d="M252 128c94 0 162 120 162 216 0 90-68 142-162 142S90 434 90 344c0-96 68-216 162-216z"
        />
      </g>
      <g
        className="amark-sk"
        fill="none"
        stroke="#f5f6f1"
        strokeWidth="36"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path pathLength={1} d="M222 268c-9-20-28-28-46-28-25 0-42 15-42 36 0 48 92 30 92 82 0 25-21 42-48 42-23 0-40-11-50-29" />
        <path pathLength={1} d="M272 244v160" />
        <path pathLength={1} d="M352 244l-70 82 74 78" />
      </g>
    </svg>
  );
}
