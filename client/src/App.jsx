import { useEffect, useState } from "react";
import { socket } from "./socket";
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
  if (!state) screen = <Home />;
  else if (state.phase === "lobby") screen = <Lobby state={state} />;
  else if (state.phase === "playing") screen = <Game state={state} />;
  else screen = <GameOver state={state} />;

  return (
    <>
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
      {screen}
    </>
  );
}