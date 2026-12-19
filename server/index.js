const express = require("express");
const http = require("http");
const cors = require("cors");
const { randomUUID } = require("crypto");
const { Server } = require("socket.io");

const app = express();
app.use(cors());
app.get("/", (req, res) => res.send("Youknow server is running"));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const num = (v, d) => (v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : d);

const COLORS = ["red", "yellow", "green", "blue"];
const YK_GRACE_MS = num(process.env.YK_GRACE_MS, 0); // time to press YK before Smash opens
const TURN_MS = num(process.env.TURN_MS, 10000); // time per turn
const REJOIN_MS = num(process.env.REJOIN_MS, 60000); // how long a dropped player keeps their seat
const CLUTCH_CHANCE = num(process.env.CLUTCH_CHANCE, 0.4); // chance of a "lucky draw" when you hold few cards
const CLUTCH_MAX_CARDS = 3; // "few cards" means this many or fewer
const BOT_SCALE = num(process.env.BOT_SCALE, 1); // 1 = normal bot speed
const BOT_NAMES = ["Bolt", "Pixel", "Nova", "Turbo", "Echo", "Zap", "Rusty", "Blip"];
const rooms = {};

/* ---------- small helpers ---------- */

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const randomColor = () => pick(COLORS);

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildDeck() {
  const deck = [];
  let id = 0;
  for (const color of COLORS) {
    deck.push({ id: id++, color, value: "0" });
    for (let n = 1; n <= 9; n++) {
      deck.push({ id: id++, color, value: String(n) });
      deck.push({ id: id++, color, value: String(n) });
    }
    for (const v of ["skip", "reverse", "draw2"]) {
      deck.push({ id: id++, color, value: v });
      deck.push({ id: id++, color, value: v });
    }
  }
  for (let i = 0; i < 4; i++) {
    deck.push({ id: id++, color: "wild", value: "wild" });
    deck.push({ id: id++, color: "wild", value: "wild4" });
  }
  return deck;
}

function refill(room) {
  if (room.deck.length === 0) {
    const top = room.discard.pop();
    room.deck = shuffle(room.discard);
    room.discard = [top];
  }
}

function drawCards(room, count) {
  const cards = [];
  for (let i = 0; i < count; i++) {
    refill(room);
    if (room.deck.length === 0) break;
    cards.push(room.deck.pop());
  }
  return cards;
}

function stepFrom(room, steps) {
  const n = room.players.length;
  return (((room.turn + room.direction * steps) % n) + n) % n;
}

function makeCode() {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  let code;
  do {
    code = Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join("");
  } while (rooms[code]);
  return code;
}

function cleanName(name) {
  return String(name || "").trim().slice(0, 12) || "Player";
}

const newId = () => Math.random().toString(36).slice(2, 8);

function newPlayer(socket, name) {
  return { id: newId(), key: randomUUID(), sid: socket.id, name: cleanName(name), hand: [], bot: false, offline: false, dropTimer: null };
}

function newRoom(code, host) {
  return {
    code,
    hostId: host.id,
    players: [host],
    phase: "lobby",
    deck: [],
    discard: [],
    turn: 0,
    direction: 1,
    currentColor: null,
    winner: null,
    yk: [],
    drawn: null, // { playerId, cardId } when a drawn card can be played right away
    turnSeq: 0,
    timer: null,
    botTimer: null,
    turnEndsAt: null,
  };
}

const topOf = (room) => room.discard[room.discard.length - 1];
const fits = (room, c) => c.color === "wild" || c.color === room.currentColor || c.value === topOf(room).value;

// Keep only players who still hold exactly 1 card (the only ones who can be smashed)
function cleanYk(room) {
  room.yk = room.yk.filter((y) => {
    const p = room.players.find((x) => x.id === y.id);
    return p && p.hand.length === 1;
  });
}

/* ---------- turn timer ---------- */

function stopTimer(room) {
  clearTimeout(room.timer);
  clearTimeout(room.botTimer);
  room.timer = null;
  room.botTimer = null;
  room.turnEndsAt = null;
}

