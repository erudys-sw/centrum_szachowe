// =========================================================================
// 5. MODUŁ TRENERA OTWARĆ (#trainerView)
// =========================================================================
const TrainerApp = (() => {
  "use strict";

  const STORAGE_KEY = "chess_hub_trainer_v1";
  const DIFF_META = {
    1: { label: "🟢 Początkujący", cls: "diff-1", grp: "dg-1" },
    2: { label: "🟡 Średniozaaw.", cls: "diff-2", grp: "dg-2" },
    3: { label: "🔴 Zaawansowany", cls: "diff-3", grp: "dg-3" }
  };
  const CATEGORIES = ["Wszystkie", "⭐ Ulubione", "✓ Opanowane", "1. e4 e5", "1. e4 inne", "1. d4 d5", "1. d4 indyjskie", "Skrzydłowe", "Pułapki"];

  const el = id => document.getElementById(id);

  function plPlural(n, one, few, many) {
    const abs = Math.abs(n);
    const mod10 = abs % 10;
    const mod100 = abs % 100;
    if (abs === 1) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
    return many;
  }

  function sanitizeMastered(raw) {
    const out = {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
    for (const [k, v] of Object.entries(raw)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) out[k] = Math.floor(n);
    }
    return out;
  }

  function getMoveSound(posAfter, mv) {
    if (posAfter && posAfter.inCheck(posAfter.turn)) return "check";
    return mv && mv.cap ? "capture" : "move";
  }

  const saved = (() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (_) { return {}; }
  })();

  const initStreak = typeof saved.streak === "number" && Number.isFinite(saved.streak)
    ? Math.max(0, Math.floor(saved.streak))
    : 0;
  const initBestStreak = typeof saved.bestStreak === "number" && Number.isFinite(saved.bestStreak)
    ? Math.max(initStreak, Math.floor(saved.bestStreak))
    : initStreak;

  const state = {
    mode: "train", // "train" | "study" | "explore"
    selectedId: null,
    sideMode: "auto", // "auto" | "0" | "1"
    flipped: false,
    soundEnabled: true,

    // Postęp
    mastered: sanitizeMastered(saved.mastered),
    favorites: new Set(Array.isArray(saved.favorites) ? saved.favorites.filter(x => typeof x === "string") : []),
    streak: initStreak,
    bestStreak: initBestStreak,
    lastMasteredId: typeof saved.lastMasteredId === "string" ? saved.lastMasteredId : null,

    // Stan planszy w aktywnej sesji
    pos: new Position(),
    historyPos: [new Position()],
    historyMoves: [], // [{ move, san }]
    step: 0,
    errorsInLine: 0,
    hintLevel: 0, // 0 = brak, 1 = podświetl bierkę, 2 = strzałka
    selectedSq: -1,
    wrongSq: -1,
    correctSq: -1,
    botTimer: null,
    pendingPromo: null, // { from, to, moves: [...] }
    feedback: { type: "normal", text: "Wykonaj pierwszy ruch z pamięci.", actions: [] },

    // Filtry biblioteki
    searchQuery: "",
    activeCat: "Wszystkie",
    collapsedDiffs: new Set(),
    groupVariants: true,
    nextOrderMode: saved.nextOrderMode === "family" ? "family" : "wide", // "wide" | "family"
    expandedFamilyKey: null,
    expandedExploreFamily: null,
    variantBrowsePath: [],

    // Filtr poziomu zaawansowania w Odkrywaczu (0 = wszystkie, 1/2/3 = poziom)
    exploreDiff: 0,

    // Drag & drop
    drag: null
  };

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        mastered: state.mastered,
        favorites: Array.from(state.favorites),
        streak: state.streak,
        bestStreak: state.bestStreak,
        lastMasteredId: state.lastMasteredId,
        nextOrderMode: state.nextOrderMode
      }));
    } catch (_) {}
    if (typeof AppRouter !== "undefined" && AppRouter.refreshDashboards) {
      AppRouter.refreshDashboards();
    }
  }

  // --- HIERARCHIA WARIANTÓW (OKRUSZKI / DRILL-DOWN) ---
  let _hierarchyCache = {
    count: -1,
    firstId: "",
    lastId: "",
    rootLines: new Map(),
    rootTrees: new Map()
  };

  function slugSimple(text) {
    return String(text || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "other";
  }

  function getOpeningPathSegments(op) {
    const full = String((op && op.name) || "").trim();
    if (!full) return ["Inne"];
    const colonIdx = full.indexOf(":");
    if (colonIdx < 0) return [full];
    const root = full.slice(0, colonIdx).trim() || "Inne";
    const rest = full.slice(colonIdx + 1).trim();
    if (!rest) return [root];

    const parts = [];
    let buf = "";
    let parenDepth = 0;
    for (let i = 0; i < rest.length; i++) {
      const ch = rest[i];
      if (ch === "(") parenDepth++;
      else if (ch === ")" && parenDepth > 0) parenDepth--;
      if ((ch === "," || ch === ":") && parenDepth === 0) {
        const trimmed = buf.trim();
        if (trimmed) parts.push(trimmed);
        buf = "";
      } else {
        buf += ch;
      }
    }
    const last = buf.trim();
    if (last) parts.push(last);
    return parts.length ? [root, ...parts] : [root];
  }

  function getRootName(op) {
    return getOpeningPathSegments(op)[0];
  }

  function getRootKey(op) {
    return `root:${slugSimple(getRootName(op))}`;
  }

  function ensureHierarchyCache() {
    const all = OpeningBook.getAll();
    const firstId = all.length ? all[0].id : "";
    const lastId = all.length ? all[all.length - 1].id : "";
    if (
      _hierarchyCache.count === all.length &&
      _hierarchyCache.firstId === firstId &&
      _hierarchyCache.lastId === lastId
    ) {
      return _hierarchyCache;
    }
    const rootLines = new Map();
    for (let i = 0; i < all.length; i++) {
      const op = all[i];
      const key = getRootKey(op);
      if (!rootLines.has(key)) rootLines.set(key, []);
      rootLines.get(key).push(op);
    }
    _hierarchyCache = {
      count: all.length,
      firstId,
      lastId,
      rootLines,
      rootTrees: new Map()
    };
    return _hierarchyCache;
  }

  function createTreeNode(label, path) {
    return { label, path, directLines: [], children: new Map(), totalLines: 0 };
  }

  function finalizeTreeNode(node) {
    node.directLines.sort((a, b) =>
      (a.diff || 1) - (b.diff || 1) ||
      a.length - b.length ||
      (a.eco || "").localeCompare(b.eco || "")
    );
    node.totalLines = node.directLines.length;
    for (const child of node.children.values()) {
      finalizeTreeNode(child);
      node.totalLines += child.totalLines;
    }
  }

  function buildFamilyTree(lines, rootLabelOverride = null) {
    const rootLabel = rootLabelOverride || (lines.length ? getRootName(lines[0]) : "Otwarcie");
    const root = createTreeNode(rootLabel, [rootLabel]);
    for (let i = 0; i < lines.length; i++) {
      const op = lines[i];
      const segs = getOpeningPathSegments(op);
      let node = root;
      for (let d = 1; d < segs.length; d++) {
        const seg = segs[d];
        const segKey = seg.toLowerCase();
        if (!node.children.has(segKey)) {
          node.children.set(segKey, createTreeNode(seg, [...node.path, seg]));
        }
        node = node.children.get(segKey);
      }
      node.directLines.push(op);
    }
    finalizeTreeNode(root);
    return root;
  }

  function getRootTree(rootKey) {
    const cache = ensureHierarchyCache();
    if (!cache.rootTrees.has(rootKey)) {
      const lines = cache.rootLines.get(rootKey) || [];
      if (!lines.length) return null;
      cache.rootTrees.set(rootKey, buildFamilyTree(lines));
    }
    return cache.rootTrees.get(rootKey);
  }

  function resolveTreeNode(rootNode, path) {
    if (!rootNode || !Array.isArray(path) || path.length <= 1) return rootNode;
    if (String(path[0]).toLowerCase() !== rootNode.label.toLowerCase()) return rootNode;
    let node = rootNode;
    for (let i = 1; i < path.length; i++) {
      const next = node.children.get(String(path[i]).toLowerCase());
      if (!next) break;
      node = next;
    }
    return node;
  }

  function getDefaultBrowsePath(op) {
    const parts = getOpeningPathSegments(op);
    if (parts.length <= 1) return parts;
    const tree = getRootTree(getRootKey(op));
    const exactNode = resolveTreeNode(tree, parts);
    if (exactNode && (exactNode.children.size > 0 || exactNode.directLines.length > 1)) {
      return parts.slice();
    }
    return parts.slice(0, -1);
  }

  function nodeHasLine(node, id) {
    if (!node || !id) return false;
    for (let i = 0; i < node.directLines.length; i++) {
      if (node.directLines[i].id === id) return true;
    }
    for (const child of node.children.values()) {
      if (nodeHasLine(child, id)) return true;
    }
    return false;
  }

  function countNodeMastered(node) {
    let cnt = 0;
    for (let i = 0; i < node.directLines.length; i++) {
      if (state.mastered[node.directLines[i].id]) cnt++;
    }
    for (const child of node.children.values()) {
      cnt += countNodeMastered(child);
    }
    return cnt;
  }

  function getNodeMinDiff(node) {
    let min = 3;
    for (let i = 0; i < node.directLines.length; i++) {
      const d = node.directLines[i].diff || 1;
      if (d < min) min = d;
    }
    for (const child of node.children.values()) {
      const cd = getNodeMinDiff(child);
      if (cd < min) min = cd;
    }
    return min;
  }
  
  function collectNodeDiffs(node, out = new Set()) {
    for (let i = 0; i < node.directLines.length; i++) {
      out.add(node.directLines[i].diff || 1);
    }
    for (const child of node.children.values()) {
      collectNodeDiffs(child, out);
    }
    return out;
  }

  function renderDiffDotsHtml(diffs, extraCls = "") {
    const ordered = [1, 2, 3].filter(d => diffs.includes(d));
    if (!ordered.length) return "";
    const dots = ordered
      .map(d => `<span class="exp-diff-dot exp-diff-dot-${d}" title="${DIFF_META[d].label}"></span>`)
      .join("");
    const cls = extraCls ? `exp-diff-dots ${extraCls}` : "exp-diff-dots";
    return `<span class="${cls}">${dots}</span>`;
  }
  function formatPlyMove(plyIdx, san) {
    const moveNum = (plyIdx >> 1) + 1;
    return plyIdx % 2 === 0 ? `${moveNum}.${san}` : `${moveNum}…${san}`;
  }

  function formatMovePreview(op, maxPlies = 8) {
    return op.moves
      .slice(0, maxPlies)
      .map((m, i) => (i % 2 === 0 ? `${(i >> 1) + 1}.${m}` : m))
      .join(" ") + (op.length > maxPlies ? "…" : "");
  }

  function formatDirectLineLabels(lines, isRoot = false) {
    const labels = new Map();
    if (!lines.length) return labels;
    if (lines.length === 1) {
      const op = lines[0];
      labels.set(op.id, isRoot ? `Główna (${op.eco})` : `Główna · ${op.eco}`);
      return labels;
    }

    const draft = lines.map(op => {
      const last = op.length > 0 ? formatPlyMove(op.length - 1, op.moves[op.length - 1]) : `${op.length}p`;
      return { op, label: `${op.eco} · ${last}` };
    });

    const freq = new Map();
    for (const d of draft) freq.set(d.label, (freq.get(d.label) || 0) + 1);

    const finalFreq = new Map();
    for (const d of draft) {
      let lbl = d.label;
      if ((freq.get(lbl) || 0) > 1) {
        const peers = draft.filter(x => x.label === d.label && x.op.id !== d.op.id).map(x => x.op);
        let diffLabel = "";
        for (let p = 0; p < d.op.length; p++) {
          const tok = d.op.moves[p];
          if (peers.some(peer => peer.moves[p] !== tok)) {
            diffLabel = formatPlyMove(p, tok);
            break;
          }
        }
        lbl = diffLabel ? `${lbl} (${diffLabel})` : `${lbl} · ${d.op.length}p`;
      }
      const seen = finalFreq.get(lbl) || 0;
      finalFreq.set(lbl, seen + 1);
      labels.set(d.op.id, seen > 0 ? `${lbl} #${seen + 1}` : lbl);
    }
    return labels;
  }

function renderBreadcrumbSelectorHtml(tree, browsePath, activeId, compact = false) {
    const node = resolveTreeNode(tree, browsePath);
    if (!node) return "";
    const canGoUp = node.path.length > 1;
    const parentPathJson = canGoUp ? SharedUtils.escapeHtml(JSON.stringify(node.path.slice(0, -1))) : "";

    const crumbsHtml = node.path.map((seg, idx) => {
      const isLast = idx === node.path.length - 1;
      const crumbPath = node.path.slice(0, idx + 1);
      if (isLast) {
        return `<span class="vc-crumb current">${SharedUtils.escapeHtml(seg)}</span>`;
      }
      return `<button type="button" class="vc-crumb" data-drill-path="${SharedUtils.escapeHtml(JSON.stringify(crumbPath))}" title="Wróć do: ${SharedUtils.escapeHtml(seg)}">${SharedUtils.escapeHtml(seg)}</button><span class="vc-sep" aria-hidden="true">›</span>`;
    }).join("");

    const directLabels = formatDirectLineLabels(node.directLines, node.path.length === 1);
    const directHtml = node.directLines.map(op => {
      const isAct = op.id === activeId;
      const isMast = !!state.mastered[op.id];
      const lbl = directLabels.get(op.id) || op.eco;
      const dotsHtml = renderDiffDotsHtml([op.diff || 1], "vp-diff-dots");
      const title = `${op.eco} • ${op.name} • ${formatMovePreview(op, 12)} (${op.length} półr.)`;
      return `
        <button type="button" class="variant-pill is-direct ${isAct ? "active" : ""}" data-pick-op="${SharedUtils.escapeHtml(op.id)}" title="${SharedUtils.escapeHtml(title)}">
          <span>${SharedUtils.escapeHtml(lbl)}</span>
          ${dotsHtml}
          ${isMast ? `<span class="vp-check">✓</span>` : ""}
        </button>
      `;
    }).join("");

    const childrenSorted = Array.from(node.children.values()).sort((a, b) =>
      (getNodeMinDiff(a) - getNodeMinDiff(b)) || a.label.localeCompare(b.label, "pl")
    );

    const childrenHtml = childrenSorted.map(child => {
      const isLeaf = child.children.size === 0 && child.directLines.length === 1;
      if (isLeaf) {
        const leafOp = child.directLines[0];
        const isAct = leafOp.id === activeId;
        const isMast = !!state.mastered[leafOp.id];
        const dotsHtml = renderDiffDotsHtml([leafOp.diff || 1], "vp-diff-dots");
        const title = `${leafOp.eco} • ${leafOp.name} • ${formatMovePreview(leafOp, 12)} (${leafOp.length} półr.)`;
        return `
          <button type="button" class="variant-pill ${isAct ? "active" : ""}" data-pick-op="${SharedUtils.escapeHtml(leafOp.id)}" title="${SharedUtils.escapeHtml(title)}">
            <span>${SharedUtils.escapeHtml(child.label)}</span>
            ${dotsHtml}
            ${isMast ? `<span class="vp-check">✓</span>` : ""}
          </button>
        `;
      }
      const hasActive = nodeHasLine(child, activeId);
      const mastCnt = countNodeMastered(child);
      const allMast = mastCnt > 0 && mastCnt === child.totalLines;
      const dotsHtml = renderDiffDotsHtml(Array.from(collectNodeDiffs(child)), "vp-diff-dots");
      const title = `Otwórz podwarianty: ${child.path.join(" › ")} (${child.totalLines} ${plPlural(child.totalLines, "linia", "linie", "linii")})`;
      return `
        <button type="button" class="variant-pill is-branch ${hasActive ? "has-active" : ""}" data-drill-path="${SharedUtils.escapeHtml(JSON.stringify(child.path))}" title="${SharedUtils.escapeHtml(title)}">
          <span>${SharedUtils.escapeHtml(child.label)}</span>
          ${dotsHtml}
          ${allMast ? `<span class="vp-check">✓</span>` : ""}
          <span class="vp-branch-cnt">${child.totalLines} ▸</span>
        </button>
      `;
    }).join("");

    return `
      <div class="variant-selector-label">
        <div class="vc-bar">
          ${canGoUp ? `<button type="button" class="vc-back-btn" data-drill-path="${parentPathJson}" title="Poziom wyżej">←</button>` : ""}
          <div class="vc-crumbs">${crumbsHtml}</div>
        </div>
        <span class="variants-count-tag">${node.totalLines} ${plPlural(node.totalLines, "linia", "linie", "linii")}</span>
      </div>
      <div class="variant-pills ${compact ? "is-compact" : ""}">
        ${directHtml}${childrenHtml}
      </div>
    `;
  }

  function getActiveOpening() {
    return OpeningBook.getById(state.selectedId) || OpeningBook.getAll()[0] || null;
  }

  function getUserSide() {
    if (state.sideMode === "0") return WHITE;
    if (state.sideMode === "1") return BLACK;
    const op = getActiveOpening();
    return op ? op.side : WHITE;
  }

  function clearBotTimer() {
    if (state.botTimer) {
      clearTimeout(state.botTimer);
      state.botTimer = null;
    }
  }

  function closePromoOverlay() {
    state.pendingPromo = null;
    const ov = el("tr-promoOverlay");
    if (ov) ov.classList.remove("open");
  }

  function resetExploreBoard(resetFlip = false) {
    clearBotTimer();
    closePromoOverlay();
    state.pos = new Position();
    state.historyPos = [state.pos.clone()];
    state.historyMoves = [];
    state.step = 0;
    state.selectedSq = -1;
    state.wrongSq = -1;
    state.correctSq = -1;
    state.hintLevel = 0;
    state.expandedExploreFamily = null;
    if (resetFlip) state.flipped = false;
    state.feedback = {
      type: "normal",
      text: "Odkrywacz: zagraj dowolne ruchy na szachownicy lub kliknij kontynuację z listy po prawej.",
      actions: []
    };
  }

  function getFilteredOpenings() {
    const q = state.searchQuery.trim().toLowerCase();
    return OpeningBook.getAll().filter(op => {
      if (state.activeCat === "⭐ Ulubione" && !state.favorites.has(op.id)) return false;
      if (state.activeCat === "✓ Opanowane" && !state.mastered[op.id]) return false;
      if (!["Wszystkie", "⭐ Ulubione", "✓ Opanowane"].includes(state.activeCat) && op.category !== state.activeCat) return false;
      if (q) {
        const hay = `${op.name} ${op.eco} ${op.category} ${op.desc || ""} ${op.moves.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function loadOpening(openingId, modeOverride = null, autoToast = false) {
    clearBotTimer();
    closePromoOverlay();
    const op = OpeningBook.getById(openingId) || OpeningBook.getAll()[0];
    if (!op) return;
    state.selectedId = op.id;
    state.variantBrowsePath = getDefaultBrowsePath(op);
    if (modeOverride) state.mode = modeOverride;
    state.pos = new Position();
    state.historyPos = [state.pos.clone()];
    state.historyMoves = [];
    state.step = 0;
    state.errorsInLine = 0;
    state.hintLevel = 0;
    state.selectedSq = -1;
    state.wrongSq = -1;
    state.correctSq = -1;
    state.expandedExploreFamily = null;

    const userSide = getUserSide();
    state.flipped = (state.mode !== "explore" && userSide === BLACK);

    if (state.mode === "train") {
      state.feedback = {
        type: "normal",
        text: userSide === WHITE
          ? `Twój ruch Białymi! Zagraj pierwszy ruch linii „${op.name}”.`
          : `Ćwiczysz Czarnymi. Trener zaraz otworzy partię...`,
        actions: []
      };
      renderAll();
      if (userSide === BLACK) scheduleBotReply();
    } else if (state.mode === "study") {
      state.feedback = {
        type: "study",
        text: `Tryb Nauki: klikaj „>” lub wykonuj podświetlone ruchy, aby poznać ideę „${op.name}”.`,
        actions: []
      };
      renderAll();
    } else {
      state.feedback = {
        type: "normal",
        text: "Odkrywacz: zagraj dowolne ruchy na szachownicy lub kliknij kontynuację z listy po prawej.",
        actions: []
      };
      renderAll();
    }

    if (autoToast) SharedUtils.showToast(`Wczytano: ${op.eco} ${op.name}`);
  }

  function setMode(newMode) {
    clearBotTimer();
    if (newMode === state.mode) {
      if (newMode === "explore") {
        resetExploreBoard(true);
        renderAll();
      } else {
        loadOpening(state.selectedId, newMode);
      }
      return;
    }
    state.mode = newMode;
    if (newMode === "explore") {
      resetExploreBoard(true);
      renderAll();
    } else {
      loadOpening(state.selectedId, newMode);
    }
  }

  function scheduleBotReply() {
    clearBotTimer();
    const op = getActiveOpening();
    if (!op || state.mode !== "train" || state.step >= op.length) return;
    const userSide = getUserSide();
    if (state.pos.turn === userSide) return;

    const scheduledOpId = op.id;
    const scheduledStep = state.step;

    state.botTimer = setTimeout(() => {
      state.botTimer = null;
      const curOp = getActiveOpening();
      if (!curOp || curOp.id !== scheduledOpId || state.mode !== "train" || state.step !== scheduledStep || state.step >= curOp.length) {
        return;
      }
      if (state.pos.turn === getUserSide()) return;

      const mv = curOp.moveObjs[state.step];
      const san = curOp.moves[state.step];
      if (!mv) return;
      state.pos.makeMove(mv);
      state.historyPos.push(state.pos.clone());
      state.historyMoves.push({ move: mv, san });
      state.step++;
      state.wrongSq = -1;
      state.correctSq = -1;
      state.hintLevel = 0;
      SharedUtils.playSound(getMoveSound(state.pos, mv), state.soundEnabled);

      if (state.step >= curOp.length) {
        finishTrainingLine();
      } else {
        const note = curOp.notes && curOp.notes[state.step - 1] ? ` (${curOp.notes[state.step - 1]})` : "";
        state.feedback = {
          type: "normal",
          text: `Trener zagrał ${san}${note}. Twoja kolej!`,
          actions: []
        };
      }
      renderAll();
    }, 360);
  }

  function resumeBotIfNeeded() {
    if (state.mode !== "train" || state.botTimer) return;
    const op = getActiveOpening();
    if (!op || state.step >= op.length) return;
    if (state.pos.turn !== getUserSide()) {
      scheduleBotReply();
    }
  }

  function finishTrainingLine() {
    const op = getActiveOpening();
    if (!op) return;
    const clean = state.errorsInLine === 0;
    if (clean) {
      const alreadyMastered = Boolean(state.mastered[op.id]);
      state.mastered[op.id] = (state.mastered[op.id] || 0) + 1;
      if (!alreadyMastered) {
        state.lastMasteredId = op.id;
        state.streak++;
        if (state.streak > state.bestStreak) state.bestStreak = state.streak;
      }
      persist();
      SharedUtils.playSound("success", state.soundEnabled);
      state.feedback = {
        type: "success",
        text: alreadyMastered
          ? `✓ Świetna powtórka! Linia „${op.name}” była już opanowana — seria bez zmian (🔥 ${state.streak}).`
          : `🎉 Brawo! Linia „${op.name}” ukończona bezbłędnie! (Seria: 🔥 ${state.streak})`,
        actions: [
          { label: "↻ Powtórz linię", cls: "btn", fn: () => loadOpening(op.id, "train") },
          { label: "➡️ Następne otwarcie", cls: "btn btn-teal", fn: pickNextOpening }
        ]
      };
    } else {
      SharedUtils.playSound("success", state.soundEnabled);
      const errWord = plPlural(state.errorsInLine, "błąd", "błędy", "błędów");
      state.feedback = {
        type: "success",
        text: `✓ Ukończono linię „${op.name}” (${state.errorsInLine} ${errWord}). Powtórz bez błędu, aby zaliczyć opanowanie!`,
        actions: [
          { label: "↻ Powtórz na czysto", cls: "btn btn-primary", fn: () => loadOpening(op.id, "train") },
          { label: "➡️ Następne otwarcie", cls: "btn btn-teal", fn: pickNextOpening }
        ]
      };
    }
  }

  function handleUserMoveAttempt(move) {
    if (!move) return;
    if (state.mode === "explore") {
      closePromoOverlay();
      const san = state.pos.moveToSan(move);
      state.pos.makeMove(move);
      state.historyPos = state.historyPos.slice(0, state.step + 1);
      state.historyMoves = state.historyMoves.slice(0, state.step);
      state.historyPos.push(state.pos.clone());
      state.historyMoves.push({ move, san });
      state.step++;
      state.selectedSq = -1;
      state.wrongSq = -1;
      state.correctSq = -1;
      state.expandedExploreFamily = null;
      SharedUtils.playSound(getMoveSound(state.pos, move), state.soundEnabled);
      renderAll();
      return;
    }

    const op = getActiveOpening();
    if (!op || state.step >= op.length) return;

    if (state.mode === "study") {
      const expected = op.moveObjs[state.step];
      if (moveKey(move) === moveKey(expected)) {
        stepStudy(state.step + 1, true);
      } else {
        SharedUtils.playSound("wrong", state.soundEnabled);
        triggerWrongFeedback(move.to, `W trybie Nauki zagraj ruch książkowy: ${op.moves[state.step]}.`);
      }
      return;
    }

    // Tryb Trening
    const userSide = getUserSide();
    if (state.pos.turn !== userSide) return;

    const expected = op.moveObjs[state.step];
    const expectedSan = op.moves[state.step];
    const playedSan = state.pos.moveToSan(move);

    if (moveKey(move) === moveKey(expected)) {
      state.pos.makeMove(move);
      state.historyPos.push(state.pos.clone());
      state.historyMoves.push({ move, san: expectedSan });
      state.step++;
      state.selectedSq = -1;
      state.wrongSq = -1;
      state.correctSq = move.to;
      state.hintLevel = 0;
      SharedUtils.playSound(getMoveSound(state.pos, move), state.soundEnabled);

      if (state.step >= op.length) {
        finishTrainingLine();
        renderAll();
      } else {
        const note = op.notes && op.notes[state.step - 1] ? ` ${op.notes[state.step - 1]}` : "";
        state.feedback = {
          type: "normal",
          text: `✓ Dobrze (${expectedSan})!${note} Trener odpowiada...`,
          actions: []
        };
        renderAll();
        scheduleBotReply();
      }
    } else {
      state.errorsInLine++;
      state.streak = 0;
      persist();
      SharedUtils.playSound("wrong", state.soundEnabled);
      triggerWrongFeedback(move.to, `✗ Ruch ${playedSan} nie należy do tej linii. Spróbuj ponownie lub użyj podpowiedzi.`);
    }
  }

  function triggerWrongFeedback(sq, text) {
    state.wrongSq = sq;
    state.selectedSq = -1;
    const wrap = el("tr-boardWrapper");
    if (wrap) {
      wrap.classList.remove("shake");
      void wrap.offsetWidth;
      wrap.classList.add("shake");
    }
    const actions = state.mode === "study"
      ? [{ label: "▶ Wykonaj ruch teorii", cls: "btn btn-primary", fn: () => stepStudy(state.step + 1, true) }]
      : [
          { label: "💡 Podpowiedź", cls: "btn btn-warn", fn: giveHint },
          { label: "👁️ Pokaż ruch", cls: "btn", fn: revealMove }
        ];
    state.feedback = {
      type: "error",
      text,
      actions
    };
    renderAll();
  }

  function giveHint() {
    const op = getActiveOpening();
    if (!op || state.step >= op.length || state.mode !== "train" || state.pos.turn !== getUserSide()) return;
    state.hintLevel = Math.min(2, state.hintLevel + 1);
    const exp = op.moveObjs[state.step];
    state.feedback = {
      type: "hint",
      text: state.hintLevel === 1
        ? `💡 Podpowiedź 1/2: porusz bierką z pola ${sqToName(exp.from)}.`
        : `💡 Podpowiedź 2/2: zagraj ${op.moves[state.step]} (${sqToName(exp.from)} → ${sqToName(exp.to)}).`,
      actions: state.hintLevel < 2 ? [{ label: "💡 Pokaż strzałkę", cls: "btn btn-warn", fn: giveHint }] : []
    };
    renderAll();
  }

  function revealMove() {
    const op = getActiveOpening();
    if (!op || state.step >= op.length || state.mode !== "train" || state.pos.turn !== getUserSide()) return;
    closePromoOverlay();
    state.errorsInLine++;
    state.streak = 0;
    persist();
    handleUserMoveAttempt(op.moveObjs[state.step]);
  }

  function stepStudy(targetStep, withSound = false) {
    const op = getActiveOpening();
    if (!op) return;
    closePromoOverlay();
    const clamped = Math.max(0, Math.min(op.length, targetStep));
    const p = new Position();
    const hPos = [p.clone()];
    const hMoves = [];
    for (let i = 0; i < clamped; i++) {
      const mv = op.moveObjs[i];
      p.makeMove(mv);
      hPos.push(p.clone());
      hMoves.push({ move: mv, san: op.moves[i] });
    }
    state.pos = p;
    state.historyPos = hPos;
    state.historyMoves = hMoves;
    state.step = clamped;
    state.selectedSq = -1;
    state.wrongSq = -1;
    state.correctSq = -1;

    if (withSound && clamped > 0) {
      const mv = op.moveObjs[clamped - 1];
      SharedUtils.playSound(getMoveSound(state.pos, mv), state.soundEnabled);
    }

    if (clamped === 0) {
      state.feedback = { type: "study", text: `Start linii „${op.name}”. Pierwszy ruch: ${op.moves[0]}.`, actions: [] };
    } else if (clamped >= op.length) {
      state.feedback = {
        type: "success",
        text: `Koniec linii „${op.name}”. Gotowy sprawdzić się w Treningu z pamięci?`,
        actions: [
          { label: "🎯 Ćwicz teraz", cls: "btn btn-primary", fn: () => loadOpening(op.id, "train") },
          { label: "➡️ Następne otwarcie", cls: "btn btn-teal", fn: pickNextOpening }
        ]
      };
    } else {
      const note = op.notes && op.notes[clamped - 1];
      const num = Math.floor((clamped - 1) / 2) + 1;
      const pref = (clamped - 1) % 2 === 0 ? `${num}. ` : `${num}... `;
      state.feedback = {
        type: "study",
        text: note ? `${pref}${op.moves[clamped - 1]} — ${note}` : `Zagrano ${pref}${op.moves[clamped - 1]}. Następny ruch teorii: ${op.moves[clamped]}.`,
        actions: []
      };
    }
    renderAll();
  }

  function stepExplore(targetStep) {
    closePromoOverlay();
    const clamped = Math.max(0, Math.min(state.historyPos.length - 1, targetStep));
    state.step = clamped;
    state.pos = state.historyPos[clamped].clone();
    state.selectedSq = -1;
    state.wrongSq = -1;
    state.correctSq = -1;
    state.expandedExploreFamily = null;
    renderAll();
  }

  function previewOpeningInExplorer(openingId) {
    const op = OpeningBook.getById(openingId);
    if (!op) return;
    closePromoOverlay();
    const p = new Position();
    const hPos = [p.clone()];
    const hMoves = [];
    for (let i = 0; i < op.moveObjs.length; i++) {
      const mv = op.moveObjs[i];
      p.makeMove(mv);
      hPos.push(p.clone());
      hMoves.push({ move: mv, san: op.moves[i] });
    }
    state.pos = p;
    state.historyPos = hPos;
    state.historyMoves = hMoves;
    state.step = hMoves.length;
    state.selectedSq = -1;
    state.wrongSq = -1;
    state.correctSq = -1;
    state.expandedExploreFamily = null;
    SharedUtils.playSound("move", state.soundEnabled);
    renderAll();
  }

  function getExplorerContinuations() {
    const raw = OpeningBook.getContinuations(state.pos.hash);
    const filtered = raw
      .map(c => {
        const lines = state.exploreDiff === 0
          ? c.lines
          : c.lines.filter(l => (l.diff || 1) === state.exploreDiff);
        return { ...c, lines };
      })
      .filter(c => c.lines.length > 0);
    filtered.sort((a, b) => b.lines.length - a.lines.length);
    return filtered;
  }

  function sortLinesByDiff(lines) {
    return [...lines].sort((a, b) => (a.diff || 1) - (b.diff || 1));
  }

  function sortFamiliesByDiff(families) {
    const famStats = (lines) => {
      let min = 3, sum = 0;
      for (const l of lines) {
        const d = l.diff || 1;
        if (d < min) min = d;
        sum += d;
      }
      return { min, avg: sum / Math.max(1, lines.length) };
    };
    return families.sort((a, b) => {
      const sa = famStats(a.lines || a);
      const sb = famStats(b.lines || b);
      return (sa.min - sb.min) || (sa.avg - sb.avg);
    });
  }

function getOrderedOpenings(sourceList) {
    if (state.nextOrderMode === "family") {
      const famMap = new Map();
      const families = [];
      for (const op of sourceList) {
        const key = getRootKey(op);
        if (!famMap.has(key)) {
          const arr = [];
          famMap.set(key, arr);
          families.push(arr);
        }
        famMap.get(key).push(op);
      }
      families.forEach(arr => arr.sort((a, b) => (a.diff || 1) - (b.diff || 1)));
      sortFamiliesByDiff(families);
      return families.flat();
    }

    const result = [];
    for (const d of [1, 2, 3]) {
      const bucket = sourceList.filter(o => (o.diff || 1) === d);
      if (!bucket.length) continue;

      const famMap = new Map();
      const families = [];
      for (const op of bucket) {
        const key = getRootKey(op);
        if (!famMap.has(key)) {
          const arr = [];
          famMap.set(key, arr);
          families.push(arr);
        }
        famMap.get(key).push(op);
      }

      let maxLen = 0;
      for (const arr of families) {
        if (arr.length > maxLen) maxLen = arr.length;
      }
      for (let r = 0; r < maxLen; r++) {
        for (const arr of families) {
          if (r < arr.length) result.push(arr[r]);
        }
      }
    }
    return result;
  }

  function pickNextOpening() {
    const orderedFiltered = getOrderedOpenings(getFilteredOpenings());
    const orderedAll = getOrderedOpenings(OpeningBook.getAll());
    const pool = orderedFiltered.length > 0 ? orderedFiltered : orderedAll;
    if (pool.length === 0) return;

    let nextOp = null;
    const idx = pool.findIndex(o => o.id === state.selectedId);
    if (idx >= 0) {
      if (pool.length > 1) {
        nextOp = pool[(idx + 1) % pool.length];
      } else if (orderedAll.length > 1) {
        const allIdx = orderedAll.findIndex(o => o.id === state.selectedId);
        nextOp = orderedAll[(allIdx >= 0 ? allIdx + 1 : 0) % orderedAll.length];
      } else {
        nextOp = pool[0];
      }
    } else {
      nextOp = pool[0];
    }

    if (!nextOp) return;
    const rootKey = getRootKey(nextOp);
    state.expandedFamilyKey = rootKey;
    loadOpening(nextOp.id, state.mode === "explore" ? "train" : state.mode, true);
    const escId = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(nextOp.id) : nextOp.id.replace(/"/g, '\\"');
    const escKey = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(rootKey) : rootKey.replace(/"/g, '\\"');
    const repList = el("tr-repertoireList");
    const targetBtn = repList?.querySelector(`[data-pick-op="${escId}"]`)
      || repList?.querySelector(`[data-toggle-family="${escKey}"]`);
    if (repList && targetBtn && repList.scrollHeight > repList.clientHeight) {
      const btnRect = targetBtn.getBoundingClientRect();
      const listRect = repList.getBoundingClientRect();
      if (btnRect.top < listRect.top) {
        repList.scrollTop -= (listRect.top - btnRect.top) + 4;
      } else if (btnRect.bottom > listRect.bottom) {
        repList.scrollTop += (btnRect.bottom - listRect.bottom) + 4;
      }
    }
  }
  
  function pickRandomOpening() {
    const list = getFilteredOpenings();
    const pool = list.length > 0 ? list : OpeningBook.getAll();
    if (pool.length === 0) return;
    const others = pool.filter(o => o.id !== state.selectedId);
    const chosen = (others.length ? others : pool)[Math.floor(Math.random() * (others.length || pool.length))];
    state.expandedFamilyKey = getRootKey(chosen);
    loadOpening(chosen.id, state.mode === "explore" ? "train" : state.mode, true);
  }

  // --- OBSŁUGA KLIKNIĘĆ I PRZECIĄGANIA NA PLANSZY TRENERA ---
  function canUserInteractBoard() {
    if (state.mode === "explore") return true;
    const op = getActiveOpening();
    if (!op || state.step >= op.length) return false;
    if (state.mode === "study") return true;
    return state.pos.turn === getUserSide();
  }

  function tryCommitSquareMove(fromSq, toSq) {
    const legal = state.pos.generateLegalMoves(false).filter(m => m.from === fromSq && m.to === toSq);
    if (legal.length === 0) return false;
    if (legal.length > 1 && legal[0].promo) {
      state.pendingPromo = { from: fromSq, to: toSq, moves: legal };
      const box = el("tr-promoChoices");
      if (!box) {
        closePromoOverlay();
        handleUserMoveAttempt(legal.find(m => m.promo === QUEEN) || legal[0]);
        return true;
      }
      box.innerHTML = "";
      [QUEEN, ROOK, BISHOP, KNIGHT].forEach(pt => {
        const mv = legal.find(m => m.promo === pt);
        if (!mv) return;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "promo-btn";
        btn.innerHTML = PIECE_SVGS[makePiece(state.pos.turn, pt)];
        btn.addEventListener("click", () => {
          closePromoOverlay();
          handleUserMoveAttempt(mv);
        });
        box.appendChild(btn);
      });
      el("tr-promoOverlay")?.classList.add("open");
      return true;
    }
    handleUserMoveAttempt(legal[0]);
    return true;
  }

  function getSquareFromPoint(clientX, clientY) {
    const board = el("tr-chessboard");
    if (!board) return -1;
    const rect = board.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return -1;
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return -1;
    const vc = Math.floor(((clientX - rect.left) / rect.width) * 8);
    const vr = Math.floor(((clientY - rect.top) / rect.height) * 8);
    if (vc < 0 || vc > 7 || vr < 0 || vr > 7) return -1;
    const r = state.flipped ? 7 - vr : vr;
    const c = state.flipped ? 7 - vc : vc;
    return (r << 3) | c;
  }

  function onBoardPointerDown(e) {
    if (e.button !== undefined && e.button !== 0) return;
    if (state.pendingPromo) return;
    if (state.mode === "train" && !state.botTimer && state.pos.turn !== getUserSide()) {
      resumeBotIfNeeded();
      return;
    }
    if (!canUserInteractBoard()) return;

    const sq = getSquareFromPoint(e.clientX, e.clientY);
    if (sq < 0) return;

    // Jeśli już mamy wybrane pole i klikamy cel ruchu
    if (state.selectedSq !== -1 && state.selectedSq !== sq) {
      if (tryCommitSquareMove(state.selectedSq, sq)) return;
    }

    const pc = state.pos.board[sq];
    if (!pc || pieceColor(pc) !== state.pos.turn) {
      state.selectedSq = -1;
      renderBoard();
      return;
    }

    state.selectedSq = sq;
    const rect = el("tr-chessboard").getBoundingClientRect();
    const sqSize = rect.width / 8;
    state.drag = {
      fromSq: sq,
      piece: pc,
      startX: e.clientX,
      startY: e.clientY,
      dragging: false,
      sqSize
    };
    renderBoard();
  }

  function onWindowPointerMove(e) {
    if (!state.drag) return;
    const dist = Math.hypot(e.clientX - state.drag.startX, e.clientY - state.drag.startY);
    const ghost = el("tr-dragGhost");
    if (!ghost) return;
    if (!state.drag.dragging && dist > 6) {
      state.drag.dragging = true;
      ghost.style.width = state.drag.sqSize + "px";
      ghost.style.height = state.drag.sqSize + "px";
      ghost.innerHTML = PIECE_SVGS[state.drag.piece] || "";
      ghost.style.display = "block";
      const originPiece = el("tr-chessboard")?.querySelector(`[data-sq="${state.drag.fromSq}"] .piece-svg`);
      if (originPiece) originPiece.classList.add("dragging-origin");
    }
    if (state.drag.dragging) {
      ghost.style.left = e.clientX + "px";
      ghost.style.top = e.clientY + "px";
    }
  }

  function onWindowPointerUp(e) {
    if (!state.drag) return;
    const d = state.drag;
    state.drag = null;
    const ghost = el("tr-dragGhost");
    if (ghost) ghost.style.display = "none";
    const board = el("tr-chessboard");
    if (board) {
      board.querySelectorAll(".dragging-origin").forEach(n => n.classList.remove("dragging-origin"));
    }

    if (d.dragging) {
      const dropSq = getSquareFromPoint(e.clientX, e.clientY);
      if (dropSq >= 0 && dropSq !== d.fromSq) {
        if (!tryCommitSquareMove(d.fromSq, dropSq)) {
          state.selectedSq = -1;
          renderBoard();
        }
      } else {
        renderBoard();
      }
    }
  }

  // --- RENDERING WIDOKU TRENERA ---
  function renderPlayerBars() {
    const op = getActiveOpening();
    const userSide = getUserSide();
    const topIsWhite = state.flipped;

    const labelFor = (color) => {
      if (state.mode === "explore") return color === WHITE ? "Białe (Odkrywacz)" : "Czarne (Odkrywacz)";
      if (state.mode === "study") return color === WHITE ? "Białe (Nauka)" : "Czarne (Nauka)";
      return color === userSide ? `Ty (${color === WHITE ? "Białe" : "Czarne"})` : `Trener (${color === WHITE ? "Białe" : "Czarne"})`;
    };

    el("tr-topName").textContent = labelFor(topIsWhite ? WHITE : BLACK);
    el("tr-bottomName").textContent = labelFor(topIsWhite ? BLACK : WHITE);
    el("tr-topAvatar").className = "player-avatar " + (topIsWhite ? "avatar-white" : "avatar-black");
    el("tr-topAvatar").textContent = topIsWhite ? "B" : "C";
    el("tr-bottomAvatar").className = "player-avatar " + (topIsWhite ? "avatar-black" : "avatar-white");
    el("tr-bottomAvatar").textContent = topIsWhite ? "C" : "B";

    const done = state.mode !== "explore" && op && state.step >= op.length;
    const setPill = (pillEl, color) => {
      pillEl.className = "status-pill";
      if (done) {
        pillEl.textContent = "✓ Koniec linii";
        pillEl.classList.add("done");
      } else if (state.pos.turn === color) {
        if (state.mode === "train" && color === userSide) {
          pillEl.textContent = "Twój ruch";
          pillEl.classList.add("turn-you");
        } else if (state.mode === "train") {
          pillEl.textContent = "Ruch trenera";
          pillEl.classList.add("turn-bot");
        } else {
          pillEl.textContent = "Na ruchu";
          pillEl.classList.add("turn-you");
        }
      } else {
        pillEl.textContent = "Czeka";
      }
    };
    setPill(el("tr-topStatus"), topIsWhite ? WHITE : BLACK);
    setPill(el("tr-bottomStatus"), topIsWhite ? BLACK : WHITE);
  }

  function renderBoard() {
    const boardEl = el("tr-chessboard");
    const wrap = el("tr-boardWrapper");
    if (!boardEl || !wrap) return;
    wrap.classList.remove("mode-train", "mode-study", "mode-explore");
    wrap.classList.add(`mode-${state.mode}`);

    const op = getActiveOpening();
    const lastMove = state.step > 0 && state.historyMoves[state.step - 1] ? state.historyMoves[state.step - 1].move : null;
    const checkSq = state.pos.inCheck(state.pos.turn) ? state.pos.kingSq[state.pos.turn] : -1;
    const legalTargets = new Map();
    if (state.selectedSq !== -1 && canUserInteractBoard()) {
      state.pos.generateLegalMoves(false)
        .filter(m => m.from === state.selectedSq)
        .forEach(m => legalTargets.set(m.to, m));
    }

    const hintFromSq = (state.mode === "train" && state.hintLevel >= 1 && op && state.step < op.length)
      ? op.moveObjs[state.step].from
      : -1;

    SharedUtils.renderBoardGrid(boardEl, state.pos, {
      flipped: state.flipped,
      lastMove,
      checkSq,
      selectedSq: state.selectedSq,
      correctSq: state.correctSq,
      wrongSq: state.wrongSq,
      hintFromSq,
      legalTargets,
      setDataSq: true
    });

    // Strzałki pomocnicze
    const arrows = [];
    if (state.mode === "study" && op && state.step < op.length) {
      const mv = op.moveObjs[state.step];
      arrows.push({ from: mv.from, to: mv.to, color: "#4f9cf9", width: 16, opacity: 0.85 });
    } else if (state.mode === "train" && state.hintLevel >= 2 && op && state.step < op.length) {
      const mv = op.moveObjs[state.step];
      arrows.push({ from: mv.from, to: mv.to, color: "#f7c631", width: 17, opacity: 0.92 });
    } else if (state.mode === "explore") {
      const conts = getExplorerContinuations().slice(0, 3);
      conts.forEach((c, idx) => {
        arrows.push({
          from: c.move.from,
          to: c.move.to,
          color: idx === 0 ? "#1baca6" : "#96bc4b",
          width: idx === 0 ? 16 : 12,
          opacity: idx === 0 ? 0.82 : 0.48
        });
      });
    }
    SharedUtils.renderSvgArrow(el("tr-arrowLayer"), arrows, state.flipped);
  }

  function renderControlsBar() {
    const bar = el("tr-controlsBar");
    if (!bar) return;
    const op = getActiveOpening();

    if (state.mode === "study") {
      bar.innerHTML = `
        <div class="nav-group">
          <button type="button" class="btn nav-btn" id="tr-stStart" ${state.step === 0 ? "disabled" : ""}>|&lt;&lt;</button>
          <button type="button" class="btn nav-btn" id="tr-stPrev" ${state.step === 0 ? "disabled" : ""}>&lt;</button>
          <button type="button" class="btn btn-primary nav-btn" id="tr-stNext" ${!op || state.step >= op.length ? "disabled" : ""}>&gt;</button>
          <button type="button" class="btn nav-btn" id="tr-stEnd" ${!op || state.step >= op.length ? "disabled" : ""}>&gt;&gt;|</button>
        </div>
        <div class="tool-group">
          <button type="button" class="btn" id="tr-btnFlip">Obróć</button>
          <button type="button" class="btn btn-toggle ${state.soundEnabled ? "active" : ""}" id="tr-btnSound">Dźwięk</button>
          <button type="button" class="btn btn-teal" id="tr-btnSwitchTrain" ${!op ? "disabled" : ""}>🎯 Ćwicz</button>
        </div>
      `;
      el("tr-stStart")?.addEventListener("click", () => stepStudy(0, false));
      el("tr-stPrev")?.addEventListener("click", () => stepStudy(state.step - 1, true));
      el("tr-stNext")?.addEventListener("click", () => stepStudy(state.step + 1, true));
      el("tr-stEnd")?.addEventListener("click", () => { if (op) stepStudy(op.length, false); });
      el("tr-btnSwitchTrain")?.addEventListener("click", () => { if (op) loadOpening(op.id, "train"); });
    } else if (state.mode === "explore") {
      bar.innerHTML = `
        <div class="nav-group">
          <button type="button" class="btn nav-btn" id="tr-exStart" ${state.step === 0 ? "disabled" : ""}>|&lt;&lt;</button>
          <button type="button" class="btn nav-btn" id="tr-exPrev" ${state.step === 0 ? "disabled" : ""}>&lt;</button>
          <button type="button" class="btn nav-btn" id="tr-exNext" ${state.step >= state.historyPos.length - 1 ? "disabled" : ""}>&gt;</button>
        </div>
        <div class="tool-group">
          <button type="button" class="btn" id="tr-exReset">↻ Start</button>
          <button type="button" class="btn" id="tr-btnFlip">Obróć</button>
          <button type="button" class="btn btn-toggle ${state.soundEnabled ? "active" : ""}" id="tr-btnSound">Dźwięk</button>
        </div>
      `;
      el("tr-exStart")?.addEventListener("click", () => stepExplore(0));
      el("tr-exPrev")?.addEventListener("click", () => stepExplore(state.step - 1));
      el("tr-exNext")?.addEventListener("click", () => stepExplore(state.step + 1));
      el("tr-exReset")?.addEventListener("click", () => {
        resetExploreBoard(false);
        renderAll();
      });
    } else {
      const done = !op || state.step >= op.length;
      const canHelp = !done && state.pos.turn === getUserSide();
      bar.innerHTML = `
        <div class="nav-group">
          <button type="button" class="btn" id="tr-btnRestart" style="flex:1;" ${!op ? "disabled" : ""}>↻ Od nowa</button>
          <button type="button" class="btn btn-warn" id="tr-btnHint" style="flex:1;" ${!canHelp ? "disabled" : ""}>💡 Podpowiedź</button>
          <button type="button" class="btn" id="tr-btnReveal" ${!canHelp ? "disabled" : ""}>👁️ Pokaż</button>
        </div>
        <div class="tool-group">
          <button type="button" class="btn" id="tr-btnFlip">Obróć</button>
          <button type="button" class="btn btn-toggle ${state.soundEnabled ? "active" : ""}" id="tr-btnSound">Dźwięk</button>
        </div>
      `;
      el("tr-btnRestart")?.addEventListener("click", () => { if (op) loadOpening(op.id, "train"); });
      el("tr-btnHint")?.addEventListener("click", giveHint);
      el("tr-btnReveal")?.addEventListener("click", revealMove);
    }

    el("tr-btnFlip")?.addEventListener("click", () => { state.flipped = !state.flipped; renderAll(); });
    el("tr-btnSound")?.addEventListener("click", () => { state.soundEnabled = !state.soundEnabled; renderControlsBar(); });
  }

  function renderStatsAndTabs() {
    const all = OpeningBook.getAll();
    const masteredCount = all.filter(o => state.mastered[o.id]).length;
    el("tr-totalCountBadge").textContent = `${all.length} ${plPlural(all.length, "linia", "linie", "linii")}`;
    el("tr-statMastered").textContent = `${masteredCount} / ${all.length}`;
    el("tr-statStreak").textContent = `🔥 ${state.streak}`;
    el("tr-statErrors").textContent = String(state.errorsInLine);

    const tabs = [
      ["tr-tabTrain", "train", "active-train"],
      ["tr-tabStudy", "study", "active-study"],
      ["tr-tabExplore", "explore", "active-explore"]
    ];
    for (const [id, modeKey, activeCls] of tabs) {
      const btn = el(id);
      if (!btn) continue;
      const isAct = state.mode === modeKey;
      btn.className = "mode-tab " + (isAct ? activeCls : "");
      btn.setAttribute("aria-selected", isAct ? "true" : "false");
    }
  }

  function renderActiveCard() {
    const panel = el("tr-activeOpeningPanel");
    if (!panel) return;
    if (state.mode === "explore") {
      panel.style.display = "none";
      return;
    }
    panel.style.display = "flex";
    const op = getActiveOpening();
    if (!op) return;

    el("tr-activeEco").textContent = op.eco || "ECO";
    el("tr-activeCat").textContent = op.category || "Inne";
    const dm = DIFF_META[op.diff] || DIFF_META[1];
    el("tr-activeDiff").className = `diff-badge ${dm.cls}`;
    el("tr-activeDiff").textContent = dm.label;
    el("tr-activeMastered").style.display = state.mastered[op.id] ? "inline-flex" : "none";
    el("tr-activeName").textContent = op.name;
    el("tr-activeDesc").textContent = op.desc || "";

    const favBtn = el("tr-btnFavActive");
    const isFav = state.favorites.has(op.id);
    favBtn.classList.toggle("is-fav", isFav);
    favBtn.textContent = isFav ? "★" : "☆";

    // Selektor wariantów w postaci okruszków (poziomy zagłębienia)
    const rootTree = getRootTree(getRootKey(op));
    const varWrap = el("tr-variantSelectorWrap");
    if (rootTree && rootTree.totalLines > 1) {
      varWrap.style.display = "flex";
      varWrap.innerHTML = renderBreadcrumbSelectorHtml(rootTree, state.variantBrowsePath, op.id, false);
    } else {
      varWrap.style.display = "none";
      varWrap.innerHTML = "";
    }

    // Strona ćwiczenia
    el("tr-sideSwitchRow").style.display = state.mode === "train" ? "flex" : "none";
    el("tr-sideSwitchRow").querySelectorAll(".side-pill").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.sideMode === state.sideMode);
    });

    // Pasek postępu linii
    const pct = op.length > 0 ? Math.round((state.step / op.length) * 100) : 0;
    el("tr-lineProgressFill").style.width = pct + "%";

    // Feedback
    const fbBox = el("tr-feedbackBox");
    fbBox.className = "feedback-box";
    if (state.feedback.type === "error") fbBox.classList.add("fb-error");
    else if (state.feedback.type === "hint") fbBox.classList.add("fb-hint");
    else if (state.feedback.type === "success") fbBox.classList.add("fb-success");
    else if (state.feedback.type === "study") fbBox.classList.add("fb-study");
    el("tr-feedbackText").textContent = state.feedback.text;

    const actBox = el("tr-feedbackActions");
    actBox.innerHTML = "";
    (state.feedback.actions || []).forEach(a => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = a.cls || "btn";
      b.style.minHeight = "27px";
      b.style.fontSize = "11.5px";
      b.textContent = a.label;
      b.addEventListener("click", a.fn);
      actBox.appendChild(b);
    });

    // Pasek ruchów linii
    const strip = el("tr-lineMovesStrip");
    const chips = [];
    for (let i = 0; i < op.length; i++) {
      const isEven = (i % 2) === 0;
      const numHtml = isEven ? `<span class="lm-num">${(i >> 1) + 1}.</span>` : "";
      const revealed = state.mode === "study" || i < state.step;
      const isCur = i === state.step - 1;
      if (revealed) {
        const clickAttr = state.mode === "study" ? `data-study-step="${i + 1}"` : "";
        const cls = `lm-chip ${state.mode === "study" ? "clickable" : ""} ${isCur ? "current" : ""}`;
        chips.push(`<span class="${cls}" ${clickAttr}>${numHtml}${SharedUtils.escapeHtml(op.moves[i])}</span>`);
      } else {
        chips.push(`<span class="lm-chip hidden-move">${numHtml}?</span>`);
      }
    }
    strip.innerHTML = chips.join("");
  }


  function updateNextOrderBtn() {
    const btn = el("tr-btnNextOrder");
    if (!btn) return;
    const isFamily = state.nextOrderMode === "family";
    btn.style.display = state.mode === "explore" ? "none" : "";
    btn.className = isFamily ? "btn btn-toggle-blue active" : "btn btn-toggle active";
    btn.textContent = isFamily ? "🎯 Rodzina" : "🔀 Szeroko";
    btn.title = isFamily
      ? "Następne otwarcie: wszystkie warianty bieżącej rodziny po kolei. Kliknij, aby przełączyć na tryb szeroki."
      : "Następne otwarcie: przeplata różne rodziny poziomami trudności. Kliknij, aby przełączyć na warianty jednej rodziny.";
  }

  function renderLibraryOrExplorer() {
    const libView = el("tr-libraryView");
    const expView = el("tr-explorerView");
    if (!libView || !expView) return;

    if (state.mode === "explore") {
      el("tr-libraryTitle").textContent = "🧭 Odkrywacz teorii ECO";
      libView.style.display = "none";
      expView.style.display = "flex";
      updateNextOrderBtn();
      renderExplorer();
      return;
    }

    const totalAll = OpeningBook.getAll().length;
    const filtered = getFilteredOpenings();
    const totalWord = plPlural(totalAll, "linia", "linie", "linii");
    el("tr-libraryTitle").textContent = filtered.length === totalAll
      ? `Repertuar (${totalAll} ${totalWord})`
      : `Repertuar (${filtered.length} / ${totalAll} ${totalWord})`;
    el("tr-btnToggleGroup").classList.toggle("active", state.groupVariants);
    el("tr-btnToggleGroup").textContent = state.groupVariants ? "📁 Główne" : "📋 Wszystkie";
    updateNextOrderBtn();

    libView.style.display = "flex";
    expView.style.display = "none";

    // Kategorie
    el("tr-catBar").innerHTML = CATEGORIES.map(cat => `
      <button type="button" class="cat-chip ${state.activeCat === cat ? "active" : ""}" data-cat="${SharedUtils.escapeHtml(cat)}">${SharedUtils.escapeHtml(cat)}</button>
    `).join("");

    const listEl = el("tr-repertoireList");
    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="empty-moves-state">Brak otwarć pasujących do filtra.</div>`;
      return;
    }

    const isSearching = state.searchQuery.trim().length > 0;
    const renderFlatCard = (op) => {
      const isSel = op.id === state.selectedId ? "selected" : "";
      const dotCls = op.side === WHITE ? "side-dot-w" : "side-dot-b";
      const dm = DIFF_META[op.diff || 1] || DIFF_META[1];
      const isMast = !!state.mastered[op.id];
      const isFav = state.favorites.has(op.id);
      const preview = op.moves.slice(0, 6).map((m, i) => (i % 2 === 0 ? `${(i >> 1) + 1}.${m}` : m)).join(" ");
      return `
        <button type="button" class="op-item ${isSel}" data-pick-op="${SharedUtils.escapeHtml(op.id)}">
          <div class="op-item-top">
            <div class="op-item-left">
              <span class="side-dot ${dotCls}" title="${op.side === WHITE ? "Białe" : "Czarne"}"></span>
              <span class="eco-badge">${SharedUtils.escapeHtml(op.eco)}</span>
              <span class="op-item-name">${SharedUtils.escapeHtml(op.name)}</span>
            </div>
            <div class="op-item-badges">
              <span class="diff-badge ${dm.cls}">${dm.label.split(" ")[0]}</span>
              ${isFav ? `<span style="color:#f7c631;font-size:12px;">★</span>` : ""}
              ${isMast ? `<span class="mastered-tag">✓</span>` : ""}
            </div>
          </div>
          <div class="op-item-meta">
            <span class="op-item-moves">${SharedUtils.escapeHtml(preview)}${op.length > 6 ? "…" : ""}</span>
            <span>${op.length} półr.</span>
          </div>
        </button>
      `;
    };

    // Tryb płaskiej listy wszystkich linii pogrupowanych wg trudności
    if (!state.groupVariants) {
      const groups = [1, 2, 3].map(d => ({
        diff: d,
        meta: DIFF_META[d],
        items: filtered.filter(o => (o.diff || 1) === d)
      })).filter(g => g.items.length > 0);

      listEl.innerHTML = groups.map(g => {
        const collapsed = state.collapsedDiffs.has(g.diff) ? "collapsed" : "";
        return `
          <div class="diff-group ${collapsed}">
            <button type="button" class="diff-group-header ${g.meta.grp}" data-toggle-diff="${g.diff}">
              <span class="diff-group-left"><span>${g.meta.label}</span><span class="diff-group-count">${g.items.length}</span></span>
              <span class="diff-group-chevron">▼</span>
            </button>
            <div class="diff-group-items">${collapsed ? "" : g.items.map(renderFlatCard).join("")}</div>
          </div>
        `;
      }).join("");
      return;
    }

    // Tryb głównych otwarć: jedno otwarcie bazowe (np. Ruy Lopez) = jedna karta, w środku okruszki
    const families = [];
    const famMap = new Map();
    for (const op of filtered) {
      const key = getRootKey(op);
      if (!famMap.has(key)) {
        const f = {
          key,
          groupName: getRootName(op),
          category: op.category || "Inne",
          lines: []
        };
        famMap.set(key, f);
        families.push(f);
      }
      famMap.get(key).lines.push(op);
    }

    families.forEach(f => {
      f.lines = sortLinesByDiff(f.lines);
    });
    sortFamiliesByDiff(families);

    const activeOp = getActiveOpening();
    const activeRootKey = activeOp ? getRootKey(activeOp) : null;

    listEl.innerHTML = families.map(f => {
      if (f.lines.length === 1) return renderFlatCard(f.lines[0]);

      const selectedInFam = f.lines.find(l => l.id === state.selectedId);
      const primary = selectedInFam || f.lines[0];
      const masteredCount = f.lines.filter(l => state.mastered[l.id]).length;
      const anyFav = f.lines.some(l => state.favorites.has(l.id));
      const isExpanded = (isSearching && filtered.length <= 80) || state.expandedFamilyKey === f.key;
      const diffsPresent = [1, 2, 3].filter(d => f.lines.some(l => (l.diff || 1) === d));
      const dotsHtml = diffsPresent.map(d => `<span class="exp-diff-dot exp-diff-dot-${d}" title="${DIFF_META[d].label}"></span>`).join("");

      let subsHtml = "";
      if (isExpanded) {
        if (isSearching) {
          subsHtml = f.lines.map(v => {
            const vSel = v.id === state.selectedId ? "selected" : "";
            const vDot = v.side === WHITE ? "side-dot-w" : "side-dot-b";
            const vDm = DIFF_META[v.diff || 1] || DIFF_META[1];
            const vMast = !!state.mastered[v.id];
            const vFav = state.favorites.has(v.id);
            const vPrev = formatMovePreview(v, 6);
            return `
              <button type="button" class="op-sub-item ${vSel}" data-pick-op="${SharedUtils.escapeHtml(v.id)}">
                <div class="op-sub-top">
                  <div class="op-item-left">
                    <span class="side-dot ${vDot}" title="${v.side === WHITE ? "Białe" : "Czarne"}"></span>
                    <span class="eco-badge">${SharedUtils.escapeHtml(v.eco)}</span>
                    <span class="op-sub-name">${SharedUtils.escapeHtml(v.name)}</span>
                  </div>
                  <div class="op-item-badges">
                    <span class="diff-badge ${vDm.cls}">${vDm.label.split(" ")[0]}</span>
                    ${vFav ? `<span style="color:#f7c631;font-size:11px;">★</span>` : ""}
                    ${vMast ? `<span class="mastered-tag">✓</span>` : ""}
                  </div>
                </div>
                <div class="op-item-meta">
                  <span class="op-item-moves">${SharedUtils.escapeHtml(vPrev)}</span>
                  <span>${v.length} półr.</span>
                </div>
              </button>
            `;
          }).join("");
        } else {
          const famTree = buildFamilyTree(f.lines, f.groupName);
          const browsePath = activeRootKey === f.key ? state.variantBrowsePath : [f.groupName];
          subsHtml = `<div class="variant-selector is-in-rep">${renderBreadcrumbSelectorHtml(famTree, browsePath, state.selectedId, true)}</div>`;
        }
      }

      const activePath = selectedInFam ? getOpeningPathSegments(selectedInFam).slice(1).join(" › ") : "";

      return `
        <div class="op-family ${isExpanded ? "" : "collapsed"}">
          <div class="op-family-card ${selectedInFam ? "selected" : ""} ${isExpanded ? "open" : ""}">
            <button type="button" class="op-family-trigger" data-toggle-family="${SharedUtils.escapeHtml(f.key)}" data-primary-op="${SharedUtils.escapeHtml(primary.id)}" aria-expanded="${isExpanded ? "true" : "false"}">
              <div class="op-item-top">
                <div class="op-item-left">
                  <span class="eco-badge">${SharedUtils.escapeHtml(primary.eco)}</span>
                  <span class="op-item-name">${SharedUtils.escapeHtml(f.groupName)}</span>
                </div>
                <div class="op-item-badges">
                  ${anyFav ? `<span style="color:#f7c631;font-size:12px;">★</span>` : ""}
                  ${masteredCount > 0 ? `<span class="mastered-tag">${masteredCount}/${f.lines.length} ✓</span>` : ""}
                  <span class="op-family-chevron">${f.lines.length} ${isExpanded ? "▴" : "▾"}</span>
                </div>
              </div>
              <div class="op-item-meta">
                <span class="op-item-moves">${SharedUtils.escapeHtml(f.category)} • ${selectedInFam ? `Aktywny: ${SharedUtils.escapeHtml(activePath || "Linia główna")}` : "Kliknij, aby wybrać wariant"}</span>
                <span class="exp-diff-dots">${dotsHtml}</span>
              </div>
            </button>
          </div>
          <div class="op-sublist">${subsHtml}</div>
        </div>
      `;
    }).join("");
  }

  function formatMoveLabel(plyIndex, san) {
    const moveNum = (plyIndex >> 1) + 1;
    return plyIndex % 2 === 0 ? `${moveNum}. ${san}` : `${moveNum}... ${san}`;
  }

  function getBranchSummary(lines, plyIndex, san) {
    const uniqueGroups = new Set(lines.map(l => l.groupId || l.id));
    if (uniqueGroups.size === 1) {
      return lines.length === 1
        ? lines[0].name
        : (lines[0].groupName || lines[0].name);
    }
    const famCount = uniqueGroups.size;
    const famWord = plPlural(famCount, "otwarcie", "otwarcia", "otwarć");
    const lineWord = plPlural(lines.length, "linia", "linie", "linii");
    return `${formatMoveLabel(plyIndex, san)} • ${famCount} ${famWord} (${lines.length} ${lineWord})`;
  }

  function renderExplorer() {
    const expEl = el("tr-explorerView");
    if (!expEl) return;
    const allAtPos = state.step === 0
      ? OpeningBook.getAll()
      : OpeningBook.getMatchesAtHash(state.pos.hash);

    const countByDiff = { 0: allAtPos.length, 1: 0, 2: 0, 3: 0 };
    for (const op of allAtPos) {
      const d = op.diff || 1;
      if (countByDiff[d] !== undefined) countByDiff[d]++;
    }

    const filteredMatches = (state.exploreDiff === 0
      ? [...allAtPos]
      : allAtPos.filter(op => (op.diff || 1) === state.exploreDiff)
    ).sort((a, b) => (a.diff || 1) - (b.diff || 1) || (a.eco || "").localeCompare(b.eco || "") || a.name.localeCompare(b.name, "pl"));

    const conts = getExplorerContinuations();
    const playedStr = state.historyMoves.slice(0, state.step)
      .map((m, i) => (i % 2 === 0 ? `${(i >> 1) + 1}.${m.san}` : m.san))
      .join(" ") || "Pozycja startowa";

    const diffFilterHtml = `
      <div class="exp-filter-bar" role="group" aria-label="Filtr poziomu zaawansowania">
        <button type="button" class="exp-diff-chip ${state.exploreDiff === 0 ? "active" : ""}" data-exp-diff="0">
          <span>Wszystkie</span><span class="exp-chip-cnt">(${countByDiff[0]})</span>
        </button>
        <button type="button" class="exp-diff-chip ${state.exploreDiff === 1 ? "active" : ""}" data-exp-diff="1">
          <span>🟢 Początkujący</span><span class="exp-chip-cnt">(${countByDiff[1]})</span>
        </button>
        <button type="button" class="exp-diff-chip ${state.exploreDiff === 2 ? "active" : ""}" data-exp-diff="2">
          <span>🟡 Średniozaaw.</span><span class="exp-chip-cnt">(${countByDiff[2]})</span>
        </button>
        <button type="button" class="exp-diff-chip ${state.exploreDiff === 3 ? "active" : ""}" data-exp-diff="3">
          <span>🔴 Zaawansowany</span><span class="exp-chip-cnt">(${countByDiff[3]})</span>
        </button>
      </div>
    `;

    const contsHtml = conts.length === 0
      ? `<div style="font-size:12px; color:var(--text-muted); padding:4px 0;">${state.exploreDiff !== 0 ? "Brak dalszych ruchów dla wybranego poziomu zaawansowania w tej pozycji." : "Koniec linii książkowych w naszej bazie. Cofnij ruch lub zacznij od nowa."}</div>`
      : conts.map(c => {
          const diffsPresent = [1, 2, 3].filter(d => c.lines.some(l => (l.diff || 1) === d));
          const dotsHtml = diffsPresent.map(d => `<span class="exp-diff-dot exp-diff-dot-${d}" title="${DIFF_META[d].label}"></span>`).join("");
          const moveLabel = formatMoveLabel(state.step, c.san);
          const branchDesc = getBranchSummary(c.lines, state.step, c.san);
          return `
            <button type="button" class="exp-move-btn" data-exp-san="${SharedUtils.escapeHtml(c.san)}">
              <span class="exp-san">${SharedUtils.escapeHtml(moveLabel)}</span>
              <span class="exp-sample">${SharedUtils.escapeHtml(branchDesc)}</span>
              <span class="exp-diff-dots">${dotsHtml}</span>
              <span class="exp-count">${c.lines.length}</span>
            </button>
          `;
        }).join("");

    const renderOpCard = (op) => {
      const dm = DIFF_META[op.diff || 1] || DIFF_META[1];
      const dotCls = op.side === WHITE ? "side-dot-w" : "side-dot-b";
      const isMast = !!state.mastered[op.id];
      const preview = op.moves.slice(0, 8).map((m, i) => (i % 2 === 0 ? `${(i >> 1) + 1}.${m}` : m)).join(" ");
      const safeId = SharedUtils.escapeHtml(op.id);
      return `
        <div class="op-item" style="cursor:default;">
          <div class="op-item-top">
            <div class="op-item-left">
              <span class="side-dot ${dotCls}" title="${op.side === WHITE ? "Białe" : "Czarne"}"></span>
              <span class="eco-badge">${SharedUtils.escapeHtml(op.eco)}</span>
              <span class="op-item-name">${SharedUtils.escapeHtml(op.name)}</span>
            </div>
            <div class="op-item-badges">
              <span class="diff-badge ${dm.cls}">${dm.label}</span>
              ${isMast ? `<span class="mastered-tag">✓</span>` : ""}
            </div>
          </div>
          <div class="op-item-meta">
            <span class="op-item-moves">${SharedUtils.escapeHtml(preview)}${op.length > 8 ? "…" : ""}</span>
            <span>${op.length} półr.</span>
          </div>
          <div style="display:flex; gap:5px; margin-top:4px;">
            <button type="button" class="btn btn-primary" style="min-height:26px; font-size:11px; flex:1;" data-exp-train="${safeId}">🎯 Ćwicz</button>
            <button type="button" class="btn" style="min-height:26px; font-size:11px; flex:1;" data-exp-study="${safeId}">📖 Ucz się</button>
            <button type="button" class="btn btn-teal" style="min-height:26px; font-size:11px; padding:3px 8px;" data-exp-preview="${safeId}" title="Rozegraj całą linię na planszy Odkrywacza">🧭 Podgląd</button>
          </div>
        </div>
      `;
    };

    // Klasyfikacja otwarć według kolejnego ruchu z bieżącej pozycji (uwzględnia transpozycje)
    const groupsByMove = new Map();
    const exactEnded = [];
    for (const op of filteredMatches) {
      const matchPly = state.step === 0 ? 0 : op.hashes.indexOf(state.pos.hash);
      const nextSan = (matchPly >= 0 && matchPly < op.moves.length) ? op.moves[matchPly] : null;
      if (!nextSan) {
        exactEnded.push(op);
        continue;
      }
      if (!groupsByMove.has(nextSan)) groupsByMove.set(nextSan, []);
      groupsByMove.get(nextSan).push(op);
    }
    const sortedMoveGroups = Array.from(groupsByMove.entries())
      .sort((a, b) => b[1].length - a[1].length);

    const matchesTitle = state.step === 0
      ? `Otwarcia wg 1. ruchu (${filteredMatches.length})`
      : `Otwarcia z tej pozycji wg kolejnego ruchu (${filteredMatches.length})`;

    const renderExplorerFamilies = (list, scopePrefix) => {
      const fams = [];
      const fMap = new Map();
      for (const op of list) {
        const fKey = `${scopePrefix}:${op.groupId || op.id}`;
        if (!fMap.has(fKey)) {
          const obj = { key: fKey, groupName: op.groupName || op.name, lines: [] };
          fMap.set(fKey, obj);
          fams.push(obj);
        }
        fMap.get(fKey).lines.push(op);
      }
      fams.forEach(f => {
        f.lines = sortLinesByDiff(f.lines);
      });
      sortFamiliesByDiff(fams);

      return fams.map(f => {
        if (f.lines.length === 1) return renderOpCard(f.lines[0]);
        const isOpen = state.expandedExploreFamily === f.key;
        const diffsPresent = [1, 2, 3].filter(d => f.lines.some(l => (l.diff || 1) === d));
        const dotsHtml = diffsPresent.map(d => `<span class="exp-diff-dot exp-diff-dot-${d}" title="${DIFF_META[d].label}"></span>`).join("");
        const masteredCnt = f.lines.filter(l => state.mastered[l.id]).length;
        return `
          <div class="op-family ${isOpen ? "" : "collapsed"}">
            <div class="op-family-card ${isOpen ? "open" : ""}">
              <button type="button" class="op-family-trigger" data-exp-family="${SharedUtils.escapeHtml(f.key)}" aria-expanded="${isOpen ? "true" : "false"}">
                <div class="op-item-top">
                  <div class="op-item-left">
                    <span class="eco-badge">${SharedUtils.escapeHtml(f.lines[0].eco)}</span>
                    <span class="op-item-name">${SharedUtils.escapeHtml(f.groupName)}</span>
                  </div>
                  <div class="op-item-badges">
                    ${masteredCnt > 0 ? `<span class="mastered-tag">${masteredCnt}/${f.lines.length} ✓</span>` : ""}
                    <span class="op-family-chevron">${f.lines.length} ${isOpen ? "▴" : "▾"}</span>
                  </div>
                </div>
                <div class="op-item-meta">
                  <span class="op-item-moves">${isOpen ? "Wybierz wariant poniżej" : "Kliknij, aby rozwinąć warianty"}</span>
                  <span class="exp-diff-dots">${dotsHtml}</span>
                </div>
              </button>
            </div>
            <div class="op-sublist">${isOpen ? f.lines.map(renderOpCard).join("") : ""}</div>
          </div>
        `;
      }).join("");
    };

    let groupedHtml = "";
    if (filteredMatches.length === 0) {
      groupedHtml = `<div style="font-size:12px; color:var(--text-muted); padding:4px 0;">Brak otwarć spełniających kryteria w tej pozycji.</div>`;
    } else {
      if (exactEnded.length > 0) {
        groupedHtml += `
          <div class="exp-move-group">
            <div class="exp-move-group-head static">
              <span class="exp-san" style="color:var(--accent);">✓ Koniec linii</span>
              <span class="exp-sample">Otwarcia kończące się dokładnie w tej pozycji</span>
              <span class="exp-count">${exactEnded.length}</span>
            </div>
            ${renderExplorerFamilies(exactEnded, "end")}
          </div>
        `;
      }
      groupedHtml += sortedMoveGroups.map(([san, list]) => {
        const moveLabel = formatMoveLabel(state.step, san);
        const summary = getBranchSummary(list, state.step, san);
        return `
          <div class="exp-move-group">
            <button type="button" class="exp-move-group-head" data-exp-san="${SharedUtils.escapeHtml(san)}" title="Zagraj ${SharedUtils.escapeHtml(moveLabel)} na planszy">
              <span class="exp-san">${SharedUtils.escapeHtml(moveLabel)}</span>
              <span class="exp-sample">${SharedUtils.escapeHtml(summary)}</span>
              <span class="exp-count">${list.length}</span>
            </button>
            ${renderExplorerFamilies(list, san)}
          </div>
        `;
      }).join("");
    }

    expEl.innerHTML = `
      <div style="background:#1a1916; border:1px solid #35322d; border-radius:6px; padding:7px 9px; font-family:var(--mono); font-size:11.5px; color:#dfdcd5;">
        ${SharedUtils.escapeHtml(playedStr)}
      </div>
      ${diffFilterHtml}
      <div class="exp-section-title">Ruchy teoretyczne z tej pozycji (${conts.length})</div>
      <div style="display:flex; flex-direction:column; gap:5px;">${contsHtml}</div>
      <div class="exp-section-title" style="margin-top:6px;">${matchesTitle}</div>
      <div style="display:flex; flex-direction:column; gap:8px;">${groupedHtml}</div>
    `;
  }

  function renderAll() {
    renderPlayerBars();
    renderBoard();
    renderControlsBar();
    renderStatsAndTabs();
    renderActiveCard();
    renderLibraryOrExplorer();
  }

  function bindEvents() {
    el("tr-tabTrain")?.addEventListener("click", () => setMode("train"));
    el("tr-tabStudy")?.addEventListener("click", () => setMode("study"));
    el("tr-tabExplore")?.addEventListener("click", () => setMode("explore"));

    el("tr-btnFavActive")?.addEventListener("click", () => {
      const op = getActiveOpening();
      if (!op) return;
      if (state.favorites.has(op.id)) state.favorites.delete(op.id);
      else state.favorites.add(op.id);
      persist();
      renderActiveCard();
      renderLibraryOrExplorer();
    });

    el("tr-sideSwitchRow")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".side-pill");
      if (!btn) return;
      state.sideMode = btn.dataset.sideMode;
      loadOpening(state.selectedId, "train");
    });

    el("tr-variantSelectorWrap")?.addEventListener("click", (e) => {
      const drill = e.target.closest("[data-drill-path]");
      if (drill) {
        try {
          const parsed = JSON.parse(drill.dataset.drillPath);
          if (Array.isArray(parsed)) {
            state.variantBrowsePath = parsed;
            renderActiveCard();
            renderLibraryOrExplorer();
          }
        } catch (_) {}
        return;
      }
      const btn = e.target.closest("[data-pick-op]");
      if (btn) loadOpening(btn.dataset.pickOp, state.mode);
    });

    el("tr-lineMovesStrip")?.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-study-step]");
      if (chip && state.mode === "study") stepStudy(parseInt(chip.dataset.studyStep, 10), true);
    });

    el("tr-searchInput")?.addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      renderLibraryOrExplorer();
    });

    el("tr-btnToggleGroup")?.addEventListener("click", () => {
      state.groupVariants = !state.groupVariants;
      renderLibraryOrExplorer();
    });

    el("tr-catBar")?.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-cat]");
      if (!chip) return;
      state.activeCat = chip.dataset.cat;
      renderLibraryOrExplorer();
    });

    el("tr-repertoireList")?.addEventListener("click", (e) => {
      const drill = e.target.closest("[data-drill-path]");
      if (drill) {
        try {
          const parsed = JSON.parse(drill.dataset.drillPath);
          if (Array.isArray(parsed)) {
            state.variantBrowsePath = parsed;
            renderActiveCard();
            renderLibraryOrExplorer();
          }
        } catch (_) {}
        return;
      }
      const grp = e.target.closest("[data-toggle-diff]");
      if (grp) {
        const d = parseInt(grp.dataset.toggleDiff, 10);
        if (state.collapsedDiffs.has(d)) state.collapsedDiffs.delete(d);
        else state.collapsedDiffs.add(d);
        renderLibraryOrExplorer();
        return;
      }
      const fam = e.target.closest("[data-toggle-family]");
      if (fam) {
        const key = fam.dataset.toggleFamily;
        const willOpen = state.expandedFamilyKey !== key;
        state.expandedFamilyKey = willOpen ? key : null;
        if (willOpen) {
          const curOp = getActiveOpening();
          const curKey = curOp ? getRootKey(curOp) : null;
          if (curKey !== key && fam.dataset.primaryOp) {
            loadOpening(fam.dataset.primaryOp, state.mode === "explore" ? "train" : state.mode);
            return;
          }
        }
        renderLibraryOrExplorer();
        return;
      }
      const item = e.target.closest("[data-pick-op]");
      if (item) {
        const op = OpeningBook.getById(item.dataset.pickOp);
        if (op) state.expandedFamilyKey = getRootKey(op);
        loadOpening(item.dataset.pickOp, state.mode === "explore" ? "train" : state.mode);
      }
    });

    el("tr-explorerView")?.addEventListener("click", (e) => {
      const expFam = e.target.closest("[data-exp-family]");
      if (expFam) {
        const key = expFam.dataset.expFamily;
        state.expandedExploreFamily = state.expandedExploreFamily === key ? null : key;
        renderExplorer();
        return;
      }
      const diffBtn = e.target.closest("[data-exp-diff]");
      if (diffBtn) {
        state.exploreDiff = parseInt(diffBtn.dataset.expDiff, 10) || 0;
        state.expandedExploreFamily = null;
        renderAll();
        return;
      }
      const mvBtn = e.target.closest("[data-exp-san]");
      if (mvBtn) {
        closePromoOverlay();
        const mv = state.pos.parseSan(mvBtn.dataset.expSan);
        if (mv) {
          state.expandedExploreFamily = null;
          handleUserMoveAttempt(mv);
        }
        return;
      }
      const prev = e.target.closest("[data-exp-preview]");
      if (prev) { previewOpeningInExplorer(prev.dataset.expPreview); return; }
      const tr = e.target.closest("[data-exp-train]");
      if (tr) { loadOpening(tr.dataset.expTrain, "train", true); return; }
      const st = e.target.closest("[data-exp-study]");
      if (st) { loadOpening(st.dataset.expStudy, "study", true); }
    });

    el("tr-btnRandomQuiz")?.addEventListener("click", pickRandomOpening);
    el("tr-btnNextOrder")?.addEventListener("click", () => {
      state.nextOrderMode = state.nextOrderMode === "family" ? "wide" : "family";
      persist();
      updateNextOrderBtn();
      SharedUtils.showToast(
        state.nextOrderMode === "family"
          ? "Następne otwarcie: wszystkie warianty jednej rodziny"
          : "Następne otwarcie: szeroko (różne rodziny poziomami)"
      );
    });

    // Anulowanie promocji kliknięciem tła
    const promoOverlay = el("tr-promoOverlay");
    promoOverlay?.addEventListener("click", (e) => {
      if (e.target === promoOverlay) {
        closePromoOverlay();
        state.selectedSq = -1;
        renderBoard();
      }
    });

    // Wznowienie ruchu bota po powrocie do widoku Trenera (np. po clearBotTimer z routera)
    const trainerView = el("trainerView");
    if (trainerView && typeof MutationObserver !== "undefined") {
      const obs = new MutationObserver(() => {
        if (trainerView.classList.contains("active")) {
          resumeBotIfNeeded();
        }
      });
      obs.observe(trainerView, { attributes: true, attributeFilter: ["class"] });
    }

    // Zdarzenia planszy (klik + drag & drop)
    el("tr-chessboard")?.addEventListener("pointerdown", onBoardPointerDown);
    window.addEventListener("pointermove", onWindowPointerMove);
    window.addEventListener("pointerup", onWindowPointerUp);
    window.addEventListener("pointercancel", onWindowPointerUp);
  }

  function handleKeydown(e) {
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT" || e.target.isContentEditable)) {
      return;
    }
    if (e.key === "Escape") {
      if (state.pendingPromo || state.selectedSq !== -1) {
        closePromoOverlay();
        state.selectedSq = -1;
        renderBoard();
      }
      return;
    }
    const op = getActiveOpening();
    if (state.mode === "study" && op) {
      if (e.key === "ArrowLeft") { e.preventDefault(); stepStudy(state.step - 1, true); }
      else if (e.key === "ArrowRight") { e.preventDefault(); stepStudy(state.step + 1, true); }
      else if (e.key === "Home") { e.preventDefault(); stepStudy(0, false); }
      else if (e.key === "End") { e.preventDefault(); stepStudy(op.length, false); }
    } else if (state.mode === "explore") {
      if (e.key === "ArrowLeft") { e.preventDefault(); stepExplore(state.step - 1); }
      else if (e.key === "ArrowRight") { e.preventDefault(); stepExplore(state.step + 1); }
      else if (e.key === "Home") { e.preventDefault(); stepExplore(0); }
      else if (e.key === "End") { e.preventDefault(); stepExplore(state.historyPos.length - 1); }
    }
  }

  function getNextRecommendedOpening() {
    const ordered = getOrderedOpenings(OpeningBook.getAll());
    if (ordered.length === 0) return null;

    let lastOp = state.lastMasteredId ? OpeningBook.getById(state.lastMasteredId) : null;
    if (!lastOp) {
      const masteredKeys = Object.keys(state.mastered).filter(id => state.mastered[id] && OpeningBook.getById(id));
      if (masteredKeys.length > 0) {
        lastOp = OpeningBook.getById(masteredKeys[masteredKeys.length - 1]);
      }
    }

    if (!lastOp) {
      return { lastOp: null, nextOp: ordered[0], reason: "first", allDone: false };
    }

    const lastRoot = getRootKey(lastOp);
    const idx = ordered.findIndex(o => o.id === lastOp.id);
    const startIdx = idx >= 0 ? idx + 1 : 0;

    if (state.nextOrderMode === "family") {
      for (let step = 0; step < ordered.length; step++) {
        const cand = ordered[(startIdx + step) % ordered.length];
        if (!state.mastered[cand.id] && getRootKey(cand) === lastRoot) {
          return { lastOp, nextOp: cand, reason: "next-variant", allDone: false };
        }
      }
      for (let step = 0; step < ordered.length; step++) {
        const cand = ordered[(startIdx + step) % ordered.length];
        if (!state.mastered[cand.id]) {
          return { lastOp, nextOp: cand, reason: "next-opening", allDone: false };
        }
      }
    } else {
      for (let step = 0; step < ordered.length; step++) {
        const cand = ordered[(startIdx + step) % ordered.length];
        if (!state.mastered[cand.id] && getRootKey(cand) !== lastRoot) {
          return { lastOp, nextOp: cand, reason: "next-opening", allDone: false };
        }
      }
      for (let step = 0; step < ordered.length; step++) {
        const cand = ordered[(startIdx + step) % ordered.length];
        if (!state.mastered[cand.id]) {
          return { lastOp, nextOp: cand, reason: "next-variant", allDone: false };
        }
      }
    }

    const nextWrap = ordered[startIdx % ordered.length];
    return { lastOp, nextOp: nextWrap, reason: "all-mastered", allDone: true };
  }

  function getSummaryForHome() {
    const all = OpeningBook.getAll();
    const mastered = all.filter(o => state.mastered[o.id]).length;
    return {
      total: all.length,
      mastered,
      pct: all.length ? Math.round((mastered / all.length) * 100) : 0,
      streak: state.streak,
      bestStreak: state.bestStreak,
      nextRecommendation: getNextRecommendedOpening()
    };
  }

  function exportState() {
    return {
      mastered: { ...state.mastered },
      favorites: Array.from(state.favorites),
      streak: state.streak,
      bestStreak: state.bestStreak,
      lastMasteredId: state.lastMasteredId
    };
  }

  function importState(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) return;
    if (data.mastered && typeof data.mastered === "object" && !Array.isArray(data.mastered)) {
      state.mastered = sanitizeMastered(data.mastered);
    }
    if (Array.isArray(data.favorites)) {
      state.favorites = new Set(data.favorites.filter(x => typeof x === "string"));
    }
    if (typeof data.streak === "number" && Number.isFinite(data.streak)) {
      state.streak = Math.max(0, Math.floor(data.streak));
    }
    if (typeof data.bestStreak === "number" && Number.isFinite(data.bestStreak)) {
      state.bestStreak = Math.max(state.streak, Math.floor(data.bestStreak));
    }
    if (typeof data.lastMasteredId === "string" || data.lastMasteredId === null) {
      state.lastMasteredId = data.lastMasteredId;
    }
    persist();
    renderAll();
  }

  function init() {
    if (OpeningBook.getAll().length === 0) OpeningBook.rebuild();
    bindEvents();
    const first = OpeningBook.getAll()[0];
    if (first) loadOpening(first.id, "train");
  }

  return {
    init,
    loadOpening,
    pickNextOpening,
    pickRandomOpening,
    clearBotTimer,
    resumeBotIfNeeded,
    handleKeydown,
    getSummaryForHome,
    getNextRecommendedOpening,
    exportState,
    importState
  };
})();
