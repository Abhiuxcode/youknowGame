import { socket } from "./socket";

const KEY = "yk_session";

export function saveSession(code, key) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ code, key }));
  } catch {
    /* storage not available */
  }
}

export function loadSession() {
  try {
    return JSON.parse(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

export function clearSession() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* storage not available */
  }
}

// Leave the room for good (frees the seat at once) and go back to the home screen
export function leaveRoom() {
  const go = () => {
    clearSession();
    window.location.href = window.location.pathname;
  };
  if (!socket.connected) return go();
  socket.emit("leaveRoom", null, go);
  setTimeout(go, 600);
}