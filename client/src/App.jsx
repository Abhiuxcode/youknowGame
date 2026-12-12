import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { socket } from "./socket";
import Background from "./components/Background";
import Home from "./screens/Home";
import Lobby from "./screens/Lobby";
import Game from "./screens/Game";
import GameOver from "./screens/GameOver";

export default function App() {
  const [state, setState] = useState(null);
  const [connected, setConnected] = useState(socket.connected);

  useEffect(() => {
    const onState = (s) => setState(s);
    const onConnect = () => setConnected(true);
    const onDisconnect = () => {
      setConnected(false);
      setState(null);
    };
    socket.on("state", onState);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    return () => {
      socket.off("state", onState);
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
    };
  }, []);

  let screen;
  if (!state) screen = <Home connected={connected} />;
  else if (state.phase === "lobby") screen = <Lobby state={state} />;
  else if (state.phase === "playing") screen = <Game state={state} />;
  else screen = <GameOver state={state} />;

  const key = state ? state.phase : "home";
  const inGame = key === "playing";
  // The game screen only fades, because a moving wrapper would break its full-screen layout
  const enter = inGame
    ? { opacity: 0 }
    : { opacity: 0, y: 28, scale: 0.98 };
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