// Gives the current player TURN_MS to act, otherwise the server plays for them
function startTurnTimer(room) {
  clearTimeout(room.timer);
  clearTimeout(room.botTimer);
  if (room.phase !== "playing") {
    room.turnEndsAt = null;
    return;
  }
  room.turnSeq += 1;
  const cur = room.players[room.turn];
  room.turnEndsAt = Date.now() + TURN_MS;
  room.timer = setTimeout(() => autoPlay(room, cur.id), TURN_MS);
  if (cur.bot) scheduleBot(room, cur.id);
}

function playDrawn(room, me) {
  const card = me.hand.find((c) => c.id === room.drawn.cardId);
  doPlay(room, me, card.id, card.color === "wild" ? randomColor() : undefined);
}

function autoPlay(room, playerId) {
  if (!rooms[room.code] || room.phase !== "playing") return;
  const me = room.players[room.turn];
  if (!me || me.id !== playerId) return;
  io.to(room.code).emit("event", { type: "timeout", name: me.name });
  if (room.drawn && room.drawn.playerId === me.id) {
    playDrawn(room, me);
  } else {
    const playable = me.hand.filter((c) => fits(room, c));
    if (playable.length) {
      const card = pick(playable);
      doPlay(room, me, card.id, card.color === "wild" ? randomColor() : undefined);
    } else {
      doDraw(room, me);
      if (room.drawn && room.drawn.playerId === me.id) playDrawn(room, me);
    }
  }
  sendState(room);
}

/* ---------- game actions ---------- */

function startGame(room) {
  const lastWinner = room.winner ? room.players.findIndex((p) => p.id === room.winner.id) : -1;
  room.deck = shuffle(buildDeck());
  room.discard = [];
  room.direction = 1;
  room.turn = lastWinner >= 0 ? lastWinner : 0;
  room.winner = null;
  room.yk = [];
  room.drawn = null;
  room.phase = "playing";
  room.players.forEach((p) => (p.hand = drawCards(room, 7)));
  let first = room.deck.pop();
  while (isNaN(first.value)) {
    room.deck.unshift(first);
    first = room.deck.pop();
  }
  room.discard.push(first);
  room.currentColor = first.color;
  startTurnTimer(room);
}

function doPlay(room, me, cardId, color) {
  if (room.drawn && room.drawn.playerId === me.id && room.drawn.cardId !== cardId) {
    return { ok: false, error: "Play the card you just drew, or press Keep" };
  }
  const idx = me.hand.findIndex((c) => c.id === cardId);
  if (idx === -1) return { ok: false, error: "Card not in your hand" };
  const card = me.hand[idx];
  const isWild = card.color === "wild";
  if (!fits(room, card)) return { ok: false, error: "You can't play that card" };
  if (isWild && !COLORS.includes(color)) return { ok: false, error: "Choose a color" };

  room.drawn = null;
  me.hand.splice(idx, 1);
  room.discard.push(card);
  room.currentColor = isWild ? color : card.color;
  io.to(room.code).emit("event", { type: "play", by: me.id, name: me.name, card, color: room.currentColor });

  if (me.hand.length === 0) {
    stopTimer(room);
    room.phase = "finished";
    room.winner = { id: me.id, name: me.name };
    me.wins = (me.wins || 0) + 1;
    room.yk = [];
    return { ok: true };
  }
  // Second-last card thrown: this player must press YK before the grace time ends
  if (me.hand.length === 1) {
    room.yk.push({ id: me.id, graceUntil: Date.now() + YK_GRACE_MS });
    botsReactToYk(room, me);
  }

  const target = room.players[stepFrom(room, 1)];
  const penalty = (count) => {
    target.hand.push(...drawCards(room, count));
    io.to(room.code).emit("event", { type: "penalty", by: target.id, name: target.name, count });
  };

  switch (card.value) {
    case "skip":
      room.turn = stepFrom(room, 2);
      break;
    case "reverse":
      if (room.players.length === 2) {
        room.turn = stepFrom(room, 2);
      } else {
        room.direction *= -1;
        room.turn = stepFrom(room, 1);
      }
      break;
    case "draw2":
      penalty(2);
      room.turn = stepFrom(room, 2);
      break;
    case "wild4":
      penalty(4);
      room.turn = stepFrom(room, 2);
      break;
    default:
      room.turn = stepFrom(room, 1);
  }
  cleanYk(room);
  startTurnTimer(room);
  return { ok: true };
}

