import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { socket } from "../socket";
import Card from "../components/Card";
import Avatar from "../components/Avatar";
import { TimerRing, Clock } from "../components/TurnTimer";
import "./game.css";

const COLORS = ["red", "blue", "green", "yellow"];
const COLOR_NAMES = { red: "Crimson Red", blue: "Ocean Blue", green: "Emerald Green", yellow: "Sunset Gold" };
const SPECIAL_NAMES = { skip: "Skip", reverse: "Reverse", draw2: "+2", wild: "Wild", wild4: "Wild +4" };

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function describe(e) {
  if (e.type === "play") {
    const v = SPECIAL_NAMES[e.card.value] || e.card.value;
    const what = e.card.color === "wild" ? `${v} (${e.color})` : `${e.card.color} ${v}`;
    return { text: `${e.name} played ${what}`, kind: "info" };
  }
  if (e.type === "draw") return { text: `${e.name} drew a card`, kind: "info" };
  if (e.type === "penalty") return { text: `${e.name} draws ${e.count} cards`, kind: "error" };
  if (e.type === "yk") return { text: `${e.name}: YouKnow! One card left`, kind: "uno" };
  if (e.type === "smash") return { text: `${e.name} smashed ${e.targetName}! +2 cards`, kind: "error" };
  if (e.type === "timeout") return { text: `${e.name} ran out of time, auto-played`, kind: "error" };
  return null;
}

function useViewport() {
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const on = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", on);
    window.addEventListener("orientationchange", on);
    return () => {
      window.removeEventListener("resize", on);
      window.removeEventListener("orientationchange", on);
    };
  }, []);
  return vp;
}

// Opponents sit on a half circle above the table: the next player on the left, then across, then right
function seatPosition(j, m) {
  const phi = ((180 - ((j + 1) * 180) / (m + 1)) * Math.PI) / 180;
  return { x: 50 + 42 * Math.cos(phi), y: 4 + 34 * (1 - Math.sin(phi)) };
}

// Face-down cards under an opponent's avatar
function MiniFan({ count, width }) {
  const k = Math.min(count, 9);
  const gap = width * 0.35;
  return (
    <div className="mini-fan" style={{ width: gap * Math.max(0, k - 1) + width, height: width * 1.45 }}>
      {Array.from({ length: k }).map((_, i) => (
        <span
          key={i}
          className="mini-card"
          style={{ width, left: i * gap, transform: `rotate(${(i - (k - 1) / 2) * 7}deg)` }}
        />
      ))}
      <span className="count-badge">{count}</span>
    </div>
  );
}

