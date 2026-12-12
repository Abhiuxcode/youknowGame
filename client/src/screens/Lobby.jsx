import { useState } from "react";
import { socket } from "../socket";
import Avatar from "../components/Avatar";

export default function Lobby({ state }) {
  const [copied, setCopied] = useState("");
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const isHost = state.hostId === state.you;
  const count = state.players.length;
  const emptySlots = Math.max(4, count) - count;

  const copy = (text, label) => {
    navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(""), 1500);
  };

  const start = () => {
    setStarting(true);
    socket.emit("startGame", null, (res) => {
      if (!res.ok) {
        setError(res.error);
        setStarting(false);
      }
    });
  };

  const leave = () => {
    window.location.href = window.location.pathname;
  };

  return (
    <div className="page">
      <div className="panel room-head">
        <div>
          <div className="label">Room code</div>
          <div className="room-code">ROOM: <span>{state.code}</span></div>
        </div>
        <div className="row">
          <button className="btn btn-ghost" onClick={() => copy(`${window.location.origin}/?room=${state.code}`, "link")}>
            {copied === "link" ? "Copied!" : "Copy Share Link"}
          </button>
          <button className="btn btn-blue" onClick={() => copy(state.code, "code")}>
            {copied === "code" ? "Copied!" : "Invite Code"}
          </button>
        </div>
      </div>

      <div className="panel">
        <h3>Joined Players <span className="accent">({count})</span></h3>
        <div className="players">
          {state.players.map((p) => (
            <div className="player" key={p.id}>
              <Avatar name={p.name} host={p.id === state.hostId} />
              <div className="player-name">{p.name}{p.id === state.you ? " (You)" : ""}</div>
            </div>
          ))}
          {Array.from({ length: emptySlots }).map((_, i) => (
            <div className="player" key={"empty" + i}>
              <div className="slot-empty">+</div>
              <div className="player-name muted">Waiting...</div>
            </div>
          ))}
        </div>
        <p className="hint">
          {count < 2
            ? "Need at least 2 players to start..."
            : isHost
              ? "Ready! Press Start Game."
              : "Waiting for the host to start..."}
        </p>
      </div>

      <div className="panel">
        <h3>Match Rules</h3>
        <div className="rules">
          <div className="rule"><div className="label">Win</div><b>First to empty hand</b></div>
          <div className="rule"><div className="label">Draw</div><b>Draw 1, then turn passes</b></div>
          <div className="rule"><div className="label">Special cards</div><b className="accent">Skip, Reverse, +2, Wild, +4</b></div>
        </div>
      </div>

      <div className="row center">
        {isHost && (
          <button className="btn btn-coral" disabled={count < 2 || starting} onClick={start}>
            {starting ? <><span className="spinner" />Starting...</> : "Start Game"}
          </button>
        )}
        <button className="btn btn-ghost" onClick={leave}>Leave Room</button>
      </div>
      <div className="error center">{error}</div>
    </div>
  )
}