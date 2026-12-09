import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { socket } from "../socket";
import Card from "../components/Card";
import Avatar from "../components/Avatar";
import "./game.css";

const COLORS = ["red", "blue", "green", "yellow"];
const COLOR_NAMES = { red: "Crimson Red", blue: "Ocean Blue", green: "Emerald Green", yellow: "Sunset Gold" };
const SPECIAL_NAMES = { skip: "Skip", reverse: "Reverse", draw2: "+2", wild: "Wild", wild4: "Wild +4" };

function describe(e) {
  if (e.type === "play") {
    const v = SPECIAL_NAMES[e.card.value] || e.card.value;
    const what = e.card.color === "wild" ? `${v} (${e.color})` : `${e.card.color} ${v}`;
    return { text: `${e.name} played ${what}`, kind: "info" };
  }
  if (e.type === "draw") return { text: `${e.name} drew a card`, kind: "info" };
  if (e.type === "penalty") return { text: `${e.name} draws ${e.count} cards`, kind: "error" };
  if (e.type === "uno") return { text: `${e.name}: YouKnow! One card left`, kind: "uno" };
  return null;
}

export default function Game({ state }) {
  const { players, hand, turnId, you, topCard, currentColor, deckCount, direction } = state;
  const [toast, setToast] = useState(null);
  const [pending, setPending] = useState(null);
  const [dealt, setDealt] = useState(false);

  const myTurn = turnId === you;
  const current = players.find((p) => p.id === turnId);
  const meIdx = players.findIndex((p) => p.id === you);
  const opponents = [...players.slice(meIdx + 1), ...players.slice(0, meIdx)];
  const overlap = Math.min(74, 34 + Math.max(0, hand.length - 7) * 3);

  useEffect(() => {
    const onEvent = (e) => {
      const d = describe(e);
      if (d) setToast({ id: Date.now() + Math.random(), ...d });
    };
    socket.on("event", onEvent);
    return () => socket.off("event", onEvent);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const t = setTimeout(() => setDealt(true), 1500);
    return () => clearTimeout(t);
  }, []);

  const canPlay = (c) =>
    myTurn && (c.color === "wild" || c.color === currentColor || c.value === topCard.value);

  const showError = (text) => setToast({ id: Date.now(), text, kind: "error" });

  const play = (card, color) => {
    setPending(null);
    socket.emit("playCard", { cardId: card.id, color }, (res) => {
      if (!res.ok) showError(res.error);
    });
  };

  const draw = () => {
    if (!myTurn) return showError("It's not your turn");
    socket.emit("drawCard", null, (res) => {
      if (!res.ok) showError(res.error);
    });
  };

  return (
    <div className="game">
      <div className="toast-wrap">
        <AnimatePresence>
          {toast && (
            <motion.div
              key={toast.id}
              className={`toast toast-${toast.kind}`}
              initial={{ y: -30, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -30, opacity: 0 }}
            >
              {toast.text}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="game-top">
        <div className="pill">Room {state.code}</div>
        <div className="pill">
          Active color: <span className={`color-dot dot-${currentColor}`} /> {COLOR_NAMES[currentColor]}
        </div>
      </div>

      <div className={myTurn ? "banner mine" : "banner other"}>
        <span>{myTurn ? "YOUR TURN!" : `${current?.name}'s Turn`}</span>
        <small>{myTurn ? "Play a matching card or draw from the deck" : "Waiting..."}</small>
      </div>

      <div className="opponents">
        {opponents.map((p) => (
          <div key={p.id} className={p.id === turnId ? "opp active" : "opp"}>
            <Avatar name={p.name} size={44} active={p.id === turnId} />
            <div>
              <div className="opp-name">{p.name}</div>
              <div className="opp-cards">Cards left: {p.count}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="table">
        <div className={myTurn ? "pile clickable" : "pile"} onClick={draw}>
          <div className="pile-card">
            <Card back size="lg" />
            <span className="pile-count">{deckCount}</span>
          </div>
          <span>Draw Pile</span>
        </div>

        <motion.div
          key={direction}
          className="dir-ring"
          animate={{ rotate: direction === 1 ? 360 : -360 }}
          transition={{ repeat: Infinity, duration: 8, ease: "linear" }}
        >
          {direction === 1 ? "↻" : "↺"}
        </motion.div>

        <div className="pile">
          <div className={`glow-${currentColor}`}>
            <Card
              key={topCard.id}
              card={topCard}
              size="lg"
              initial={{ scale: 1.5, rotate: -25, opacity: 0, y: -80 }}
            />
          </div>
          <span>Discard Pile</span>
        </div>
      </div>

      <div className="hand-area">
        <div className="hand-top">
          <div className="hand-title">
            Your Cards <span className="accent">({hand.length} Cards)</span>
          </div>
          <button className="btn btn-blue" disabled={!myTurn} onClick={draw}>Draw Card</button>
        </div>
        <div className="hand-wrap">
          <div className="hand" style={{ "--overlap": `${overlap}px` }}>
            <AnimatePresence>
              {hand.map((c, i) => (
                <Card
                  key={c.id}
                  card={c}
                  playable={canPlay(c)}
                  dim={myTurn && !canPlay(c)}
                  delay={dealt ? 0 : i * 0.07}
                  onClick={() => (c.color === "wild" ? setPending(c) : play(c))}
                />
              ))}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {pending && (
        <div className="modal-bg" onClick={() => setPending(null)}>
          <motion.div
            className="modal"
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3>Choose a color</h3>
            <div className="color-grid">
              {COLORS.map((c) => (
                <button key={c} className={`color-btn cb-${c}`} onClick={() => play(pending, c)} />
              ))}
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}