export default function Game({ state }) {
  const { players, hand, turnId, you, topCard, currentColor, deckCount, direction } = state;
  const yk = state.yk || [];
  const vp = useViewport();
  const hw = clamp(vp.h * 0.18, 50, 104);
  const pw = clamp(vp.h * 0.17, 50, 104);
  const mw = clamp(vp.h * 0.06, 18, 38);
  const av = clamp(vp.h * 0.095, 32, 56);

  const [toast, setToast] = useState(null);
  const [pending, setPending] = useState(null);
  const [dealt, setDealt] = useState(false);
  const [optimistic, setOptimistic] = useState(null);
  const [shakeId, setShakeId] = useState(null);
  const [pointer, setPointer] = useState(90);
  const [, setTick] = useState(0);
  const refs = useRef({});
  const ringRef = useRef(null);

  const myTurn = turnId === you;
  const current = players.find((p) => p.id === turnId);
  const meIdx = Math.max(0, players.findIndex((p) => p.id === you));
  const me = players[meIdx];
  const others = [...players.slice(meIdx + 1), ...players.slice(0, meIdx)];
  const tkey = `${turnId}-${state.turnEndsIn}`;

  // Instant feedback: show the thrown card right away, before the server answers
  const locked = !!optimistic;
  const playing = optimistic?.type === "play";
  const shownHand = playing ? hand.filter((c) => c.id !== optimistic.card.id) : hand;
  const shownTop = playing ? optimistic.card : topCard;
  const shownColor = playing ? optimistic.color : currentColor;
  const n = shownHand.length;
  const step = n > 1 ? clamp((vp.w - 220 - hw) / (n - 1), hw * 0.28, hw * 0.62) : 0;
  const overlap = n > 1 ? hw - step : 0;

  useEffect(() => {
    document.body.classList.add("in-game");
    return () => document.body.classList.remove("in-game");
  }, []);

  useEffect(() => {
    setOptimistic(null);
  }, [state]);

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
    const t = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const t = setTimeout(() => setDealt(true), 1500);
    return () => clearTimeout(t);
  }, []);

  // The glowing pointer on the circular arrow moves to whoever's turn it is
  useEffect(() => {
    const ring = ringRef.current?.getBoundingClientRect();
    const seat = refs.current[turnId]?.getBoundingClientRect();
    if (!ring || !seat) return;
    const dx = seat.left + seat.width / 2 - (ring.left + ring.width / 2);
    const dy = seat.top + seat.height / 2 - (ring.top + ring.height / 2);
    const next = (Math.atan2(dy, dx) * 180) / Math.PI;
    setPointer((prev) => {
      let a = next;
      while (a - prev > 180) a -= 360;
      while (a - prev < -180) a += 360;
      return a;
    });
  }, [turnId, vp.w, vp.h, players.length]);

  // Smash buttons open after the grace time of each player who forgot YK
  const receivedAt = useMemo(() => Date.now(), [state]);
  useEffect(() => {
    if (!yk.length) return;
    const t = setInterval(() => setTick((x) => x + 1), 250);
    return () => clearInterval(t);
  }, [yk.length]);
  const smashable = yk.filter((y) => y.id !== you && receivedAt + y.smashIn <= Date.now());
  const iNeedYK = yk.some((y) => y.id === you);

  const canPlay = (c) => c.color === "wild" || c.color === currentColor || c.value === topCard.value;
  const showError = (text) => setToast({ id: Date.now() + Math.random(), text, kind: "error" });
  const shake = (id) => {
    setShakeId(id);
    setTimeout(() => setShakeId(null), 450);
  };

  const play = (card, color) => {
    setPending(null);
    setOptimistic({ type: "play", card, color: color || card.color });
    socket.emit("playCard", { cardId: card.id, color }, (res) => {
      if (!res.ok) {
        setOptimistic(null);
        showError(res.error);
      }
    });
  };

  const tryPlay = (card) => {
    if (locked) return;
    if (!myTurn) {
      shake(card.id);
      return showError(`Not your turn, ${current?.name} is playing`);
    }
    if (!canPlay(card)) {
      shake(card.id);
      const need = SPECIAL_NAMES[topCard.value] || topCard.value;
      return showError(`Can't play that. Match ${COLOR_NAMES[currentColor]} or ${need}`);
    }
    if (card.color === "wild") return setPending(card);
    play(card);
  };

  const draw = () => {
    if (locked) return;
    if (!myTurn) return showError(`Not your turn, ${current?.name} is playing`);
    setOptimistic({ type: "draw" });
    socket.emit("drawCard", null, (res) => {
      if (!res.ok) {
        setOptimistic(null);
        showError(res.error);
      }
    });
  };

  const callYK = () => {
    if (!iNeedYK) return showError("YK is only for when you have 1 card left");
    socket.emit("callYK", null, (res) => {
      if (!res.ok) showError(res.error);
    });
  };

  const smash = (targetId) =>
    socket.emit("smash", { targetId }, (res) => {
      if (!res.ok) showError(res.error);
    });

  const goFull = async () => {
    try {
      await document.documentElement.requestFullscreen();
      await window.screen.orientation.lock("landscape");
    } catch {
      /* not supported on this phone, just rotate it by hand */
    }
  };

  return (
    <div
      className="game"
      style={{ "--hw": `${hw}px`, "--pw": `${pw}px`, "--mw": `${mw}px`, "--av": `${av}px` }}
    >
      <div className={myTurn ? "turn-glow on" : "turn-glow"} />

      <div className="rotate-prompt">
        <div className="rotate-phone">📱</div>
        <h3>Rotate your phone</h3>
        <p>YouKnow is played in landscape.</p>
        <button className="btn btn-blue" onClick={goFull}>Full screen</button>
      </div>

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

      <div className="hud">
        <div className="hud-side">
          <Clock key={tkey} ms={state.turnEndsIn} />
          <div className="pill">Room {state.code}</div>
        </div>
        <div className={myTurn ? "turn-pill mine" : "turn-pill"}>
          {myTurn ? "YOUR TURN!" : `${current?.name}'s turn`}
        </div>
        <div className="hud-side end">
          <div className="pill">
            <span className={`color-dot dot-${shownColor}`} /> {COLOR_NAMES[shownColor]}
          </div>
        </div>
      </div>

      <div className="arena">
        {others.map((p, j) => {
          const pos = seatPosition(j, others.length);
          const active = p.id === turnId;
          return (
            <div key={p.id} className="seat" style={{ left: `${pos.x}%`, top: `${pos.y}%` }}>
              <div
                className="seat-avatar"
                ref={(el) => {
                  refs.current[p.id] = el;
                }}
              >
                <Avatar name={p.name} size={av} active={active} />
                {active && <TimerRing key={tkey} ms={state.turnEndsIn} total={state.turnMs} />}
                {active && <Clock key={`c${tkey}`} ms={state.turnEndsIn} mini />}
                <span className="seat-name">{p.name}</span>
              </div>
              <MiniFan count={p.count} width={mw} />
            </div>
          );
        })}

        <div className="table-center">
          <div className="ring" ref={ringRef}>
            <div className="ring-flip" style={{ transform: direction === 1 ? "scaleX(1)" : "scaleX(-1)" }}>
              <svg className="ring-spin" viewBox="0 0 100 100">
                <defs>
                  <marker id="yk-arrow" markerWidth="5" markerHeight="5" refX="2.5" refY="2.5" orient="auto">
                    <path d="M0 0 L5 2.5 L0 5 z" fill="#FF6B6B" />
                  </marker>
                </defs>
                <path
                  d="M 93.23 65.73 A 46 46 0 0 1 10.16 73"
                  fill="none"
                  stroke="#FF6B6B"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  markerEnd="url(#yk-arrow)"
                />
                <path
                  d="M 6.78 34.27 A 46 46 0 0 1 89.84 27"
                  fill="none"
                  stroke="#FF6B6B"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  markerEnd="url(#yk-arrow)"
                />
              </svg>
            </div>
            <motion.div
              className="ring-pointer"
              animate={{ rotate: pointer }}
              transition={{ type: "spring", stiffness: 70, damping: 14 }}
            >
              <span />
            </motion.div>
          </div>

          <div className="piles">
            <div className="pile clickable" onClick={draw}>
              <motion.div
                className="pile-card"
                animate={optimistic?.type === "draw" ? { scale: [1, 0.9, 1] } : { scale: 1 }}
                transition={{ duration: 0.35 }}
              >
                <Card back width={pw} />
                <span className="pile-count">{deckCount}</span>
              </motion.div>
              <span>Draw</span>
            </div>
            <div className="pile">
              <div className={`glow-${shownColor}`}>
                <Card
                  key={shownTop.id}
                  card={shownTop}
                  width={pw}
                  initial={{ scale: 1.5, rotate: -25, opacity: 0, y: -80 }}
                />
              </div>
              <span>Discard</span>
            </div>
          </div>

          <div className="smash-row">
            <AnimatePresence>
              {smashable.map((y) => {
                const target = players.find((p) => p.id === y.id);
                return (
                  <motion.button
                    key={y.id}
                    className="btn btn-smash"
                    initial={{ scale: 0.4, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.4, opacity: 0 }}
                    onClick={() => smash(y.id)}
                  >
                    SMASH {target?.name}! +2
                  </motion.button>
                );
              })}
            </AnimatePresence>
          </div>
        </div>
      </div>

      <div className="me-zone">
        <div
          className="seat-avatar me-avatar"
          ref={(el) => {
            refs.current[you] = el;
          }}
        >
          <Avatar name={me.name} size={av} active={myTurn} />
          {myTurn && <TimerRing key={tkey} ms={state.turnEndsIn} total={state.turnMs} />}
          {myTurn && <Clock key={`c${tkey}`} ms={state.turnEndsIn} mini />}
          <span className="seat-name">You</span>
          <span className="count-badge">{n}</span>
        </div>

        <div className="hand-line">
          <div />
          {/* HAND START */}
          <div className="hand-row" style={{ "--overlap": `${overlap}px` }}>
            <AnimatePresence>
              {shownHand.map((c, i) => (
                <Card
                  key={c.id}
                  card={c}
                  width={hw}
                  interactive
                  shake={shakeId === c.id}
                  delay={dealt ? 0 : i * 0.07}
                  onClick={() => tryPlay(c)}
                />
              ))}
            </AnimatePresence>
          </div>
          {/* HAND END */}
          <div className="actions">
            <button className={iNeedYK ? "btn btn-yk hot" : "btn btn-yk"} onClick={callYK}>
              YK
            </button>
            <button className="btn btn-blue" onClick={draw}>Draw</button>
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