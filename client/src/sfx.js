let ctx = null;

// Browsers only allow sound after a tap, so this is called on the first touch
export function unlockAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!ctx) ctx = new AC();
    if (ctx.state === "suspended") ctx.resume();
  } catch {
    /* audio not available */
  }
}

export const feedbackOn = () => localStorage.getItem("yk_feedback") !== "off";
export const setFeedback = (on) => localStorage.setItem("yk_feedback", on ? "on" : "off");

// Short phone vibration (works on Android; iPhones do not support it)
export function buzz(pattern) {
  if (!feedbackOn()) return;
  try {
    if (navigator.vibrate) navigator.vibrate(pattern);
  } catch {
    /* not supported */
  }
}

function tone(freq, start, dur, vol) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = "sine";
  o.frequency.value = freq;
  const t = ctx.currentTime + start;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.03);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}

// Soft two-note chime: "your time is almost up"
export function softChime() {
  if (!feedbackOn() || !ctx) return;
  try {
    tone(660, 0, 0.28, 0.07);
    tone(880, 0.16, 0.34, 0.06);
  } catch {
    /* ignore */
  }
}