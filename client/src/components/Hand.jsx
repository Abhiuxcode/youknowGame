import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import Card from "./Card";

const SLOP = 8; // finger movement (px) that turns a tap into a drag

export default function Hand({ cards, hw, overlap, dealt, seen, drawnId, shakeId, onPlay, onThrowReady, rowRef }) {
  const [order, setOrder] = useState(() => cards.map((c) => c.id));
  const [selectedId, setSelectedId] = useState(null);
  const [drag, setDrag] = useState(null);
  const row = useRef(null);
  const gesture = useRef(null);

  // keep the player's own order: new cards go to the end, played cards drop out
  const byId = new Map(cards.map((c) => [c.id, c]));
  const ordered = [
    ...order.filter((id) => byId.has(id)).map((id) => byId.get(id)),
    ...cards.filter((c) => !order.includes(c.id)),
  ];
  useEffect(() => {
    const ids = ordered.map((c) => c.id);
    if (ids.length !== order.length || ids.some((id, i) => id !== order[i])) setOrder(ids);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards]);

  const sel = byId.has(selectedId) ? selectedId : null;
  const selIndex = ordered.findIndex((c) => c.id === sel);
  const spread = hw * 0.34;
  const lift = hw * 0.5;
  const THROW = hw * 0.9;

  // a card you just drew (and may play) is lifted for you
  useEffect(() => {
    if (drawnId != null) setSelectedId(drawnId);
  }, [drawnId]);

  // tapping anywhere else puts the lifted card back
  useEffect(() => {
    const on = (e) => {
      if (!(e.target && e.target.closest && e.target.closest(".hand-slot, .cta"))) setSelectedId(null);
    };
    document.addEventListener("pointerdown", on);
    return () => document.removeEventListener("pointerdown", on);
  }, []);

  const ready = !!(drag && drag.ready);
  useEffect(() => {
    if (onThrowReady) onThrowReady(ready);
  }, [ready, onThrowReady]);

  const centers = () =>
    ordered.map((c) => {
      const el = row.current.querySelector(`[data-id="${c.id}"]`);
      const r = el.getBoundingClientRect();
      return r.left + r.width / 2;
    });

  // where the dragged card would land among the others
  const insertion = (g, dx) => {
    const x = g.centerX + dx;
    const others = g.centers.filter((_, i) => i !== g.from);
    const index = others.filter((c) => c < x).length;
    if (!others.length) return { index: 0, marker: null };
    const w = others.length > 1 ? others[1] - others[0] : hw * 0.3;
    let marker;
    if (index === 0) marker = others[0] - w / 2;
    else if (index === others.length) marker = others[others.length - 1] + w / 2;
    else marker = (others[index - 1] + others[index]) / 2;
    return { index, marker };
  };

  const onDown = (e, card) => {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
    const el = e.currentTarget;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* not supported */
    }
    const r = el.getBoundingClientRect();
    gesture.current = {
      id: card.id,
      pid: e.pointerId,
      el,
      x0: e.clientX,
      y0: e.clientY,
      centerX: r.left + r.width / 2,
      centers: centers(),
      from: ordered.findIndex((c) => c.id === card.id),
      rowLeft: row.current.getBoundingClientRect().left,
      samples: [{ y: e.clientY, t: performance.now() }],
      moved: false,
      last: { dx: 0, dy: 0 },
    };
  };

  const onMove = (e) => {
    const g = gesture.current;
    if (!g || e.pointerId !== g.pid) return;
    const dx = e.clientX - g.x0;
    const dy = e.clientY - g.y0;
    if (!g.moved && Math.hypot(dx, dy) < SLOP) return;
    g.moved = true;
    g.samples.push({ y: e.clientY, t: performance.now() });
    if (g.samples.length > 6) g.samples.shift();
    g.last = { dx, dy };
    const ins = insertion(g, dx);
    setDrag({ id: g.id, dx, dy, ready: dy < -THROW, marker: ins.marker == null ? null : ins.marker - g.rowLeft });
  };

  const finish = (e, card) => {
    const g = gesture.current;
    if (!g || e.pointerId !== g.pid) return;
    gesture.current = null;
    try {
      g.el.releasePointerCapture(g.pid);
    } catch {
      /* ignore */
    }
    setDrag(null);

    if (!g.moved) {
      // a tap: lift, or throw when it is already lifted
      if (sel === card.id) {
        setSelectedId(null);
        if (onPlay(card, g.el.getBoundingClientRect()) === false) setSelectedId(card.id);
      } else {
        setSelectedId(card.id);
      }
      return;
    }

    const { dx, dy } = g.last;
    const first = g.samples[0];
    const end = g.samples[g.samples.length - 1];
    const vy = end.t > first.t ? (end.y - first.y) / (end.t - first.t) : 0; // px per ms, negative = up
    if (dy < -THROW || (vy < -0.8 && dy < -hw * 0.35)) {
      setSelectedId(null);
      onPlay(card, g.el.getBoundingClientRect());
      return;
    }
    const ins = insertion(g, dx);
    if (Math.abs(dx) > 6 && ins.index !== g.from) {
      const ids = ordered.map((c) => c.id);
      ids.splice(g.from, 1);
      ids.splice(ins.index, 0, card.id);
      setOrder(ids);
    }
    setSelectedId(null);
  };

  const cancel = () => {
    gesture.current = null;
    setDrag(null);
  };

  return (
    <div
      className="hand-row"
      ref={(el) => {
        row.current = el;
        if (rowRef) rowRef.current = el;
      }}
      style={{ "--overlap": `${overlap}px` }}
    >
      <AnimatePresence mode="popLayout">
        {ordered.map((c, i) => {
          const isSel = c.id === sel;
          const isDrag = !!drag && drag.id === c.id;
          let target;
          if (isDrag) {
            target = { x: drag.dx, y: drag.dy, scale: 1.08, rotate: Math.max(-12, Math.min(12, drag.dx * 0.05)) };
          } else if (isSel) {
            target = { x: 0, y: -lift, scale: 1.12, rotate: 0 };
          } else {
            target = { x: sel && !drag ? (i < selIndex ? -spread : spread) : 0, y: 0, scale: 1, rotate: 0 };
          }
          return (
            <motion.div
              key={c.id}
              data-id={c.id}
              data-i={i}
              className={"hand-slot" + (isSel ? " selected" : "") + (isDrag ? " dragging" : "")}
              layout={isDrag ? false : "position"}
              animate={target}
              transition={isDrag ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 32 }}
              style={{ zIndex: isDrag ? 100 : isSel ? 60 : undefined }}
              onPointerDown={(e) => onDown(e, c)}
              onPointerMove={onMove}
              onPointerUp={(e) => finish(e, c)}
              onPointerCancel={cancel}
            >
              <Card
                card={c}
                width={hw}
                highlight={c.id === drawnId}
                shake={shakeId === c.id}
                delay={!dealt ? i * 0.07 : seen.current.has(c.id) ? 0 : 0.5}
                exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.08 } }}
              />
            </motion.div>
          );
        })}
      </AnimatePresence>
      {drag && drag.marker != null && !drag.ready && <div className="drop-marker" style={{ left: drag.marker }} />}
    </div>
  );
}