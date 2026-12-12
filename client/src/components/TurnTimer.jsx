import { useEffect, useState } from "react";

// Counts down from "ms" and re-syncs whenever the server sends a new value
function useRemaining(ms) {
  const [left, setLeft] = useState(ms ?? 0);
  useEffect(() => {
    if (ms == null) return;
    const end = Date.now() + ms;
    setLeft(ms);
    const t = setInterval(() => setLeft(Math.max(0, end - Date.now())), 200);
    return () => clearInterval(t);
  }, [ms]);
  return left;
}

// Ring that drains around an avatar
export function TimerRing({ ms, total }) {
  const left = useRemaining(ms);
  if (ms == null) return null;
  const r = 47;
  const c = 2 * Math.PI * r;
  return (
    <svg className={left < 3000 ? "timer-ring low" : "timer-ring"} viewBox="0 0 100 100">
      <circle className="timer-ring-bg" cx="50" cy="50" r={r} />
      <circle
        className="timer-ring-fg"
        cx="50"
        cy="50"
        r={r}
        style={{
          strokeDasharray: c,
          "--from": c * (1 - Math.min(1, ms / total)),
          "--to": c,
          animationDuration: `${ms}ms`,
        }}
      />
    </svg>
  );
}

// Seconds left, as a number
export function Clock({ ms, mini = false }) {
  const left = useRemaining(ms);
  if (ms == null) return null;
  const cls = ["clock", mini ? "mini" : "", left < 3500 ? "low" : ""].join(" ").trim();
  return <div className={cls}>{mini ? "" : "⏱ "}{Math.ceil(left / 1000)}</div>;
}