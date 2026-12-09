const COLORS = ["#E63946", "#457B9D", "#2A9D8F", "#F4A261", "#7B2D8E", "#4361EE", "#FF6B6B"];

function colorFor(name) {
  let sum = 0;
  for (const ch of name) sum += ch.charCodeAt(0);
  return COLORS[sum % COLORS.length];
}

export default function Avatar({ name, size = 72, host = false, active = false }) {
  const color = colorFor(name);
  return (
    <div className="avatar-wrap" style={{ width: size, height: size }}>
      <div
        className={active ? "avatar active" : "avatar"}
        style={{
          width: size,
          height: size,
          fontSize: size / 2.4,
          background: `linear-gradient(145deg, ${color}, #1A1A2E)`,
        }}
      >
        {name.charAt(0).toUpperCase()}
      </div>
      {host && <span className="host-badge">HOST</span>}
    </div>
  );
}