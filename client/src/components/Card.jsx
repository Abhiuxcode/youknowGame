import { motion } from "framer-motion";
import "./card.css";

const SPECIAL = {
  skip: { glyph: "⊘", text: "SKIP" },
  reverse: { glyph: "⇄", text: "REVERSE" },
  draw2: { glyph: "+2", text: "DRAW TWO" },
  wild: { glyph: "✦", text: "WILD" },
  wild4: { glyph: "+4", text: "DRAW FOUR" },
};

// A small shape on every colored card, so colors are never the only clue
const SUIT = { red: "●", blue: "■", green: "▲", yellow: "★" };

export default function Card({
  card,
  back = false,
  size = "md",
  width,
  tint,
  highlight = false,
  interactive = false,
  shake = false,
  onClick,
  delay = 0,
  initial = { scale: 0.6, opacity: 0, y: 30 },
  exit = { scale: 0.5, opacity: 0, y: -60 },
}) {
  const cls = ["card", `card-${size}`];
  if (interactive) cls.push("card-interactive");
  if (highlight) cls.push("card-drawn");

  let content;
  if (back) {
    cls.push("card-back");
    content = (
      <>
        <div className="back-ring">YK</div>
        <div className="back-label">YOUKNOW</div>
      </>
    );
  } else {
    const info = SPECIAL[card.value];
    const corner = info ? info.glyph : card.value;
    const suit = SUIT[card.color === "wild" ? tint : card.color];
    // a Wild that has been played takes the color the player chose
    cls.push(card.color === "wild" ? (tint ? `card-${tint}` : "card-wild") : `card-${card.color}`);
    content = (
      <>
        <span className="card-corner card-tl">{corner}</span>
        <span className="card-corner card-tr">YK</span>
        <div className="card-center">
          <div className="card-circle">
            <span className={info ? "card-big small" : "card-big"}>{corner}</span>
            {info && <span className="card-text">{info.text}</span>}
          </div>
        </div>
        {suit && <span className="card-suit">{suit}</span>}
        <span className="card-corner card-bl">YK</span>
        <span className="card-corner card-br">{corner}</span>
      </>
    );
  }

  return (
    <motion.div
      className={cls.join(" ")}
      style={width ? { "--w": `${width}px` } : undefined}
      onClick={interactive ? onClick : undefined}
      initial={initial}
      animate={{
        scale: 1,
        opacity: 1,
        y: 0,
        rotate: 0,
        x: shake ? [0, -10, 10, -7, 7, 0] : 0,
        transition: {
          default: { type: "spring", stiffness: 260, damping: 22, delay },
          x: { duration: 0.4 },
        },
      }}
      exit={exit}
      whileHover={interactive ? { y: -18, scale: 1.06, zIndex: 20 } : undefined}
      whileTap={interactive ? { scale: 0.95 } : undefined}
      transition={{ type: "spring", stiffness: 400, damping: 25 }}
    >
      {content}
    </motion.div>
  );
}