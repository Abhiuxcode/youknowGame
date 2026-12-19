import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { socket } from "../socket";
import { leaveRoom } from "../session";
import Avatar from "../components/Avatar";
import "./gameover.css";

const CONFETTI = ["#E63946", "#F7C93E", "#3ECF4C", "#4361EE", "#7B2D8E", "#FF6B6B"];

function Confetti() {
  const [on, setOn] = useState(true);
  const H = window.innerHeight + 40;
  const pieces = useMemo(
    () =>
      Array.from({ length: 46 }, (_, i) => ({
        id: i,
        x: Math.random() * 100,
        delay: Math.random() * 1.2,
        dur: 2.4 + Math.random() * 1.8,
        rot: 360 + Math.random() * 540,
        size: 6 + Math.random() * 6,
        color: CONFETTI[i % CONFETTI.length],
      })),
    []
  );
  useEffect(() => {
    const t = setTimeout(() => setOn(false), 6000);
    return () => clearTimeout(t);
  }, []);
  if (!on) return null;
  return (
    <div className="confetti">
      {pieces.map((p) => (
        <motion.span
          key={p.id}
          style={{ left: `${p.x}%`, width: p.size, height: p.size * 0.5, background: p.color }}
          initial={{ y: -20, rotate: 0, opacity: 1 }}
          animate={{ y: H, rotate: p.rot, opacity: [1, 1, 0.8] }}
          transition={{ duration: p.dur, delay: p.delay, ease: "easeIn" }}
        />
      ))}
    </div>
  );
}

export default function GameOver({ state }) {
  const { winner, players, you, hostId } = state;
  const iWon = winner?.id === you;
  const isHost = hostId === you;
  const win = players.find((p) => p.id === winner.id) || { name: winner.name, wins: 1 };
  const rows = [...players].sort((a, b) => (a.id === winner.id ? -1 : b.id === winner.id ? 1 : a.count - b.count));

  const rematch = () => socket.emit("startGame", null, () => {});

  return (
    <div className="over">
      <Confetti />
      <motion.div
        className="over-card over-winner"
        initial={{ scale: 0.88, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 200, damping: 18 }}
      >
        <motion.div className="over-crown" animate={{ y: [0, -6, 0] }} transition={{ repeat: Infinity, duration: 1.6 }}>
          👑
        </motion.div>
        <Avatar name={win.name} size={84} active />
        <h2>{iWon ? "VICTORY!" : `${win.name} wins!`}</h2>
        <p className="over-sub">{iWon ? "You dominate the arena" : "Better luck next round"}</p>
        <div className="streak">🏆 {win.wins || 1} win{(win.wins || 1) === 1 ? "" : "s"} this session</div>
      </motion.div>

      <div className="over-card over-stats">
        <h3>Final standing</h3>
        <div className="scores">
          {rows.map((p, i) => {
            const won = p.id === winner.id;
            return (
              <div key={p.id} className={won ? "score-row win" : "score-row"}>
                <span className="rank">{won ? "👑" : i + 1}</span>
                <Avatar name={p.name} size={34} />
                <span className="name">{p.name}{p.id === you ? " (You)" : ""}</span>
                <span className="wins">🏆 {p.wins || 0}</span>
                <span className={won ? "won-tag" : "cards-left"}>
                  {won ? "WINNER" : `${p.count} card${p.count === 1 ? "" : "s"} left`}
                </span>
              </div>
            );
          })}
        </div>
        <div className="row center">
          {isHost ? (
            <button className="btn btn-coral" onClick={rematch}>Rematch</button>
          ) : (
            <p className="hint">Waiting for the host to start a rematch...</p>
          )}
          <button className="btn btn-ghost" onClick={() => leaveRoom()}>Back to Lobby</button>
        </div>
      </div>
    </div>
  );
}