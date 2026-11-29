// Shown while a screen loads: the shape of what is coming, shimmering.
export default function Loading() {
  return (
    <div className="bk-page skel" aria-busy="true" aria-label="Loading">
      <div className="skel-block" style={{ height: 34, width: "45%" }} />
      <div className="skel-block" style={{ height: 150 }} />
      <div className="skel-block" style={{ height: 64 }} />
      <div className="skel-block" style={{ height: 64 }} />
      <div className="skel-block" style={{ height: 64 }} />
    </div>
  );
}
