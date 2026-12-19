import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { socket } from "./socket";
import { loadSession, clearSession } from "./session";
import { unlockAudio } from "./sfx";
import Background from "./components/Background";
import Home from "./screens/Home";
import Lobby from "./screens/Lobby";
import Game from "./screens/Game";
import GameOver from "./screens/GameOver";
import "./app.css";

export default function App() {
  const [state, setState] = useState(null);
  const [connected, setConnected] = useState(socket.connected);
  const [booting, setBooting] = useState(() => !!loadSession());

  useEffect(() => {
    // Take our seat back after a lost connection (phone locked, signal dropped, page reopened)
    const tryRejoin = () => {
      const s = loadSession();
      if (!s) {
        setBooting(false);
        return;
      }
      socket.emit("rejoin", s, (res) => {
        if (!res.ok) {
          clearSession();
          setState(null);
        }
        setBooting(false);
      });
    };
    const onState = (s) => setState(s);
    const onConnect = () => {
      setConnected(true);
      tryRejoin();
    };
    const onDisconnect = () => setConnected(false);
    socket.on("state", onState);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    if (socket.connected) tryRejoin();
    window.addEventListener("pointerdown", unlockAudio, { once: true });
    return () => {
      socket.off("state", onState);
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      window.removeEventListener("pointerdown", unlockAudio);
    };
  }, []);

  let screen;
  if (!state && booting) {
    screen = (
      <div className="page">
        <div className="panel">
          <h3><span className="spinner" />Reconnecting to your game...</h3>
          <p className="hint">The server may need up to a minute to wake up.</p>
          <div className="row center" style={{ marginTop: 16 }}>
            <button
              className="btn btn-ghost"
              onClick={() => {
                clearSession();
                setBooting(false);
              }}
            >
              Start fresh
            </button>
          </div>
        </div>
      </div>
    );
  } else if (!state) screen = <Home connected={connected} />;
  else if (state.phase === "lobby") screen = <Lobby state={state} />;
  else if (state.phase === "playing") screen = <Game state={state} />;
  else screen = <GameOver state={state} />;

  const key = state ? state.phase : booting ? "boot" : "home";
  const inGame = key === "playing" || key === "finished";
  // The game screen only fades, because a moving wrapper would break its full-screen layout
  const enter = inGame ? { opacity: 0 } : { opacity: 0, y: 28, scale: 0.98 };
  const exit = inGame
    ? { opacity: 0, transition: { duration: 0.3 } }
    : { opacity: 0, y: -18, scale: 0.98, transition: { duration: 0.3 } };

  return (
    <>
      <Background />
      {!inGame && (
        <header className="app-header">
          <div className="logo">
            <span className="logo-badge">YK</span>
            <span>You<b>Know</b></span>
          </div>
          <div className="status">
            <span className={connected ? "dot" : "dot off"} />
            {connected ? "Connected" : "Connecting..."}
          </div>
        </header>
      )}
      {state && !connected && (
        <div className="reconnect">
          <span className="spinner" />
          Reconnecting... your seat is saved
        </div>
      )}
      <AnimatePresence mode="wait">
        <motion.div
          key={key}
          initial={enter}
          animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] } }}
          exit={exit}
        >
          {screen}
        </motion.div>
      </AnimatePresence>
    </>
  );
}