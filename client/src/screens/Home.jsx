import { useState } from "react";
import { socket } from "../socket";

export default function Home({ connected }) {
  const [name, setName] = useState(localStorage.getItem("yk_name") || "");
  const [code, setCode] = useState(new URLSearchParams(window.location.search).get("room") || "");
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

  const create = () => {
    if (!check()) return;
    setLoading("create");
    socket.emit("createRoom", name, (res) => {
      if (!res.ok) {
        setError(res.error);
        setLoading("");
      }
    });
  };

  const join = () => {
    if (!check()) return;
    if (code.length !== 4) return setError("Room code has 4 letters");
    setLoading("join");
    socket.emit("joinRoom", { code, name }, (res) => {
      if (!res.ok) {
        setError(res.error);
        setLoading("");
      }
    });
  };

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
            <button className="btn btn-green" disabled={!connected || !!loading} onClick={create}>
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
            <button className="btn btn-blue" disabled={!connected || !!loading} onClick={join}>
              {loading === "join" ? <><span className="spinner" />Joining...</> : "Join Game"}
            </button>
          </div>
        </div>
        {!connected && <div className="wake">Waking up the server... this can take up to a minute.</div>}
        <div className="error">{error}</div>
      </div>
    </div>
  );
}