import { useState } from "react";
import { socket } from "../socket";
import { saveSession } from "../session";
import "./home.css";

export default function Home({ connected }) {
  const [name, setName] = useState(localStorage.getItem("yk_name") || "");
  const [code, setCode] = useState(new URLSearchParams(window.location.search).get("room") || "");
  const [bots, setBots] = useState(1);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState("");

  const check = () => {
    if (!name.trim()) {
      setError("Enter your name first");
      return false;
    }
    localStorage.setItem("yk_name", name.trim());
    setError("");
    return true;
  };

  // Remember the seat, so the game can be rejoined after a lost connection
  const done = (res) => {
    if (!res.ok) {
      setError(res.error);
      setLoading("");
    } else {
      saveSession(res.code, res.key);
    }
  };

  const create = () => {
    if (!check()) return;
    setLoading("create");
    socket.emit("createRoom", name, done);
  };

  const join = () => {
    if (!check()) return;
    if (code.length !== 4) return setError("Room code has 4 letters");
    setLoading("join");
    socket.emit("joinRoom", { code, name }, done);
  };

  const playBot = () => {
    if (!check()) return;
    setLoading("bot");
    socket.emit("createBotRoom", { name, bots }, done);
  };

  const busy = !connected || !!loading;

  return (
    <div className="page">
      <div className="panel hero">
        <h1>MULTIPLAYER <span>CARD GAME</span></h1>
        <p>Match colors, play action cards, and outsmart your friends. No ads, just play.</p>

        <div className="label">Your name</div>
        <input
          className="input"
          value={name}
          maxLength={12}
          placeholder="Enter your name"
          onChange={(e) => setName(e.target.value)}
        />

        <div className="home-grid">
          <div className="home-card">
            <div className="label">New game</div>
            <button className="btn btn-green" disabled={busy} onClick={create}>
              {loading === "create" ? <><span className="spinner" />Creating...</> : "Create Room"}
            </button>
          </div>
          <div className="home-card">
            <div className="label">Have a code?</div>
            <input
              className="input code-input"
              value={code}
              maxLength={4}
              placeholder="ABCD"
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))}
            />
            <button className="btn btn-blue" disabled={busy} onClick={join}>
              {loading === "join" ? <><span className="spinner" />Joining...</> : "Join Game"}
            </button>
          </div>
          <div className="home-card solo">
            <div className="solo-info">
              <div className="label">Solo / practice</div>
              <div className="solo-title">Play with a bot</div>
              <div className="solo-sub">Random bots, starts right away</div>
            </div>
            <div className="bots-pick">
              {[1, 2, 3].map((n) => (
                <button key={n} className={bots === n ? "chip on" : "chip"} onClick={() => setBots(n)}>
                  {n} bot{n > 1 ? "s" : ""}
                </button>
              ))}
            </div>
            <button className="btn btn-coral" disabled={busy} onClick={playBot}>
              {loading === "bot" ? <><span className="spinner" />Starting...</> : "Play with a bot"}
            </button>
          </div>
        </div>
        {!connected && <div className="wake">Waking up the server... this can take up to a minute.</div>}
        <div className="error">{error}</div>
      </div>
    </div>
  );
}