// Draw one card. With few cards left there is a random chance the card is one you can play right now.
function doDraw(room, me) {
  let card = null;
  let lucky = false;
  if (me.hand.length <= CLUTCH_MAX_CARDS && Math.random() < CLUTCH_CHANCE) {
    refill(room);
    const options = room.deck.filter((c) => fits(room, c));
    if (options.length) {
      card = pick(options);
      room.deck.splice(room.deck.indexOf(card), 1);
      lucky = true;
    }
  }
  if (!card) card = drawCards(room, 1)[0];
  if (card) me.hand.push(card);

  io.to(room.code).emit("event", { type: "draw", by: me.id, name: me.name });
  if (lucky && me.sid) io.to(me.sid).emit("event", { type: "lucky" });

  if (card && fits(room, card)) {
    // playable: the turn stays with this player, who may play it or keep it
    room.drawn = { playerId: me.id, cardId: card.id };
    cleanYk(room);
    startTurnTimer(room);
  } else {
    passTurn(room);
  }
}

function passTurn(room) {
  room.drawn = null;
  room.turn = stepFrom(room, 1);
  cleanYk(room);
  startTurnTimer(room);
}

function doCallYK(room, pid) {
  const idx = room.yk.findIndex((y) => y.id === pid);
  if (idx === -1) return { ok: false, error: "YK is only for when you have 1 card left" };
  const me = room.players.find((p) => p.id === pid);
  room.yk.splice(idx, 1);
  io.to(room.code).emit("event", { type: "yk", by: pid, name: me.name });
  return { ok: true };
}

function doSmash(room, smasherId, targetId) {
  if (targetId === smasherId) return { ok: false, error: "You can't smash yourself" };
  const entry = room.yk.find((y) => y.id === targetId);
  if (!entry) return { ok: false, error: "Too late, they're safe" };
  if (Date.now() < entry.graceUntil) return { ok: false, error: "Wait, they still have a moment to press YK" };
  const target = room.players.find((p) => p.id === targetId);
  const smasher = room.players.find((p) => p.id === smasherId);
  if (!target || !smasher) return { ok: false, error: "Player not found" };
  target.hand.push(...drawCards(room, 2));
   io.to(room.code).emit("event", { type: "smash", by: smasher.id, name: smasher.name, targetId: target.id, targetName: target.name });
  cleanYk(room);
  return { ok: true };
}

/* ---------- bots (random, not clever) ---------- */

function scheduleBot(room, pid) {
  clearTimeout(room.botTimer);
  room.botTimer = setTimeout(() => botAct(room, pid), (1100 + Math.random() * 1700) * BOT_SCALE);
}

function botAct(room, pid) {
  if (!rooms[room.code] || room.phase !== "playing") return;
  const me = room.players[room.turn];
  if (!me || !me.bot || me.id !== pid) return;
  if (room.drawn && room.drawn.playerId === me.id) {
    if (Math.random() < 0.75) playDrawn(room, me);
    else passTurn(room);
  } else {
    const playable = me.hand.filter((c) => fits(room, c));
    if (playable.length && Math.random() < 0.88) {
      const card = pick(playable);
      doPlay(room, me, card.id, card.color === "wild" ? randomColor() : undefined);
    } else {
      doDraw(room, me);
    }
  }
  sendState(room);
}

// A bot that hits 1 card usually remembers YK (but not always); bots sometimes smash humans who forget
function botsReactToYk(room, who) {
  const later = (ms, fn) =>
    setTimeout(() => {
      if (rooms[room.code] && room.phase === "playing") fn();
    }, ms * BOT_SCALE);
  if (who.bot) {
    if (Math.random() < 0.65) {
      later(600 + Math.random() * 2200, () => {
        if (doCallYK(room, who.id).ok) sendState(room);
      });
    }
    return;
  }
  for (const bot of room.players.filter((p) => p.bot)) {
    if (Math.random() < 0.35) {
      later(YK_GRACE_MS / BOT_SCALE + 300 + Math.random() * 2000, () => {
        if (doSmash(room, bot.id, who.id).ok) sendState(room);
      });
    }
  }
}

/* ---------- state + players ---------- */

