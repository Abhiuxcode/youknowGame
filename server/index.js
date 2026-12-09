const express = require("express");
const http = require("http");
const cors = require("cors");
const { Server } = require("socket.io");

const app = express();
app.use(cors());
app.get("/", (req, res) => res.send("Youknow server is running"));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const COLORS = ["red", "yellow", "green", "blue"];
const rooms = {};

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

function drawCards(room, count) {
  const cards = [];
  for (let i = 0; i < count; i++) {
    if (room.deck.length === 0) {
      const top = room.discard.pop();
      room.deck = shuffle(room.discard);
      room.discard = [top];
    }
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

function startGame(room) {
  room.deck = shuffle(buildDeck());
  room.discard = [];
  room.direction = 1;
  room.turn = 0;
  room.winner = null;
  room.phase = "playing";
  room.players.forEach((p) => (p.hand = drawCards(room, 7)));
  let first = room.deck.pop();
  while (isNaN(first.value)) {
    room.deck.unshift(first);
    first = room.deck.pop();
  }
  room.discard.push(first);
  room.currentColor = first.color;
}

function sendState(room) {
  const top = room.discard[room.discard.length - 1] || null;
  for (const p of room.players) {
    io.to(p.id).emit("state", {
      code: room.code,
      you: p.id,
      hostId: room.hostId,
      phase: room.phase,
      players: room.players.map((x) => ({ id: x.id, name: x.name, count: x.hand.length })),
      hand: p.hand,
      turnId: room.phase === "playing" ? room.players[room.turn].id : null,
      direction: room.direction,
      topCard: top,
      currentColor: room.currentColor,
      deckCount: room.deck.length,
      winner: room.winner,
    });
  }
}

io.on("connection", (socket) => {
  const ack = (cb) => (typeof cb === "function" ? cb : () => {});

  socket.on("createRoom", (name, cb) => {
    cb = ack(cb);
    const code = makeCode();
    const room = {
      code,
      hostId: socket.id,
      players: [{ id: socket.id, name: cleanName(name), hand: [] }],
      phase: "lobby",
      deck: [],
      discard: [],
      turn: 0,
      direction: 1,
      currentColor: null,
      winner: null,
    };
    rooms[code] = room;
    socket.join(code);
    socket.data.code = code;
    cb({ ok: true, code });
    sendState(room);
  });

  socket.on("joinRoom", ({ code, name } = {}, cb) => {
    cb = ack(cb);
    code = String(code || "").toUpperCase();
    const room = rooms[code];
    if (!room) return cb({ ok: false, error: "Room not found" });
    if (room.phase === "playing") return cb({ ok: false, error: "Game already started" });
    if (room.players.length >= 10) return cb({ ok: false, error: "Room is full" });
    room.players.push({ id: socket.id, name: cleanName(name), hand: [] });
    socket.join(code);
    socket.data.code = code;
    cb({ ok: true, code });
    sendState(room);
  });

  socket.on("startGame", (_, cb) => {
    cb = ack(cb);
    const room = rooms[socket.data.code];
    if (!room) return cb({ ok: false, error: "No room" });
    if (room.hostId !== socket.id) return cb({ ok: false, error: "Only the host can start" });
    if (room.players.length < 2) return cb({ ok: false, error: "Need at least 2 players" });
    if (room.phase === "playing") return cb({ ok: false, error: "Already playing" });
    startGame(room);
    cb({ ok: true });
    sendState(room);
  });

  socket.on("playCard", ({ cardId, color } = {}, cb) => {
    cb = ack(cb);
    const room = rooms[socket.data.code];
    if (!room || room.phase !== "playing") return cb({ ok: false, error: "No game running" });
    const me = room.players[room.turn];
    if (me.id !== socket.id) return cb({ ok: false, error: "Not your turn" });
    const idx = me.hand.findIndex((c) => c.id === cardId);
    if (idx === -1) return cb({ ok: false, error: "Card not in your hand" });

    const card = me.hand[idx];
    const top = room.discard[room.discard.length - 1];
    const isWild = card.color === "wild";
    const playable = isWild || card.color === room.currentColor || card.value === top.value;
    if (!playable) return cb({ ok: false, error: "You can't play that card" });
    if (isWild && !COLORS.includes(color)) return cb({ ok: false, error: "Choose a color" });

    me.hand.splice(idx, 1);
    room.discard.push(card);
    room.currentColor = isWild ? color : card.color;
    io.to(room.code).emit("event", { type: "play", by: me.id, name: me.name, card, color: room.currentColor });

    if (me.hand.length === 0) {
      room.phase = "finished";
      room.winner = { id: me.id, name: me.name };
      cb({ ok: true });
      return sendState(room);
    }
    if (me.hand.length === 1) io.to(room.code).emit("event", { type: "uno", by: me.id, name: me.name });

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
    cb({ ok: true });
    sendState(room);
  });

  socket.on("drawCard", (_, cb) => {
    cb = ack(cb);
    const room = rooms[socket.data.code];
    if (!room || room.phase !== "playing") return cb({ ok: false, error: "No game running" });
    const me = room.players[room.turn];
    if (me.id !== socket.id) return cb({ ok: false, error: "Not your turn" });
    me.hand.push(...drawCards(room, 1));
    io.to(room.code).emit("event", { type: "draw", by: me.id, name: me.name });
    room.turn = stepFrom(room, 1);
    cb({ ok: true });
    sendState(room);
  });

  socket.on("disconnect", () => {
    const room = rooms[socket.data.code];
    if (!room) return;
    const idx = room.players.findIndex((p) => p.id === socket.id);
    if (idx === -1) return;
    room.players.splice(idx, 1);
    if (room.players.length === 0) {
      delete rooms[room.code];
      return;
    }
    if (room.hostId === socket.id) room.hostId = room.players[0].id;
    if (room.phase === "playing") {
      if (room.players.length < 2) {
        room.phase = "finished";
        room.winner = { id: room.players[0].id, name: room.players[0].name };
      } else {
        if (idx < room.turn) room.turn--;
        room.turn %= room.players.length;
      }
    }
    sendState(room);
  });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => console.log("Youknow server running on port " + PORT));