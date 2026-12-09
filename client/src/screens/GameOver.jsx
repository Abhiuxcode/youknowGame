import { motion } from "framer-motion";
import { socket } from "../socket";
import Avatar from "../components/Avatar";
import "./game.css";

export default function GameOver({ state }) {
  const { winner, players, you, hostId } = state;
  const iWon = winner?.id === you;
  const isHost = hostId === you;
  const sorted = [...players].sort((a, b) => a.count - b.count);

  const rematch = () => socket.emit("startGame", null, () => {});
  const back = () => {
    window.location.href = window.location.pathname;
  };

  return (
    <div className="page">
      <motion.div
        className="panel victory"
        initial={{ scale: 0.85, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 200, damping: 18 }}
      >
        <motion.div className="crown" animate={{ y: [0, -8, 0] }} transition={{ repeat: Infinity, duration: 1.6 }}>
          👑
        </motion.div>
        <Avatar name={winner.name} size={110} active />
        <h2>{iWon ? "VICTORY!" : `${winner.name} wins!`}</h2>
        <p className="gold">{iWon ? "You dominate the arena" : "Better luck next round"}</p>
      </motion.div>

      <div className="panel">
        <h3>Final Standing</h3>
        <div className="scores">
          {sorted.map((p, i) => (
            <div key={p.id} className={p.id === winner.id ? "score-row win" : "score-row"}>
              <span>{["🥇", "🥈", "🥉"][i] || "•"}</span>
              <Avatar name={p.name} size={36} />
              <span className="name">{p.name}{p.id === you ? " (You)" : ""}</span>
              <span className={p.count === 0 ? "out" : "left"}>{p.count === 0 ? "OUT" : `${p.count} left`}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="row center">
        {isHost ? (
          <button className="btn btn-coral" onClick={rematch}>Rematch</button>
        ) : (
          <p className="hint">Waiting for the host to start a rematch...</p>
        )}
        <button className="btn btn-ghost" onClick={back}>Back to Lobby</button>
      </div>
    </div>
  );
}