function sendState(room) {
  const top = topOf(room) || null;
  const now = Date.now();
  const yk = room.yk.map((y) => ({ id: y.id, smashIn: Math.max(0, y.graceUntil - now) }));
  for (const p of room.players) {
    if (p.bot || !p.sid) continue;
    io.to(p.sid).emit("state", {
      code: room.code,
      you: p.id,
      hostId: room.hostId,
      phase: room.phase,
      players: room.players.map((x) => ({ id: x.id, name: x.name, count: x.hand.length, bot: x.bot, offline: x.offline, wins: x.wins || 0 })),
      hand: p.hand,
      turnId: room.phase === "playing" ? room.players[room.turn].id : null,
      turnSeq: room.turnSeq,
      direction: room.direction,
      topCard: top,
      currentColor: room.currentColor,
      deckCount: room.deck.length,
      winner: room.winner,
      yk,
      drawn: room.drawn ? { by: room.drawn.playerId, cardId: room.drawn.cardId } : null,
      turnEndsIn: room.turnEndsAt ? Math.max(0, room.turnEndsAt - now) : null,
      turnMs: TURN_MS,
    });
  }
}

function removePlayer(room, pid) {
  const idx = room.players.findIndex((p) => p.id === pid);
  if (idx === -1) return;
  const [gone] = room.players.splice(idx, 1);
  clearTimeout(gone.dropTimer);
  const humans = room.players.filter((p) => !p.bot);
  if (humans.length === 0) {
    stopTimer(room);
    delete rooms[room.code];
    return;
  }
  if (room.hostId === pid) room.hostId = humans[0].id;
  if (room.phase === "playing") {
    if (room.players.length < 2) {
      stopTimer(room);
      room.phase = "finished";
      room.winner = { id: room.players[0].id, name: room.players[0].name };
      room.players[0].wins = (room.players[0].wins || 0) + 1;
      room.yk = [];
      room.drawn = null;
    } else {
      if (idx < room.turn) room.turn--;
      room.turn %= room.players.length;
      if (room.drawn && !room.players.some((p) => p.id === room.drawn.playerId)) room.drawn = null;
      startTurnTimer(room);
    }
  }
  cleanYk(room);
  sendState(room);
}

function ctx(socket) {
  const room = rooms[socket.data.code];
  const me = room ? room.players.find((p) => p.id === socket.data.pid) : null;
  return { room, me };
}

