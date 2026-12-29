// =========================================================================
// js/engine.js — CENTRUM SZACHOWE (open-source Stockfish 19 UCI / WASM)
// =========================================================================
// Konfiguracja pod wariant: Lite, single-threaded (~1.8 MiB, bez wątków
// i bez wymagania nagłówków cross-origin isolation COOP/COEP).
// Wymaga plików open-source z nmrugg/stockfish.js (licencja GPL-3.0)
// w katalogu vendor/:
//   - vendor/stockfish-19-lite-single.js
//   - vendor/stockfish-19-lite-single.wasm
// oraz uruchomienia strony przez HTTP/HTTPS (np. GitHub Pages lub
// `python -m http.server`).
// Stary silnik PeSTO / Alpha-Beta został usunięty — cała ocena i analiza
// pochodzą wyłącznie ze Stockfisha przez protokół UCI w Web Workerze.

// =========================================================================
// 1. NARZĘDZIA WSPÓLNE: BEZPIECZEŃSTWO HTML, TOAST, SCHOWEK, AUDIO, PLANSZA
// =========================================================================
const SharedUtils = (() => {
  const toastEl = document.getElementById("globalToast");
  let toastTimer = null;
  let audioCtx = null;

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2600);
  }

  // Bezpieczne kopiowanie do schowka kompatybilne z iFrame
  function copyTextToClipboard(text) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      ta.style.top = "0";
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch (_) {
      return false;
    }
  }

  function playSound(type = "move", enabled = true) {
    if (!enabled) return;
    try {
      if (!audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        audioCtx = new Ctx();
      }
      if (audioCtx.state === "suspended") audioCtx.resume();
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);

      if (type === "wrong") {
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(160, now);
        osc.frequency.exponentialRampToValueAtTime(95, now + 0.14);
        gain.gain.setValueAtTime(0.11, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
        osc.start(now); osc.stop(now + 0.16);
      } else if (type === "success") {
        osc.type = "triangle";
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.setValueAtTime(659.25, now + 0.08);
        osc.frequency.setValueAtTime(783.99, now + 0.16);
        gain.gain.setValueAtTime(0.13, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
        osc.start(now); osc.stop(now + 0.35);
      } else if (type === "capture") {
        osc.type = "triangle";
        osc.frequency.setValueAtTime(195, now);
        osc.frequency.exponentialRampToValueAtTime(85, now + 0.08);
        gain.gain.setValueAtTime(0.17, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
        osc.start(now); osc.stop(now + 0.1);
      } else if (type === "check") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(340, now + 0.11);
        gain.gain.setValueAtTime(0.13, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        osc.start(now); osc.stop(now + 0.13);
      } else {
        osc.type = "sine";
        osc.frequency.setValueAtTime(240, now);
        osc.frequency.exponentialRampToValueAtTime(135, now + 0.055);
        gain.gain.setValueAtTime(0.11, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
        osc.start(now); osc.stop(now + 0.065);
      }
    } catch (_) {}
  }

  // Pomocnik rysujący strzałkę na warstwie SVG 800x800
  function renderSvgArrow(svgEl, arrows, flipped) {
    if (!svgEl) return;
    if (!arrows || arrows.length === 0) {
      svgEl.innerHTML = "";
      return;
    }
    const defs = [];
    const lines = [];
    arrows.forEach((a, idx) => {
      const fromR = a.from >> 3, fromC = a.from & 7;
      const toR = a.to >> 3, toC = a.to & 7;
      const x1 = (flipped ? 7 - fromC : fromC) * 100 + 50;
      const y1 = (flipped ? 7 - fromR : fromR) * 100 + 50;
      const x2 = (flipped ? 7 - toC : toC) * 100 + 50;
      const y2 = (flipped ? 7 - toR : toR) * 100 + 50;
      const dx = x2 - x1, dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      if (len < 1) return;
      const ux = dx / len, uy = dy / len;
      const sx = x1 + ux * 16, sy = y1 + uy * 16;
      const ex = x2 - ux * 24, ey = y2 - uy * 24;
      const color = a.color || "rgba(150, 188, 75, 0.85)";
      const mid = `arr-head-${svgEl.id}-${idx}`;
      defs.push(`<marker id="${mid}" markerWidth="4" markerHeight="4" refX="1.8" refY="2" orient="auto"><polygon points="0 0, 4 2, 0 4" fill="${color}"/></marker>`);
      lines.push(`<line x1="${sx}" y1="${sy}" x2="${ex}" y2="${ey}" stroke="${color}" stroke-width="${a.width || 16}" stroke-linecap="round" marker-end="url(#${mid})" opacity="${a.opacity ?? 0.88}"/>`);
    });
    svgEl.innerHTML = `<defs>${defs.join("")}</defs>${lines.join("")}`;
  }

  function renderBoardGrid(boardEl, pos, opts = {}) {
    const {
      flipped = false,
      lastMove = null,
      checkSq = -1,
      selectedSq = -1,
      correctSq = -1,
      wrongSq = -1,
      hintFromSq = -1,
      badgeSq = -1,
      badgeHtml = "",
      legalTargets = null,
      setDataSq = false
    } = opts;

    const frag = document.createDocumentFragment();
    for (let vr = 0; vr < 8; vr++) {
      for (let vc = 0; vc < 8; vc++) {
        const r = flipped ? 7 - vr : vr;
        const c = flipped ? 7 - vc : vc;
        const sq = (r << 3) | c;
        const isLight = ((r + c) & 1) === 0;

        const sqDiv = document.createElement("div");
        sqDiv.className = "square " + (isLight ? "sq-light" : "sq-dark");
        if (setDataSq) sqDiv.dataset.sq = String(sq);

        if (lastMove && (sq === lastMove.from || sq === lastMove.to)) sqDiv.classList.add("sq-last-move");
        if (sq === selectedSq) sqDiv.classList.add("sq-selected");
        if (sq === correctSq) sqDiv.classList.add("sq-correct");
        if (sq === wrongSq) sqDiv.classList.add("sq-wrong");
        if (sq === hintFromSq) sqDiv.classList.add("sq-hint-piece");
        if (sq === checkSq) sqDiv.classList.add("sq-check");

        if (vc === 0) {
          const rk = document.createElement("span");
          rk.className = "coord-rank";
          rk.textContent = String(8 - r);
          rk.style.color = isLight ? "#739552" : "#ebecd0";
          sqDiv.appendChild(rk);
        }
        if (vr === 7) {
          const fl = document.createElement("span");
          fl.className = "coord-file";
          fl.textContent = FILES[c];
          fl.style.color = isLight ? "#739552" : "#ebecd0";
          sqDiv.appendChild(fl);
        }

        const pc = pos.board[sq];
        if (pc && PIECE_SVGS[pc]) sqDiv.insertAdjacentHTML("beforeend", PIECE_SVGS[pc]);
        if (sq === badgeSq && badgeHtml) sqDiv.insertAdjacentHTML("beforeend", badgeHtml);

        if (legalTargets && legalTargets.has(sq)) {
          const dot = document.createElement("div");
          dot.className = pc ? "legal-ring" : "legal-dot";
          sqDiv.appendChild(dot);
        }

        frag.appendChild(sqDiv);
      }
    }
    boardEl.innerHTML = "";
    boardEl.appendChild(frag);
  }

  return { escapeHtml, showToast, copyTextToClipboard, playSound, renderSvgArrow, renderBoardGrid };
})();

// =========================================================================
// 2. STAŁE SZACHOWE, SVG, IKONY, TABLICE ZOBRISTA
// =========================================================================
const EMPTY = 0, PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;
const WHITE = 0, BLACK = 1;
const FLAG_NORMAL = 0, FLAG_DOUBLE = 1, FLAG_EP = 2, FLAG_CASTLE = 3;
const FILES = "abcdefgh";
const PIECE_CHAR = ["", "", "N", "B", "R", "Q", "K"];
const PIECE_TO_FEN = {
  1: "P", 2: "N", 3: "B", 4: "R", 5: "Q", 6: "K",
  9: "p", 10: "n", 11: "b", 12: "r", 13: "q", 14: "k"
};
const UCI_PROMO_TO_TYPE = { n: KNIGHT, b: BISHOP, r: ROOK, q: QUEEN };

const pieceColor = p => (p >= 9 ? 1 : 0);
const pieceType = p => (p & 7);
const makePiece = (c, t) => (c << 3) | t;
const sqToName = sq => FILES[sq & 7] + (8 - (sq >> 3));
const moveKey = m => (m.from << 10) | (m.to << 4) | (m.promo || 0);

const PIECE_SVGS = {
  1: `<svg class="piece-svg" viewBox="0 0 45 45"><path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" fill="#fff" stroke="#181818" stroke-width="1.5" stroke-linecap="round"/></svg>`,
  2: `<svg class="piece-svg" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#181818" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" fill="#fff"/><path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3" fill="#fff"/><path d="M9.5 25.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0z" fill="#181818"/><path d="M14.933 15.75a.5 1.5 30 1 1-.866-.5.5 1.5 30 1 1 .866.5z" fill="#181818"/></g></svg>`,
  3: `<svg class="piece-svg" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#181818" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><g fill="#fff" stroke-linecap="butt"><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2z"/><path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/><path d="M25 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0z"/></g><path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" stroke-linejoin="miter"/></g></svg>`,
  4: `<svg class="piece-svg" viewBox="0 0 45 45"><g fill="#fff" fill-rule="evenodd" stroke="#181818" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5" stroke-linecap="butt"/><path d="M34 14l-3 3H14l-3-3"/><path d="M31 17v12.5H14V17" stroke-linecap="butt" stroke-linejoin="miter"/><path d="M31 29.5l1.5 2.5h-20l1.5-2.5"/><path d="M11 14h23" fill="none" stroke-linejoin="miter"/></g></svg>`,
  5: `<svg class="piece-svg" viewBox="0 0 45 45"><g fill="#fff" fill-rule="evenodd" stroke="#181818" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM24.5 7.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM41 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM16 8.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM33 9a2 2 0 1 1-4 0 2 2 0 1 1 4 0z"/><path d="M9 26c8.5-1.5 21-1.5 27 0l2-12-7 11V11l-5.5 13.5-3-15-3 15-5.5-14V25L7 14l2 12z" stroke-linecap="butt"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z" stroke-linecap="butt"/><path d="M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0" fill="none"/></g></svg>`,
  6: `<svg class="piece-svg" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#181818" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22.5 11.63V6M20 8h5" stroke-linejoin="miter"/><path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" fill="#fff" stroke-linecap="butt" stroke-linejoin="miter"/><path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z" fill="#fff"/><path d="M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0"/></g></svg>`,
  9:  `<svg class="piece-svg" viewBox="0 0 45 45"><path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" fill="#202020" stroke="#111" stroke-width="1.5" stroke-linecap="round"/></svg>`,
  10: `<svg class="piece-svg" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#111" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" fill="#202020"/><path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3" fill="#202020"/><path d="M9.5 25.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0z" fill="#ececec" stroke="#ececec"/><path d="M14.933 15.75a.5 1.5 30 1 1-.866-.5.5 1.5 30 1 1 .866.5z" fill="#ececec" stroke="#ececec"/><path d="M24.55 10.4l-.45 1.45.5.15c3.15 1 5.65 2.49 7.9 6.75S35.75 29.06 35.25 39l-.05.5h2.25l.05-.5c.5-10.06-.88-16.85-3.25-21.34-2.37-4.49-5.79-6.64-9.19-7.16l-.51-.1z" fill="#ececec" stroke="none"/></g></svg>`,
  11: `<svg class="piece-svg" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#111" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><g fill="#202020" stroke-linecap="butt"><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2z"/><path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/><path d="M25 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0z"/></g><path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" stroke="#ececec" stroke-linejoin="miter"/></g></svg>`,
  12: `<svg class="piece-svg" viewBox="0 0 45 45"><g fill="#202020" fill-rule="evenodd" stroke="#111" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 39h27v-3H9v3zM12.5 32l1.5-2.5h17l1.5 2.5h-20zM12 36v-4h21v4H12z" stroke-linecap="butt"/><path d="M14 29.5v-13h17v13H14z" stroke-linecap="butt" stroke-linejoin="miter"/><path d="M14 16.5L11 14h23l-3 2.5H14zM11 14V9h4v2h5V9h5v2h5V9h4v5H11z" stroke-linecap="butt"/><path d="M12 35.5h21m-20-4h19m-18-2h17m-17-13h17M11 14h23" fill="none" stroke="#ececec" stroke-width="1" stroke-linejoin="miter"/></g></svg>`,
  13: `<svg class="piece-svg" viewBox="0 0 45 45"><g fill="#202020" fill-rule="evenodd" stroke="#111" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><g stroke="none"><circle cx="6" cy="12" r="2.75"/><circle cx="14" cy="9" r="2.75"/><circle cx="22.5" cy="8" r="2.75"/><circle cx="31" cy="9" r="2.75"/><circle cx="39" cy="12" r="2.75"/></g><path d="M9 26c8.5-1.5 21-1.5 27 0l2.5-12.5L31 25l-.3-14.1-5.2 13.6-3-14.5-3 14.5-5.2-13.6L14 25 6.5 13.5 9 26z" stroke-linecap="butt"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z" stroke-linecap="butt"/><path d="M11 38.5a35 35 1 0 0 23 0" fill="none" stroke-linecap="butt"/><path d="M11 29a35 35 1 0 1 23 0m-21.5 2.5h20m-21 3a35 35 1 0 1 22 0m-23 3a35 35 1 0 1 24 0" fill="none" stroke="#ececec"/></g></svg>`,
  14: `<svg class="piece-svg" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#111" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22.5 11.63V6" stroke-linejoin="miter"/><path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" fill="#202020" stroke-linecap="butt" stroke-linejoin="miter"/><path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z" fill="#202020"/><path d="M20 8h5" stroke-linejoin="miter"/><path d="M32 29.5s8.5-4 6.03-9.65C34.15 14 25 18 22.5 24.5l.01 2.1-.01-2.1C20 18 9.906 14 6.997 19.85c-2.497 5.65 4.853 9 4.853 9" stroke="#ececec"/><path d="M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0" stroke="#ececec"/></g></svg>`
};

const BADGE_SVGS = {
  book: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15z"/></svg>`,
  check: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  wrong: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>`
};

const CAPTURED_UNICODE = {
  1: "♙", 2: "♘", 3: "♗", 4: "♖", 5: "♕",
  9: "♟", 10: "♞", 11: "♝", 12: "♜", 13: "♛"
};
const PIECE_MAT_VAL = [0, 1, 3, 3, 5, 9, 0];

const INF = 30000, MATE_SCORE = 29000, MAX_PLY = 32;
let searchDeadline = 0, searchAborted = false;

// Deterministyczny generator Zobrista
let _seed = 0x9E3779B9;
function rand32() {
  _seed ^= _seed << 13;
  _seed ^= _seed >>> 17;
  _seed ^= _seed << 5;
  return _seed >>> 0;
}

const ZOBRIST_PIECE_H1 = new Uint32Array(16 * 64);
const ZOBRIST_PIECE_H2 = new Uint32Array(16 * 64);
for (let i = 0; i < 16 * 64; i++) { ZOBRIST_PIECE_H1[i] = rand32(); ZOBRIST_PIECE_H2[i] = rand32(); }
const ZOBRIST_CASTLE_H1 = new Uint32Array(16);
const ZOBRIST_CASTLE_H2 = new Uint32Array(16);
for (let i = 0; i < 16; i++) { ZOBRIST_CASTLE_H1[i] = rand32(); ZOBRIST_CASTLE_H2[i] = rand32(); }
const ZOBRIST_EP_H1 = new Uint32Array(65);
const ZOBRIST_EP_H2 = new Uint32Array(65);
for (let i = 0; i < 65; i++) { ZOBRIST_EP_H1[i] = rand32(); ZOBRIST_EP_H2[i] = rand32(); }
const ZOBRIST_TURN_H1 = rand32();
const ZOBRIST_TURN_H2 = rand32();

const CASTLE_MASK = new Uint8Array(64).fill(15);
CASTLE_MASK[0] = 7; CASTLE_MASK[4] = 3; CASTLE_MASK[7] = 11;
CASTLE_MASK[56] = 13; CASTLE_MASK[60] = 12; CASTLE_MASK[63] = 14;

const KNIGHT_OFFS = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
const KING_OFFS   = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
const BISHOP_DIRS = [[-1,-1],[-1,1],[1,-1],[1,1]];
const ROOK_DIRS   = [[-1,0],[1,0],[0,-1],[0,1]];
const QUEEN_DIRS  = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];

// =========================================================================
// 3. REPREZENTACJA POZYCJI, GENERATOR RUCHÓW, FEN, PARSER SAN
// =========================================================================
class Position {
  constructor() {
    this.board = new Uint8Array(64);
    this.turn = WHITE;
    this.castling = 15;
    this.ep = -1;
    this.halfmove = 0;
    this.fullmove = 1;
    this.kingSq = [60, 4];
    this.h1 = 0;
    this.h2 = 0;
    this.hash = 0;
    this.history = [];
    this.resetStart();
  }

  resetStart() {
    this.board.fill(0);
    const back = [ROOK, KNIGHT, BISHOP, QUEEN, KING, BISHOP, KNIGHT, ROOK];
    for (let c = 0; c < 8; c++) {
      this.board[c] = makePiece(BLACK, back[c]);
      this.board[8 + c] = makePiece(BLACK, PAWN);
      this.board[48 + c] = makePiece(WHITE, PAWN);
      this.board[56 + c] = makePiece(WHITE, back[c]);
    }
    this.turn = WHITE;
    this.castling = 15;
    this.ep = -1;
    this.halfmove = 0;
    this.fullmove = 1;
    this.kingSq = [60, 4];
    this.history = [];
    this.recomputeHash();
  }

  clone() {
    const p = Object.create(Position.prototype);
    p.board = new Uint8Array(this.board);
    p.turn = this.turn;
    p.castling = this.castling;
    p.ep = this.ep;
    p.halfmove = this.halfmove;
    p.fullmove = this.fullmove;
    p.kingSq = [this.kingSq[0], this.kingSq[1]];
    p.h1 = this.h1;
    p.h2 = this.h2;
    p.hash = this.hash;
    p.history = [];
    return p;
  }

  recomputeHash() {
    let h1 = 0, h2 = 0;
    for (let sq = 0; sq < 64; sq++) {
      const pc = this.board[sq];
      if (pc) {
        const idx = (pc << 6) | sq;
        h1 ^= ZOBRIST_PIECE_H1[idx];
        h2 ^= ZOBRIST_PIECE_H2[idx];
      }
    }
    h1 ^= ZOBRIST_CASTLE_H1[this.castling];
    h2 ^= ZOBRIST_CASTLE_H2[this.castling];
    if (this.ep !== -1) { h1 ^= ZOBRIST_EP_H1[this.ep]; h2 ^= ZOBRIST_EP_H2[this.ep]; }
    if (this.turn === BLACK) { h1 ^= ZOBRIST_TURN_H1; h2 ^= ZOBRIST_TURN_H2; }
    this.h1 = h1 >>> 0;
    this.h2 = h2 >>> 0;
    this.hash = this.h1 * 2097152 + (this.h2 & 0x1fffff);
  }

  toFen() {
    const ranks = [];
    for (let r = 0; r < 8; r++) {
      let empty = 0;
      let row = "";
      for (let c = 0; c < 8; c++) {
        const pc = this.board[(r << 3) | c];
        if (!pc) {
          empty++;
        } else {
          if (empty > 0) { row += empty; empty = 0; }
          row += PIECE_TO_FEN[pc] || "";
        }
      }
      if (empty > 0) row += empty;
      ranks.push(row);
    }

    const side = this.turn === WHITE ? "w" : "b";

    let castleStr = "";
    if (this.castling & 1) castleStr += "K";
    if (this.castling & 2) castleStr += "Q";
    if (this.castling & 4) castleStr += "k";
    if (this.castling & 8) castleStr += "q";
    if (!castleStr) castleStr = "-";

    let epStr = "-";
    if (this.ep >= 0 && this.ep < 64) {
      const r = this.ep >> 3;
      const c = this.ep & 7;
      const pawnRow = this.turn === WHITE ? r + 1 : r - 1;
      const myPawn = makePiece(this.turn, PAWN);
      const canEp = pawnRow >= 0 && pawnRow < 8 && (
        (c > 0 && this.board[(pawnRow << 3) | (c - 1)] === myPawn) ||
        (c < 7 && this.board[(pawnRow << 3) | (c + 1)] === myPawn)
      );
      if (canEp) epStr = sqToName(this.ep);
    }

    return `${ranks.join("/")} ${side} ${castleStr} ${epStr} ${this.halfmove} ${this.fullmove}`;
  }

  isSquareAttacked(sq, byColor) {
    const r = sq >> 3, c = sq & 7;
    const pawnRow = byColor === WHITE ? r + 1 : r - 1;
    if (pawnRow >= 0 && pawnRow < 8) {
      const wp = makePiece(byColor, PAWN);
      if (c > 0 && this.board[(pawnRow << 3) | (c - 1)] === wp) return true;
      if (c < 7 && this.board[(pawnRow << 3) | (c + 1)] === wp) return true;
    }
    const kn = makePiece(byColor, KNIGHT);
    for (let i = 0; i < 8; i++) {
      const nr = r + KNIGHT_OFFS[i][0], nc = c + KNIGHT_OFFS[i][1];
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && this.board[(nr << 3) | nc] === kn) return true;
    }
    const kg = makePiece(byColor, KING);
    for (let i = 0; i < 8; i++) {
      const nr = r + KING_OFFS[i][0], nc = c + KING_OFFS[i][1];
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && this.board[(nr << 3) | nc] === kg) return true;
    }
    const bish = makePiece(byColor, BISHOP);
    const qn = makePiece(byColor, QUEEN);
    for (let d = 0; d < 4; d++) {
      let nr = r + BISHOP_DIRS[d][0], nc = c + BISHOP_DIRS[d][1];
      while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const pc = this.board[(nr << 3) | nc];
        if (pc !== 0) { if (pc === bish || pc === qn) return true; break; }
        nr += BISHOP_DIRS[d][0]; nc += BISHOP_DIRS[d][1];
      }
    }
    const rk = makePiece(byColor, ROOK);
    for (let d = 0; d < 4; d++) {
      let nr = r + ROOK_DIRS[d][0], nc = c + ROOK_DIRS[d][1];
      while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const pc = this.board[(nr << 3) | nc];
        if (pc !== 0) { if (pc === rk || pc === qn) return true; break; }
        nr += ROOK_DIRS[d][0]; nc += ROOK_DIRS[d][1];
      }
    }
    return false;
  }

  inCheck(color) { return this.isSquareAttacked(this.kingSq[color], color ^ 1); }

  hasNonPawnMaterial(color) {
    const b = this.board;
    for (let sq = 0; sq < 64; sq++) {
      const pc = b[sq];
      if (pc && pieceColor(pc) === color) {
        const pt = pieceType(pc);
        if (pt >= KNIGHT && pt <= QUEEN) return true;
      }
    }
    return false;
  }

  makeNullMove() {
    this.history.push({
      isNull: true,
      ep: this.ep,
      halfmove: this.halfmove,
      fullmove: this.fullmove,
      h1: this.h1,
      h2: this.h2,
      hash: this.hash
    });
    let h1 = this.h1, h2 = this.h2;
    if (this.ep !== -1) { h1 ^= ZOBRIST_EP_H1[this.ep]; h2 ^= ZOBRIST_EP_H2[this.ep]; this.ep = -1; }
    this.halfmove++;
    if (this.turn === BLACK) this.fullmove++;
    this.turn ^= 1;
    h1 ^= ZOBRIST_TURN_H1; h2 ^= ZOBRIST_TURN_H2;
    this.h1 = h1 >>> 0; this.h2 = h2 >>> 0;
    this.hash = this.h1 * 2097152 + (this.h2 & 0x1fffff);
  }

  unmakeNullMove() {
    const u = this.history.pop();
    if (!u || !u.isNull) return;
    this.turn ^= 1;
    this.ep = u.ep;
    this.halfmove = u.halfmove;
    this.fullmove = u.fullmove;
    this.h1 = u.h1;
    this.h2 = u.h2;
    this.hash = u.hash;
  }

  makeMove(m) {
    const b = this.board;
    const moving = b[m.from];
    const captured = m.flags === FLAG_EP ? b[this.turn === WHITE ? m.to + 8 : m.to - 8] : b[m.to];
    this.history.push({
      m,
      castling: this.castling,
      ep: this.ep,
      halfmove: this.halfmove,
      fullmove: this.fullmove,
      h1: this.h1,
      h2: this.h2,
      hash: this.hash,
      moving,
      captured
    });

    let h1 = this.h1, h2 = this.h2;
    if (this.ep !== -1) { h1 ^= ZOBRIST_EP_H1[this.ep]; h2 ^= ZOBRIST_EP_H2[this.ep]; }
    h1 ^= ZOBRIST_CASTLE_H1[this.castling]; h2 ^= ZOBRIST_CASTLE_H2[this.castling];

    const fromIdx = (moving << 6) | m.from;
    h1 ^= ZOBRIST_PIECE_H1[fromIdx]; h2 ^= ZOBRIST_PIECE_H2[fromIdx];
    b[m.from] = 0;

    if (m.flags === FLAG_EP) {
      const capSq = this.turn === WHITE ? m.to + 8 : m.to - 8;
      const capIdx = (captured << 6) | capSq;
      h1 ^= ZOBRIST_PIECE_H1[capIdx]; h2 ^= ZOBRIST_PIECE_H2[capIdx];
      b[capSq] = 0;
    } else if (captured) {
      const capIdx = (captured << 6) | m.to;
      h1 ^= ZOBRIST_PIECE_H1[capIdx]; h2 ^= ZOBRIST_PIECE_H2[capIdx];
    }

    const placed = m.promo ? makePiece(this.turn, m.promo) : moving;
    const toIdx = (placed << 6) | m.to;
    h1 ^= ZOBRIST_PIECE_H1[toIdx]; h2 ^= ZOBRIST_PIECE_H2[toIdx];
    b[m.to] = placed;

    if (pieceType(moving) === KING) this.kingSq[this.turn] = m.to;

    if (m.flags === FLAG_CASTLE) {
      let rFrom, rTo;
      if (m.to === 62) { rFrom = 63; rTo = 61; }
      else if (m.to === 58) { rFrom = 56; rTo = 59; }
      else if (m.to === 6) { rFrom = 7; rTo = 5; }
      else { rFrom = 0; rTo = 3; }
      const rookPc = b[rFrom];
      b[rFrom] = 0; b[rTo] = rookPc;
      h1 ^= ZOBRIST_PIECE_H1[(rookPc << 6) | rFrom] ^ ZOBRIST_PIECE_H1[(rookPc << 6) | rTo];
      h2 ^= ZOBRIST_PIECE_H2[(rookPc << 6) | rFrom] ^ ZOBRIST_PIECE_H2[(rookPc << 6) | rTo];
    }

    this.castling &= CASTLE_MASK[m.from] & CASTLE_MASK[m.to];
    h1 ^= ZOBRIST_CASTLE_H1[this.castling]; h2 ^= ZOBRIST_CASTLE_H2[this.castling];

    this.ep = m.flags === FLAG_DOUBLE ? ((m.from + m.to) >> 1) : -1;
    if (this.ep !== -1) { h1 ^= ZOBRIST_EP_H1[this.ep]; h2 ^= ZOBRIST_EP_H2[this.ep]; }

    if (pieceType(moving) === PAWN || captured) this.halfmove = 0;
    else this.halfmove++;
    if (this.turn === BLACK) this.fullmove++;

    this.turn ^= 1;
    h1 ^= ZOBRIST_TURN_H1; h2 ^= ZOBRIST_TURN_H2;
    this.h1 = h1 >>> 0; this.h2 = h2 >>> 0;
    this.hash = this.h1 * 2097152 + (this.h2 & 0x1fffff);
  }

  unmakeMove() {
    const u = this.history.pop();
    if (!u) return;
    const m = u.m, b = this.board;
    this.turn ^= 1;
    this.castling = u.castling;
    this.ep = u.ep;
    this.halfmove = u.halfmove;
    this.fullmove = u.fullmove;
    this.h1 = u.h1;
    this.h2 = u.h2;
    this.hash = u.hash;
    b[m.from] = u.moving;
    if (pieceType(u.moving) === KING) this.kingSq[this.turn] = m.from;
    if (m.flags === FLAG_EP) {
      b[m.to] = 0;
      b[this.turn === WHITE ? m.to + 8 : m.to - 8] = u.captured;
    } else {
      b[m.to] = u.captured;
    }
    if (m.flags === FLAG_CASTLE) {
      let rFrom, rTo;
      if (m.to === 62) { rFrom = 63; rTo = 61; }
      else if (m.to === 58) { rFrom = 56; rTo = 59; }
      else if (m.to === 6) { rFrom = 7; rTo = 5; }
      else { rFrom = 0; rTo = 3; }
      b[rFrom] = b[rTo]; b[rTo] = 0;
    }
  }

  generatePseudoMoves(capturesOnly = false) {
    const moves = [];
    const b = this.board;
    const us = this.turn;
    const them = us ^ 1;

    for (let sq = 0; sq < 64; sq++) {
      const pc = b[sq];
      if (!pc || pieceColor(pc) !== us) continue;
      const pt = pieceType(pc);
      const r = sq >> 3, c = sq & 7;

      if (pt === PAWN) {
        const dir = us === WHITE ? -1 : 1;
        const startRank = us === WHITE ? 6 : 1;
        const promoRank = us === WHITE ? 1 : 6;
        const nr = r + dir;
        if (nr >= 0 && nr < 8) {
          const fSq = (nr << 3) | c;
          if (b[fSq] === 0) {
            if (r === promoRank) {
              [QUEEN, ROOK, BISHOP, KNIGHT].forEach(pr => moves.push({ from: sq, to: fSq, cap: 0, promo: pr, flags: FLAG_NORMAL }));
            } else if (!capturesOnly) {
              moves.push({ from: sq, to: fSq, cap: 0, promo: 0, flags: FLAG_NORMAL });
              if (r === startRank) {
                const f2Sq = ((r + dir * 2) << 3) | c;
                if (b[f2Sq] === 0) moves.push({ from: sq, to: f2Sq, cap: 0, promo: 0, flags: FLAG_DOUBLE });
              }
            }
          }
          for (let dc = -1; dc <= 1; dc += 2) {
            const nc = c + dc;
            if (nc < 0 || nc > 7) continue;
            const tSq = (nr << 3) | nc;
            const target = b[tSq];
            if (target && pieceColor(target) === them) {
              if (r === promoRank) {
                [QUEEN, ROOK, BISHOP, KNIGHT].forEach(pr => moves.push({ from: sq, to: tSq, cap: target, promo: pr, flags: FLAG_NORMAL }));
              } else {
                moves.push({ from: sq, to: tSq, cap: target, promo: 0, flags: FLAG_NORMAL });
              }
            } else if (tSq === this.ep) {
              moves.push({ from: sq, to: tSq, cap: makePiece(them, PAWN), promo: 0, flags: FLAG_EP });
            }
          }
        }
      } else if (pt === KNIGHT) {
        for (let i = 0; i < 8; i++) {
          const nr = r + KNIGHT_OFFS[i][0], nc = c + KNIGHT_OFFS[i][1];
          if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
          const tSq = (nr << 3) | nc;
          const target = b[tSq];
          if (target && pieceColor(target) === us) continue;
          if (capturesOnly && !target) continue;
          moves.push({ from: sq, to: tSq, cap: target, promo: 0, flags: FLAG_NORMAL });
        }
      } else if (pt === KING) {
        for (let i = 0; i < 8; i++) {
          const nr = r + KING_OFFS[i][0], nc = c + KING_OFFS[i][1];
          if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
          const tSq = (nr << 3) | nc;
          const target = b[tSq];
          if (target && pieceColor(target) === us) continue;
          if (capturesOnly && !target) continue;
          moves.push({ from: sq, to: tSq, cap: target, promo: 0, flags: FLAG_NORMAL });
        }
        if (!capturesOnly && !this.inCheck(us)) {
          if (us === WHITE) {
            if ((this.castling & 1) && b[61] === 0 && b[62] === 0 && !this.isSquareAttacked(61, BLACK) && !this.isSquareAttacked(62, BLACK)) {
              moves.push({ from: 60, to: 62, cap: 0, promo: 0, flags: FLAG_CASTLE });
            }
            if ((this.castling & 2) && b[59] === 0 && b[58] === 0 && b[57] === 0 && !this.isSquareAttacked(59, BLACK) && !this.isSquareAttacked(58, BLACK)) {
              moves.push({ from: 60, to: 58, cap: 0, promo: 0, flags: FLAG_CASTLE });
            }
          } else {
            if ((this.castling & 4) && b[5] === 0 && b[6] === 0 && !this.isSquareAttacked(5, WHITE) && !this.isSquareAttacked(6, WHITE)) {
              moves.push({ from: 4, to: 6, cap: 0, promo: 0, flags: FLAG_CASTLE });
            }
            if ((this.castling & 8) && b[3] === 0 && b[2] === 0 && b[1] === 0 && !this.isSquareAttacked(3, WHITE) && !this.isSquareAttacked(2, WHITE)) {
              moves.push({ from: 4, to: 2, cap: 0, promo: 0, flags: FLAG_CASTLE });
            }
          }
        }
      } else {
        const dirs = pt === BISHOP ? BISHOP_DIRS : (pt === ROOK ? ROOK_DIRS : QUEEN_DIRS);
        for (let d = 0; d < dirs.length; d++) {
          let nr = r + dirs[d][0], nc = c + dirs[d][1];
          while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
            const tSq = (nr << 3) | nc;
            const target = b[tSq];
            if (target === 0) {
              if (!capturesOnly) moves.push({ from: sq, to: tSq, cap: 0, promo: 0, flags: FLAG_NORMAL });
            } else {
              if (pieceColor(target) === them) moves.push({ from: sq, to: tSq, cap: target, promo: 0, flags: FLAG_NORMAL });
              break;
            }
            nr += dirs[d][0]; nc += dirs[d][1];
          }
        }
      }
    }
    return moves;
  }

  generateLegalMoves(capturesOnly = false) {
    const pseudo = this.generatePseudoMoves(capturesOnly);
    const legal = [];
    const us = this.turn;
    for (let i = 0; i < pseudo.length; i++) {
      const m = pseudo[i];
      this.makeMove(m);
      if (!this.inCheck(us)) legal.push(m);
      this.unmakeMove();
    }
    return legal;
  }

  moveToSan(m, legalMoves = null) {
    const legal = legalMoves || this.generateLegalMoves(false);
    const pc = this.board[m.from];
    const pt = pieceType(pc);
    let san = "";
    if (m.flags === FLAG_CASTLE) {
      san = (m.to === 62 || m.to === 6) ? "O-O" : "O-O-O";
    } else if (pt === PAWN) {
      if (m.cap) san += FILES[m.from & 7] + "x";
      san += sqToName(m.to);
      if (m.promo) san += "=" + PIECE_CHAR[m.promo];
    } else {
      san += PIECE_CHAR[pt];
      const sameTarget = legal.filter(o => o.from !== m.from && o.to === m.to && this.board[o.from] === pc);
      if (sameTarget.length > 0) {
        const sameFile = sameTarget.some(o => (o.from & 7) === (m.from & 7));
        const sameRank = sameTarget.some(o => (o.from >> 3) === (m.from >> 3));
        if (!sameFile) san += FILES[m.from & 7];
        else if (!sameRank) san += String(8 - (m.from >> 3));
        else san += sqToName(m.from);
      }
      if (m.cap) san += "x";
      san += sqToName(m.to);
    }
    this.makeMove(m);
    if (this.inCheck(this.turn)) san += this.generateLegalMoves(false).length === 0 ? "#" : "+";
    this.unmakeMove();
    return san;
  }

  parseSan(rawSan) {
    if (!rawSan) return null;
    const clean = rawSan.trim().replace(/[+#!?]+$/g, "").replace(/0-0-0/gi, "O-O-O").replace(/0-0/gi, "O-O");
    const legal = this.generateLegalMoves(false);
    for (let i = 0; i < legal.length; i++) {
      const m = legal[i];
      if (this.moveToSan(m, legal).replace(/[+#]+$/g, "") === clean) return m;
    }
    return null;
  }
}

// Obsługa angielskiej i polskiej notacji SAN (S=N, G=B, W=R, H=Q)
function parseSanFlexible(pos, rawToken) {
  if (!rawToken) return null;
  const cleaned = rawToken.trim()
    .replace(/[+#!?]+$/g, "")
    .replace(/0-0-0/gi, "O-O-O")
    .replace(/0-0/gi, "O-O")
    .replace(/^([a-h](?:x[a-h])?[18])([QRBNSGWHqrbnsgwh])$/, "$1=$2");
  if (!cleaned) return null;
  let mv = pos.parseSan(cleaned);
  if (mv) return mv;
  let pl = cleaned;
  const headMap = { S: "N", G: "B", W: "R", H: "Q" };
  if (headMap[pl[0]]) pl = headMap[pl[0]] + pl.slice(1);
  pl = pl.replace(/=([SGWHsgwhqrbn])/, (_, ch) => "=" + (headMap[ch.toUpperCase()] || ch.toUpperCase()));
  if (pl !== cleaned) {
    mv = pos.parseSan(pl);
    if (mv) return mv;
  }
  return null;
}

// =========================================================================
// 4. KONFIGURACJA STOCKFISHA (LITE, SINGLE-THREADED) I KONWERTERY UCI / FEN
// =========================================================================
const STOCKFISH_CONFIG = {
  workerPath: "vendor/stockfish-19-lite-single.js", // para stockfish-19-lite-single.js + stockfish-19-lite-single.wasm w folderze vendor/
  hashMb: 32,          // bezpieczne zużycie RAM obok ~1.8 MiB silnika Lite WASM (desktop + mobile)
  threads: 1,          // 1 = bez nagłówków COOP/COEP (działa na GitHub Pages)
  multiPv: 2,          // 2 linie pozwalają liczyć onlyMoveGap (błyskotliwe / jedyne ruchy)
  depthOffset: 0,      // np. 4, jeśli chcesz wyższą głębokość niż wartość 2–5 z UI
  maxDepthCap: 20,
  minMoveTimeMs: 120,
  initTimeoutMs: 60000, // 60 s na pobranie i kompilację pliku stockfish-19-lite-single.wasm (~1.8 MiB)
  maxCacheEntries: 600
};

function positionToFen(pos) {
  return pos.toFen();
}

function uciToSq(coord) {
  const c = FILES.indexOf(coord[0]);
  const r = 8 - parseInt(coord[1], 10);
  if (c < 0 || c > 7 || r < 0 || r > 7 || Number.isNaN(r)) return -1;
  return (r << 3) | c;
}

function parseUciMove(uci, legalMoves) {
  if (!uci || uci.length < 4 || uci === "(none)" || uci === "0000") return null;
  const from = uciToSq(uci.slice(0, 2));
  const to = uciToSq(uci.slice(2, 4));
  const promo = uci.length >= 5 ? (UCI_PROMO_TO_TYPE[uci[4].toLowerCase()] || 0) : 0;
  if (from < 0 || to < 0) return null;
  return legalMoves.find(m => m.from === from && m.to === to && (m.promo || 0) === promo) || null;
}

function uciScoreToSideCp(scoreType, scoreValue, posInCheck) {
  if (scoreType === "mate") {
    if (scoreValue === 0) return posInCheck ? -MATE_SCORE : 0;
    if (scoreValue > 0) return MATE_SCORE - Math.min(200, scoreValue * 2 - 1);
    return -MATE_SCORE + Math.min(200, Math.abs(scoreValue) * 2);
  }
  return scoreValue;
}

// =========================================================================
// 5. ADAPTER WEB WORKER DLA OPEN-SOURCE STOCKFISH (PROTOKÓŁ UCI)
// =========================================================================
const StockfishEngine = (() => {
  const resultCache = new Map();
  const lastEvalByFen = new Map();
  const availableOptions = new Set();

  let worker = null;
  let initPromise = null;
  let isReady = false;
  let lastError = null;

  let activeInitResolve = null;
  let activeInitReject = null;
  let uciOkReceived = false;

  let queueChain = Promise.resolve();
  let activeJob = null;

  function setCache(map, key, val) {
    if (map.has(key)) map.delete(key);
    map.set(key, val);
    while (map.size > STOCKFISH_CONFIG.maxCacheEntries) {
      const oldest = map.keys().next().value;
      map.delete(oldest);
    }
  }

  function send(cmd) {
    if (!worker) throw new Error("Stockfish worker nie jest uruchomiony.");
    worker.postMessage(cmd);
  }

  function setOptionIfSupported(name, value) {
    if (availableOptions.size === 0 || availableOptions.has(name.toLowerCase())) {
      send(`setoption name ${name} value ${value}`);
    }
  }

  function parseInfoLine(line, job) {
    if (line.includes(" string ")) return;
    const mDepth = /\bdepth (\d+)/.exec(line);
    if (!mDepth) return;
    const depth = parseInt(mDepth[1], 10);

    const mMp = /\bmultipv (\d+)/.exec(line);
    const mpIdx = mMp ? parseInt(mMp[1], 10) : 1;

    const mScore = /\bscore (cp|mate) (-?\d+)/.exec(line);
    const mNodes = /\bnodes (\d+)/.exec(line);
    const mNps = /\bnps (\d+)/.exec(line);
    const mHash = /\bhashfull (\d+)/.exec(line);
    const mPv = /\bpv (.+)$/.exec(line);

    const isBound = /\b(upperbound|lowerbound)\b/.test(line);
    const prev = job.lines.get(mpIdx);

    if (prev && prev.depth > depth) return;
    if (prev && prev.depth === depth && !prev.isBound && isBound) return;

    const nodes = mNodes ? parseInt(mNodes[1], 10) : (prev ? prev.nodes : job.nodes);
    const nps = mNps ? parseInt(mNps[1], 10) : (prev ? prev.nps : job.nps);
    const hashfull = mHash ? parseInt(mHash[1], 10) : (prev ? prev.hashfull : job.hashfull);

    job.nodes = Math.max(job.nodes, nodes);
    job.nps = nps;
    job.hashfull = hashfull;

    if (!mScore) return;
    const scoreType = mScore[1];
    const scoreValue = parseInt(mScore[2], 10);
    const pvUci = mPv ? mPv[1].trim().split(/\s+/).filter(Boolean) : (prev ? prev.pvUci : []);

    job.lines.set(mpIdx, {
      depth,
      scoreType,
      scoreValue,
      scoreSide: uciScoreToSideCp(scoreType, scoreValue, job.inCheck),
      isBound,
      nodes,
      nps,
      hashfull,
      pvUci
    });
  }

  function handleMessage(raw) {
    const text = typeof raw === "string" ? raw : (raw && typeof raw.data === "string" ? raw.data : "");
    const lines = text.split(/\r?\n/);

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      if (line.startsWith("option name ")) {
        const mOpt = /^option name (.+?) type /.exec(line);
        if (mOpt) availableOptions.add(mOpt[1].trim().toLowerCase());
        continue;
      }

      if (line === "uciok") {
        uciOkReceived = true;
        setOptionIfSupported("Hash", STOCKFISH_CONFIG.hashMb);
        if (availableOptions.has("threads")) {
          send(`setoption name Threads value ${STOCKFISH_CONFIG.threads}`);
        }
        setOptionIfSupported("MultiPV", STOCKFISH_CONFIG.multiPv);
        send("isready");
        continue;
      }

      if (line === "readyok") {
        isReady = true;
        if (activeInitResolve) {
          const done = activeInitResolve;
          activeInitResolve = null;
          activeInitReject = null;
          done();
        }
        continue;
      }

      if (!activeJob) continue;

      if (line.startsWith("info ")) {
        parseInfoLine(line, activeJob);
        continue;
      }

      if (line.startsWith("bestmove ")) {
        const bestUci = line.split(/\s+/)[1] || null;
        const job = activeJob;
        activeJob = null;
        clearTimeout(job.stopTimer);
        clearTimeout(job.hardTimer);
        job.resolve({
          bestUci,
          lines: job.lines,
          nodes: job.nodes,
          nps: job.nps,
          hashfull: job.hashfull,
          elapsedMs: Math.max(1, Math.round(performance.now() - job.startTime))
        });
      }
    }
  }

  function init(workerUrl = STOCKFISH_CONFIG.workerPath) {
    if (isReady && worker) return Promise.resolve();
    if (initPromise) return initPromise;

    initPromise = new Promise((resolve, reject) => {
      availableOptions.clear();
      try {
        worker = new Worker(workerUrl);
      } catch (err) {
        lastError = err;
        initPromise = null;
        reject(new Error(`Nie udało się uruchomić workera Stockfish (${workerUrl}): ${err.message}`));
        return;
      }

      activeInitReject = reject;
      uciOkReceived = false;

      const initTimeout = setTimeout(() => {
        if (!isReady) {
          const msg = uciOkReceived
            ? "Stockfish nie odpowiedział 'readyok' w wyznaczonym czasie."
            : `Stockfish nie odpowiedział 'uciok' (${workerUrl}). Sprawdź pliki stockfish-19-lite-single.js oraz stockfish-19-lite-single.wasm w vendor/ oraz upewnij się, że strona działa przez HTTP/HTTPS.`;
          lastError = new Error(msg);
          terminate();
          reject(lastError);
        }
      }, STOCKFISH_CONFIG.initTimeoutMs);

      activeInitResolve = () => {
        clearTimeout(initTimeout);
        resolve();
      };

      worker.onmessage = handleMessage;
      worker.onerror = (ev) => {
        clearTimeout(initTimeout);
        const msg = ev && ev.message ? ev.message : "błąd ładowania workera Stockfish";
        lastError = new Error(msg);
        if (activeJob) {
          const job = activeJob;
          activeJob = null;
          clearTimeout(job.stopTimer);
          clearTimeout(job.hardTimer);
          job.reject(lastError);
        }
        if (activeInitReject) {
          const rej = activeInitReject;
          activeInitResolve = null;
          activeInitReject = null;
          initPromise = null;
          isReady = false;
          if (worker) {
            worker.terminate();
            worker = null;
          }
          rej(lastError);
        }
      };

      send("uci");
    });

    return initPromise;
  }

  function newGame() {
    clearCache();
    if (worker && isReady && !activeJob) {
      try { send("ucinewgame"); send("isready"); } catch (_) {}
    }
  }

  function stop() {
    searchAborted = true;
    if (worker && activeJob) {
      try { send("stop"); } catch (_) {}
    }
  }

  function terminate() {
    if (activeJob) {
      const job = activeJob;
      activeJob = null;
      clearTimeout(job.stopTimer);
      clearTimeout(job.hardTimer);
      job.reject(new Error("Silnik Stockfish został zatrzymany."));
    }
    if (worker) {
      worker.terminate();
      worker = null;
    }
    isReady = false;
    initPromise = null;
    activeInitResolve = null;
    activeInitReject = null;
    availableOptions.clear();
  }

  function clearCache() {
    resultCache.clear();
    lastEvalByFen.clear();
  }

  function buildResult(pos, legal, raw, fen) {
    const pv1 = raw.lines.get(1) || null;
    const pv2 = raw.lines.get(2) || null;

    let pvUciList = pv1 && pv1.pvUci ? pv1.pvUci.slice(0, 12) : [];
    if (raw.bestUci && raw.bestUci !== "(none)" && pvUciList[0] !== raw.bestUci) {
      pvUciList = [raw.bestUci, ...pvUciList.filter(u => u !== raw.bestUci)].slice(0, 12);
    }

    const pvMoves = [];
    const pvSans = [];
    const sim = pos.clone();
    for (let i = 0; i < pvUciList.length; i++) {
      const lMoves = sim.generateLegalMoves(false);
      const match = parseUciMove(pvUciList[i], lMoves);
      if (!match) break;
      pvSans.push(sim.moveToSan(match, lMoves));
      pvMoves.push(match);
      sim.makeMove(match);
    }

    if (pvMoves.length === 0) {
      const fallback = parseUciMove(raw.bestUci, legal) || legal[0];
      pvMoves.push(fallback);
      pvSans.push(pos.moveToSan(fallback, legal));
    }

    const scoreSide = pv1 ? pv1.scoreSide : 0;
    const scoreWhite = pos.turn === WHITE ? scoreSide : -scoreSide;

    let mateIn = null;
    if (pv1 && pv1.scoreType === "mate") {
      mateIn = pv1.scoreValue === 0 ? 0 : (pos.turn === WHITE ? pv1.scoreValue : -pv1.scoreValue);
    } else if (Math.abs(scoreWhite) > MATE_SCORE - 100) {
      const plies = Math.max(1, MATE_SCORE - Math.abs(scoreWhite));
      mateIn = (scoreWhite > 0 ? 1 : -1) * Math.ceil(plies / 2);
    }

    const sameDepthPv2 = pv1 && pv2 && Math.abs(pv1.depth - pv2.depth) <= 1;
    const onlyMoveGap = (legal.length > 1 && sameDepthPv2)
      ? Math.max(0, pv1.scoreSide - pv2.scoreSide)
      : 0;

    const result = {
      scoreSide,
      scoreWhite,
      mateIn,
      bestMove: pvMoves[0],
      bestSan: pvSans[0],
      pvMoves,
      pvSans,
      onlyMoveGap,
      depth: pv1 ? pv1.depth : 1,
      nodes: raw.nodes || pvMoves.length,
      nps: raw.nps || 0,
      ttHits: raw.hashfull || 0, // promile zapełnienia tablicy Hash Stockfisha (0–1000)
      elapsedMs: raw.elapsedMs,
      engine: "Stockfish 19 Lite Single UCI"
    };

    setCache(lastEvalByFen, fen, result);
    return result;
  }

  function searchAsync(pos, maxDepth = 4, timeBudgetMs = 2600, opts = {}) {
    const work = pos.clone();
    const legal = work.generateLegalMoves(false);
    if (legal.length === 0) {
      const inChk = work.inCheck(work.turn);
      const scoreSide = inChk ? -MATE_SCORE : 0;
      const scoreWhite = work.turn === WHITE ? scoreSide : -scoreSide;
      return Promise.resolve({
        scoreSide,
        scoreWhite,
        mateIn: inChk ? 0 : null,
        bestMove: null,
        bestSan: null,
        pvMoves: [],
        pvSans: [],
        onlyMoveGap: 0,
        depth: 0,
        nodes: 1,
        nps: 0,
        ttHits: 0,
        elapsedMs: 1,
        engine: "Stockfish 19 Lite Single UCI"
      });
    }

    const fen = positionToFen(work);
    const effectiveDepth = Math.max(
      1,
      Math.min(STOCKFISH_CONFIG.maxDepthCap, maxDepth + (opts.useRawDepth ? 0 : STOCKFISH_CONFIG.depthOffset))
    );
    const budgetMs = Math.max(STOCKFISH_CONFIG.minMoveTimeMs, timeBudgetMs);
    const cacheKey = `${fen}|d${effectiveDepth}`;

    if (!opts.skipCache && resultCache.has(cacheKey)) {
      return Promise.resolve(resultCache.get(cacheKey));
    }

    const run = async () => {
      await init(opts.workerUrl);

      if (!opts.skipCache && resultCache.has(cacheKey)) {
        return resultCache.get(cacheKey);
      }

      searchAborted = false;
      searchDeadline = performance.now() + budgetMs;

      const raw = await new Promise((resolve, reject) => {
        const job = {
          inCheck: work.inCheck(work.turn),
          lines: new Map(),
          nodes: 0,
          nps: 0,
          hashfull: 0,
          startTime: performance.now(),
          stopTimer: null,
          hardTimer: null,
          resolve,
          reject
        };
        activeJob = job;

        job.stopTimer = setTimeout(() => {
          if (activeJob === job) {
            try { send("stop"); } catch (_) {}
          }
        }, budgetMs + 800);

        job.hardTimer = setTimeout(() => {
          if (activeJob === job) {
            activeJob = null;
            reject(new Error("Przekroczono limit czasu odpowiedzi silnika Stockfish."));
          }
        }, budgetMs + 5000);

        try {
          send(`position fen ${fen}`);
          send(`go depth ${effectiveDepth} movetime ${budgetMs}`);
        } catch (err) {
          activeJob = null;
          clearTimeout(job.stopTimer);
          clearTimeout(job.hardTimer);
          reject(err);
        }
      });

      const result = buildResult(work, legal, raw, fen);
      setCache(resultCache, cacheKey, result);
      return result;
    };

    // Kolejka FIFO, aby równoległe wywołania nie mieszały komunikatów UCI
    const next = queueChain.then(run, run);
    queueChain = next.then(() => undefined, () => undefined);
    return next;
  }

  function getCachedByPos(pos, depthKey = null) {
    const fen = positionToFen(pos);
    if (depthKey !== null && resultCache.has(`${fen}|d${depthKey}`)) {
      return resultCache.get(`${fen}|d${depthKey}`);
    }
    return lastEvalByFen.get(fen) || null;
  }

  return {
    init,
    prewarm: init,
    newGame,
    stop,
    terminate,
    clearCache,
    searchAsync,
    getCachedByPos,
    get ready() { return isReady; },
    get lastError() { return lastError; },
    cache: resultCache
  };
})();

const tt = StockfishEngine.cache;

// =========================================================================
// 6. API SILNIKA (ASYNC + NAKŁADKI ZGODNOŚCI OPARTE O CACHE STOCKFISHA)
// =========================================================================
async function searchPositionAsync(pos, maxDepth = 4, timeBudgetMs = 2600, opts = {}) {
  return StockfishEngine.searchAsync(pos, maxDepth, timeBudgetMs, opts);
}

async function evaluateAsync(pos, depth = 8, timeBudgetMs = 350) {
  const res = await StockfishEngine.searchAsync(pos, depth, timeBudgetMs, { useRawDepth: true });
  return res.scoreSide;
}

async function quiescenceAsync(pos, timeBudgetMs = 220) {
  const res = await StockfishEngine.searchAsync(pos, 6, timeBudgetMs, { useRawDepth: true });
  return res.scoreSide;
}

// Synchroniczne nakładki zgodności — zwracają wyłącznie gotowy wynik z cache
function searchPosition(pos, maxDepth = 4, _timeBudgetMs = 2600) {
  const cached = StockfishEngine.getCachedByPos(pos, maxDepth + STOCKFISH_CONFIG.depthOffset)
    || StockfishEngine.getCachedByPos(pos);
  if (cached) return cached;
  throw new Error("Stockfish działa asynchronicznie — zmień wywołanie na `await searchPositionAsync(...)`.");
}

function evaluate(pos) {
  const cached = StockfishEngine.getCachedByPos(pos);
  if (cached) return cached.scoreSide;
  throw new Error("Stockfish działa asynchronicznie — zmień wywołanie na `await evaluateAsync(...)`.");
}

function quiescence(pos) {
  const cached = StockfishEngine.getCachedByPos(pos);
  if (cached) return cached.scoreSide;
  throw new Error("Stockfish działa asynchronicznie — zmień wywołanie na `await quiescenceAsync(...)`.");
}

// =========================================================================
// 7. FORMATOWANIE OCENY, PASEK PRZEWAGI I PRAWDOPODOBIEŃSTWO WYGRANEJ
// =========================================================================
function formatEval(cpWhite, mateIn = null) {
  if (mateIn !== null && mateIn !== undefined) {
    if (mateIn === 0) return cpWhite >= 0 ? "#+" : "#-";
    return (mateIn > 0 ? "+M" : "-M") + Math.abs(mateIn);
  }
  if (Math.abs(cpWhite) > MATE_SCORE - 100) {
    const plies = Math.max(1, MATE_SCORE - Math.abs(cpWhite));
    return (cpWhite > 0 ? "+M" : "-M") + Math.ceil(plies / 2);
  }
  const val = cpWhite / 100;
  const sign = val > 0.05 ? "+" : "";
  return sign + val.toFixed(1);
}

function evalToWhitePct(cpWhite, mateIn = null) {
  if (mateIn !== null && mateIn !== undefined) {
    if (mateIn === 0) return cpWhite >= 0 ? 98 : 2;
    return mateIn > 0 ? 98 : 2;
  }
  if (Math.abs(cpWhite) > MATE_SCORE - 100) return cpWhite > 0 ? 98 : 2;
  const clamped = Math.max(-1000, Math.min(1000, cpWhite));
  const pct = 50 + 50 * (2 / (1 + Math.exp(-0.004 * clamped)) - 1);
  return Math.max(4, Math.min(96, pct));
}

function cpToWinProbWhite(cpWhite) {
  if (cpWhite > MATE_SCORE - 100) return 100;
  if (cpWhite < -MATE_SCORE + 100) return 0;
  const clamped = Math.max(-1800, Math.min(1800, cpWhite));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}
