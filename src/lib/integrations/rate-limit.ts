// Fixed-window limiter per server process. It protects provider quotas and the
// webhook endpoint from bursts; a multi-instance deployment needs a shared store.
const windows = new Map<string, { start: number; count: number }>();
export function allow(key: string, limit: number, windowMs = 60000) {
  const now = Date.now();
  const w = windows.get(key);
  if (!w || now - w.start >= windowMs) {
    windows.set(key, { start: now, count: 1 });
    if (windows.size > 5000)
      for (const [k, v] of windows)
        if (now - v.start >= windowMs) windows.delete(k);
    return true;
  }
  w.count++;
  return w.count <= limit;
}