io.on("connection", (socket) => {
  const ack = (cb) => (typeof cb === "function" ? cb : () => {});

  socket.on("createRoom", (name, cb) => {
    cb = ack(cb);
    const me = newPlayer(socket, name);
    const room = newRoom(makeCode(), me);
    rooms[room.code] = room;
    socket.join(room.code);
    socket.data.code = room.code;
    socket.data.pid = me.id;
    cb({ ok: true, code: room.code, key: me.key });
    sendState(room);
  });

  // Solo mode: the game starts at once against 1 to 3 random bots
  socket.on("createBotRoom", ({ name, bots } = {}, cb) => {
    cb = ack(cb);
    const count = Math.min(3, Math.max(1, Math.round(Number(bots)) || 1));
    const me = newPlayer(socket, name);
    const room = newRoom(makeCode(), me);
    shuffle([...BOT_NAMES]).slice(0, count).forEach((botName) => {
      room.players.push({ id: newId(), key: null, sid: null, name: botName, hand: [], bot: true, offline: false, dropTimer: null });
    });
    rooms[room.code] = room;
    socket.join(room.code);
    socket.data.code = room.code;
    socket.data.pid = me.id;
    startGame(room);
    cb({ ok: true, code: room.code, key: me.key });
    sendState(room);
  });

  socket.on("joinRoom", ({ code, name } = {}, cb) => {
    cb = ack(cb);
    code = String(code || "").toUpperCase();
    const room = rooms[code];
    if (!room) return cb({ ok: false, error: "Room not found" });
    if (room.phase === "playing") return cb({ ok: false, error: "Game already started" });
    if (room.players.length >= 10) return cb({ ok: false, error: "Room is full" });
    const me = newPlayer(socket, name);
    room.players.push(me);
    socket.join(code);
    socket.data.code = code;
    socket.data.pid = me.id;
    cb({ ok: true, code, key: me.key });
    sendState(room);
  });

  // A player whose phone locked or lost signal takes their seat back
  socket.on("rejoin", ({ code, key } = {}, cb) => {
    cb = ack(cb);
    const room = rooms[String(code || "").toUpperCase()];
    const me = room && key ? room.players.find((p) => !p.bot && p.key === key) : null;
    if (!room || !me) return cb({ ok: false, error: "Your seat is gone" });
    clearTimeout(me.dropTimer);
    me.sid = socket.id;
    me.offline = false;
    socket.join(room.code);
    socket.data.code = room.code;
    socket.data.pid = me.id;
    io.to(room.code).emit("event", { type: "back", name: me.name });
    cb({ ok: true });
    sendState(room);
  });

  socket.on("leaveRoom", (_, cb) => {
    cb = ack(cb);
    const { room, me } = ctx(socket);
    if (room && me) {
      socket.leave(room.code);
      removePlayer(room, me.id);
    }
    socket.data.code = null;
    socket.data.pid = null;
    cb({ ok: true });
  });

  socket.on("startGame", (_, cb) => {
    cb = ack(cb);
    const { room, me } = ctx(socket);
    if (!room || !me) return cb({ ok: false, error: "No room" });
    if (room.hostId !== me.id) return cb({ ok: false, error: "Only the host can start" });
    if (room.players.length < 2) return cb({ ok: false, error: "Need at least 2 players" });
    if (room.phase === "playing") return cb({ ok: false, error: "Already playing" });
    startGame(room);
    cb({ ok: true });
    sendState(room);
  });

  socket.on("playCard", ({ cardId, color } = {}, cb) => {
    cb = ack(cb);
    const { room, me } = ctx(socket);
    if (!room || !me || room.phase !== "playing") return cb({ ok: false, error: "No game running" });
    if (room.players[room.turn].id !== me.id) return cb({ ok: false, error: "Not your turn" });
    const res = doPlay(room, me, cardId, color);
    cb(res);
    if (res.ok) sendState(room);
  });

  socket.on("drawCard", (_, cb) => {
    cb = ack(cb);
    const { room, me } = ctx(socket);
    if (!room || !me || room.phase !== "playing") return cb({ ok: false, error: "No game running" });
    if (room.players[room.turn].id !== me.id) return cb({ ok: false, error: "Not your turn" });
    if (room.drawn && room.drawn.playerId === me.id) return cb({ ok: false, error: "You already drew. Play that card or press Keep" });
    doDraw(room, me);
    cb({ ok: true });
    sendState(room);
  });

  // After drawing a playable card, the player may decide to keep it and end the turn
  socket.on("passTurn", (_, cb) => {
    cb = ack(cb);
    const { room, me } = ctx(socket);
    if (!room || !me || room.phase !== "playing") return cb({ ok: false, error: "No game running" });
    if (!room.drawn || room.drawn.playerId !== me.id) return cb({ ok: false, error: "You can only keep a card right after drawing" });
    passTurn(room);
    cb({ ok: true });
    sendState(room);
  });

  socket.on("callYK", (_, cb) => {
    cb = ack(cb);
    const { room, me } = ctx(socket);
    if (!room || !me || room.phase !== "playing") return cb({ ok: false, error: "No game running" });
    const res = doCallYK(room, me.id);
    cb(res);
    if (res.ok) sendState(room);
  });

  socket.on("smash", ({ targetId } = {}, cb) => {
    cb = ack(cb);
    const { room, me } = ctx(socket);
    if (!room || !me || room.phase !== "playing") return cb({ ok: false, error: "No game running" });
    const res = doSmash(room, me.id, targetId);
    cb(res);
    if (res.ok) sendState(room);
  });

  socket.on("disconnect", () => {
    for (const room of Object.values(rooms)) {
      const me = room.players.find((p) => p.sid === socket.id);
      if (!me) continue;
      me.sid = null;
      if (room.phase === "lobby") {
        removePlayer(room, me.id);
      } else {
        // keep the seat for a while so a locked phone can come back
        me.offline = true;
        clearTimeout(me.dropTimer);
        me.dropTimer = setTimeout(() => removePlayer(room, me.id), REJOIN_MS);
        sendState(room);
      }
      break;
    }
  });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => console.log("Youknow server running on port " + PORT));