// A figure whose digits roll up into place once, like a meter. Pure CSS:
// it shows the final value without JavaScript and to screen readers.
export function Odometer({ value, className }: { value: string; className?: string }) {
  let i = 0;
  return (
    <span className={"odo " + (className ?? "")} aria-label={value} role="text">
      {[...value].map((ch, k) =>
        /\d/.test(ch) ? (
          <span
            key={k}
            className="odo-d"
            aria-hidden="true"
            style={{ "--d": Number(ch), "--i": i++ } as React.CSSProperties}
          >
            <span className="odo-strip">0123456789</span>
          </span>
        ) : (
          <span key={k} className="odo-c" aria-hidden="true">
            {ch}
          </span>
        ),
      )}
    </span>
  );
}
