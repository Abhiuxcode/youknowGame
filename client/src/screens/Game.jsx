import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { socket } from "../socket";
import { leaveRoom } from "../session";
import { buzz, softChime, feedbackOn, setFeedback } from "../sfx";
import Card from "../components/Card";
import Avatar from "../components/Avatar";
import { TimerRing, Clock } from "../components/TurnTimer";
import "./game.css";

const COLORS = ["red", "blue", "green", "yellow"];
const COLOR_NAMES = { red: "Crimson Red", blue: "Ocean Blue", green: "Vivid Green", yellow: "Sunset Gold" };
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
  if (e.type === "back") return { text: `${e.name} is back`, kind: "info" };
  if (e.type === "lucky") return { text: "Lucky draw! Play it now or keep it", kind: "uno" };
  return null;
}

// Where a thrown card starts, measured from the discard pile (so it can fly in from there)
function flyOffsets(from, to) {
  if (!from || !to || !to.width || !from.width) return null;
  return {
    x: from.left + from.width / 2 - (to.left + to.width / 2),
    y: from.top + from.height / 2 - (to.top + to.height / 2),
    s: from.width / to.width,
  };
}

// A soft curved path around the table from the player who just played to the player whose turn it is,
// travelling in the direction of play (clockwise or counter-clockwise)
function buildSweep(a, b, c, dir, vp) {
  const cx = c.left + c.width / 2;
  const cy = c.top + c.height / 2;
  const rx = vp.w * 0.3;
  const ry = vp.h * 0.3;
  const norm = (r) => {
    const nx = (r.left + r.width / 2 - cx) / rx;
    const ny = (r.top + r.height / 2 - cy) / ry;
    return { th: Math.atan2(ny, nx), r: Math.hypot(nx, ny) };
  };
  const A = norm(a);
  const B = norm(b);
  let delta = B.th - A.th;
  if (dir === 1) while (delta <= 0.05) delta += Math.PI * 2;
  else while (delta >= -0.05) delta -= Math.PI * 2;
  const pts = [];
  for (let i = 0; i <= 48; i++) {
    const t = 0.08 + 0.84 * (i / 48); // stop just short of both avatars
    const th = A.th + delta * t;
    const r = A.r + (B.r - A.r) * t;
    pts.push({ x: cx + rx * r * Math.cos(th), y: cy + ry * r * Math.sin(th) });
  }
  const d = pts.map((p, i) => `${i ? "L" : "M"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const last = pts[pts.length - 1];
  const before = pts[pts.length - 4];
  const deg = (Math.atan2(last.y - before.y, last.x - before.x) * 180) / Math.PI;
  return { key: Date.now(), d, head: { x: last.x, y: last.y, deg } };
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
  return { x: 50 + 42 * Math.cos(phi), y: 3 + 30 * (1 - Math.sin(phi)) };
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
  const hw = clamp(vp.h * 0.155, 46, 100);
  const pw = clamp(vp.h * 0.15, 46, 100);
  const mw = clamp(vp.h * 0.052, 16, 36);
  const av = clamp(vp.h * 0.085, 30, 54);

  const [toast, setToast] = useState(null);
  const [pending, setPending] = useState(null);
  const [dealt, setDealt] = useState(false);
  const [optimistic, setOptimistic] = useState(null);
  const [shakeId, setShakeId] = useState(null);
  const [fly, setFly] = useState(null);
  const [sweep, setSweep] = useState(null);
  const [flights, setFlights] = useState([]);
  const [leaving, setLeaving] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [fb, setFb] = useState(feedbackOn());
  const [, setTick] = useState(0);
  const refs = useRef({});
  const ringRef = useRef(null);
  const discardRef = useRef(null);
  const drawRef = useRef(null);
  const handRef = useRef(null);
  const lastThrow = useRef(0);
  const lastDraw = useRef(0);
  const prevTurn = useRef(null);
  const warned = useRef(0);
  const seen = useRef(new Set());
  const launchRef = useRef(null);

  const myTurn = turnId === you;
  const current = players.find((p) => p.id === turnId);
  const meIdx = Math.max(0, players.findIndex((p) => p.id === you));
  const me = players[meIdx];
  const others = [...players.slice(meIdx + 1), ...players.slice(0, meIdx)];
  const tkey = `${turnId}-${state.turnEndsIn}`;
  const drawnId = state.drawn && state.drawn.by === you ? state.drawn.cardId : null;

  // Instant feedback: show the thrown card right away, before the server answers
  const locked = !!optimistic;
  const playing = optimistic?.type === "play";
  const shownHand = playing ? hand.filter((c) => c.id !== optimistic.card.id) : hand;
  const shownTop = playing ? optimistic.card : topCard;
  const shownColor = playing ? optimistic.color : currentColor;
  const n = shownHand.length;
  const step = n > 1 ? clamp((vp.w - 220 - hw) / (n - 1), hw * 0.28, hw * 0.62) : 0;
  const overlap = n > 1 ? hw - step : 0;

  // Sends card backs flying from the draw pile to a player (their avatar, or my hand)
  const launch = (toId, count = 1) => {
    const from = drawRef.current?.getBoundingClientRect();
    const target = toId === you ? handRef.current : refs.current[toId];
    const to = target?.getBoundingClientRect();
    if (!from || !to || !from.width) return;
    const base = Date.now() + Math.random();
    const items = Array.from({ length: count }, (_, i) => ({
      id: base + i,
      delay: i * 0.13,
      x1: from.left + from.width / 2,
      y1: from.top + from.height / 2,
      x2: to.left + to.width / 2,
      y2: to.top + to.height / 2,
    }));
    setFlights((f) => [...f, ...items]);
    setTimeout(() => setFlights((f) => f.filter((x) => !items.some((i) => i.id === x.id))), 900 + count * 130);
  };
  launchRef.current = launch;

  useEffect(() => {
    document.body.classList.add("in-game");
    return () => document.body.classList.remove("in-game");
  }, []);

  useEffect(() => {
    setOptimistic(null);
  }, [state]);

  useEffect(() => {
    hand.forEach((c) => seen.current.add(c.id));
  }, [hand]);

  useEffect(() => {
    const onEvent = (e) => {
      const d = describe(e);
      if (d) setToast({ id: Date.now() + Math.random(), ...d });
      if (e.type === "play") {
        // my own throw already flies from the card I tapped; other players' cards fly in from their avatar
        if (e.by === you && Date.now() - lastThrow.current < 2000) return;
        const from = refs.current[e.by]?.getBoundingClientRect();
        setFly(flyOffsets(from, discardRef.current?.getBoundingClientRect()));
      }
      if (e.type === "draw") {
        if (!(e.by === you && Date.now() - lastDraw.current < 2000)) launchRef.current(e.by, 1);
      }
      if (e.type === "penalty") {
        launchRef.current(e.by, e.count);
        if (e.by === you) buzz([120, 60, 120]);
      }
      if (e.type === "smash") {
        if (e.targetId) launchRef.current(e.targetId, 2);
        if (e.targetId === you) buzz([220]);
      }
      if (e.type === "lucky") buzz([40, 30, 40]);
    };
    socket.on("event", onEvent);
    return () => socket.off("event", onEvent);
  }, [you]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const t = setTimeout(() => setDealt(true), 1500);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!leaving) return;
    const onKey = (e) => e.key === "Escape" && setLeaving(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [leaving]);

  // A soft light streak travels around the table from the player who just played to the next player
  useEffect(() => {
    const prev = prevTurn.current;
    prevTurn.current = turnId;
    if (!prev || !turnId || prev === turnId) return;
    const a = refs.current[prev]?.getBoundingClientRect();
    const b = refs.current[turnId]?.getBoundingClientRect();
    const c = ringRef.current?.getBoundingClientRect();
    if (!a || !b || !c) return;
    setSweep(buildSweep(a, b, c, direction, vp));
    const t = setTimeout(() => setSweep(null), 1900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnId]);

  // A short buzz when the turn arrives at me (timed with the streak)
  useEffect(() => {
    if (!myTurn || state.drawn) return;
    const t = setTimeout(() => buzz([70]), 650);
    return () => clearTimeout(t);
  }, [myTurn, state.turnSeq, state.drawn]);

  // A soft chime and a tiny buzz when only 3 seconds are left on my turn
  useEffect(() => {
    if (!myTurn || state.turnEndsIn == null) return;
    const seq = state.turnSeq;
    const fire = () => {
      if (warned.current === seq) return;
      warned.current = seq;
      softChime();
      buzz([40]);
    };
    const wait = state.turnEndsIn - 3000;
    if (wait <= 0) {
      if (state.turnEndsIn > 300) fire();
      return;
    }
    const t = setTimeout(fire, wait);
    return () => clearTimeout(t);
  }, [myTurn, state.turnSeq, state.turnEndsIn]);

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

  const play = (card, color, rect) => {
    setPending(null);
    lastThrow.current = Date.now();
    setFly(flyOffsets(rect, discardRef.current?.getBoundingClientRect()));
    setOptimistic({ type: "play", card, color: color || card.color });
    socket.emit("playCard", { cardId: card.id, color }, (res) => {
      if (!res.ok) {
        setOptimistic(null);
        showError(res.error);
      }
    });
  };

  const tryPlay = (card, el) => {
    if (locked) return;
    if (!myTurn) {
      shake(card.id);
      return showError(`Not your turn, ${current?.name} is playing`);
    }
    if (drawnId && card.id !== drawnId) {
      shake(card.id);
      return showError("Play the card you just drew, or press Keep");
    }
    if (!canPlay(card)) {
      shake(card.id);
      const need = SPECIAL_NAMES[topCard.value] || topCard.value;
      return showError(`Can't play that. Match ${COLOR_NAMES[currentColor]} or ${need}`);
    }
    const rect = el?.getBoundingClientRect();
    if (card.color === "wild") return setPending({ card, rect });
    play(card, undefined, rect);
  };

  const draw = () => {
    if (locked) return;
    if (!myTurn) return showError(`Not your turn, ${current?.name} is playing`);
    if (drawnId) return showError("You already drew. Play that card or press Keep");
    lastDraw.current = Date.now();
    launch(you, 1);
    setOptimistic({ type: "draw" });
    socket.emit("drawCard", null, (res) => {
      if (!res.ok) {
        setOptimistic(null);
        showError(res.error);
      }
    });
  };

  const keep = () =>
    socket.emit("passTurn", null, (res) => {
      if (!res.ok) showError(res.error);
    });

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

  const toggleFeedback = () => {
    setFeedback(!fb);
    setFb(!fb);
  };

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

      {sweep && (
        <svg className="sweep" key={sweep.key}>
          <path className="sweep-trail" d={sweep.d} pathLength="1" />
          <path className="sweep-shine" d={sweep.d} pathLength="1" />
          <polygon
            className="sweep-head"
            points="0,-7 14,0 0,7"
            transform={`translate(${sweep.head.x} ${sweep.head.y}) rotate(${sweep.head.deg})`}
          />
        </svg>
      )}

      {flights.map((f) => (
        <motion.div
          key={f.id}
          className="flyer"
          style={{ width: pw * 0.9, height: pw * 0.9 * 1.45, marginLeft: -pw * 0.45, marginTop: -pw * 0.9 * 0.725 }}
          initial={{ x: f.x1, y: f.y1, scale: 1, rotate: -8, opacity: 0 }}
          animate={{ x: f.x2, y: f.y2, scale: 0.5, rotate: 10, opacity: [0, 1, 1, 0] }}
          transition={{ duration: 0.6, delay: f.delay, ease: [0.22, 0.8, 0.3, 1] }}
        >
          YK
        </motion.div>
      ))}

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
          <button className="hud-btn" onClick={() => setLeaving(true)} aria-label="Leave game">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            <span>Leave</span>
          </button>
          <Clock key={tkey} ms={state.turnEndsIn} />
          <div className="pill">Room {state.code}</div>
        </div>
        <div className={myTurn ? "turn-pill mine" : "turn-pill"}>
          {myTurn ? "YOUR TURN!" : `${current?.name}'s turn`}
        </div>
        <div className="hud-side end">
          <button className="hud-btn icon" onClick={toggleFeedback} aria-label="Sound and vibration">
            {fb ? "🔔" : "🔕"}
          </button>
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
            <div
              key={p.id}
              className={p.offline ? "seat offline" : "seat"}
              style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
            >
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
                {p.bot && <span className="tag">BOT</span>}
                {p.offline && <span className="tag warn">offline</span>}
              </div>
              <MiniFan count={p.count} width={mw} />
            </div>
          );
        })}

        <div className="arena-band">
          <div className="table-center">
            <div className="piles">
              <div className="ring" ref={ringRef}>
                <div className="ring-flip" style={{ transform: direction === 1 ? "scaleX(1)" : "scaleX(-1)" }}>
                  <svg className="ring-spin" viewBox="0 0 100 100">
                    <defs>
                      <marker id="yk-arrow" markerWidth="4" markerHeight="4" refX="2" refY="2" orient="auto">
                        <path d="M0 0 L4 2 L0 4 z" fill="rgba(255,255,255,0.6)" />
                      </marker>
                    </defs>
                    <path
                      d="M 93.23 65.73 A 46 46 0 0 1 10.16 73"
                      fill="none"
                      stroke="rgba(255,255,255,0.4)"
                      strokeWidth="6"
                      strokeLinecap="round"
                      markerEnd="url(#yk-arrow)"
                    />
                    <path
                      d="M 6.78 34.27 A 46 46 0 0 1 89.84 27"
                      fill="none"
                      stroke="rgba(255,255,255,0.4)"
                      strokeWidth="6"
                      strokeLinecap="round"
                      markerEnd="url(#yk-arrow)"
                    />
                  </svg>
                </div>
              </div>

              <div className="pile clickable" onClick={draw}>
                <motion.div
                  ref={drawRef}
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
                <div className={`glow-${shownColor}`} ref={discardRef}>
                  <Card
                    key={shownTop.id}
                    card={shownTop}
                    width={pw}
                    tint={shownTop.color === "wild" ? shownColor : undefined}
                    initial={
                      fly
                        ? { x: fly.x, y: fly.y, scale: fly.s, opacity: 1 }
                        : { scale: 1.5, rotate: -25, opacity: 0, y: -80 }
                    }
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
          <div className="act left">
            {drawnId ? (
              <button className="btn btn-keep cta" onClick={keep}>Keep</button>
            ) : (
              <button className="btn btn-blue cta" onClick={draw}>Draw</button>
            )}
          </div>
          {/* HAND START */}
          <div className="hand-row" ref={handRef} style={{ "--overlap": `${overlap}px` }}>
            <AnimatePresence mode="popLayout">
              {shownHand.map((c, i) => (
                <motion.div
                  key={c.id}
                  layout="position"
                  className="hand-slot"
                  transition={{ type: "spring", stiffness: 380, damping: 34 }}
                >
                  <Card
                    card={c}
                    width={hw}
                    interactive
                    highlight={c.id === drawnId}
                    shake={shakeId === c.id}
                    delay={!dealt ? i * 0.07 : seen.current.has(c.id) ? 0 : 0.5}
                    exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.08 } }}
                    onClick={(e) => tryPlay(c, e.currentTarget)}
                  />
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
          {/* HAND END */}
          <div className="act right">
            <button className={iNeedYK ? "btn btn-yk cta hot" : "btn btn-yk cta"} onClick={callYK}>
              YK
            </button>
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
                <button
                  key={c}
                  className={`color-btn cb-${c}`}
                  onClick={() => play(pending.card, c, pending.rect)}
                />
              ))}
            </div>
          </motion.div>
        </div>
      )}

      <AnimatePresence>
        {leaving && (
          <motion.div
            className="modal-bg blur"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.15 } }}
            onClick={() => setLeaving(false)}
          >
            <motion.div
              className="leave-modal"
              role="alertdialog"
              aria-labelledby="leave-title"
              aria-describedby="leave-text"
              initial={{ scale: 0.9, y: 16, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.95, y: 8, opacity: 0, transition: { duration: 0.15 } }}
              transition={{ type: "spring", stiffness: 320, damping: 26 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="leave-icon">!</div>
              <h3 id="leave-title" className="leave-title">Exit the game?</h3>
              <p id="leave-text" className="leave-text">
                Do you really want to exit? You will not be able to join this game again.
              </p>
              <div className="leave-actions">
                <button
                  className="btn btn-exit"
                  disabled={exiting}
                  onClick={() => {
                    setExiting(true);
                    leaveRoom();
                  }}
                >
                  {exiting ? "Leaving..." : "Exit game"}
                </button>
                <button className="btn btn-stay" autoFocus onClick={() => setLeaving(false)}>
                  Stay in game
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}