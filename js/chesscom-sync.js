// =========================================================================
// MODUŁ SYNCHRONIZACJI Z CHESS.COM (profil, rankingi, ostatnie partie)
// =========================================================================
const ChessComSync = (() => {
  "use strict";

  const STORAGE_KEY = "chess_hub_chesscom_v1";
  const AUTO_REFRESH_MS = 15 * 60 * 1000; // 15 min
  const MAX_RECENT_GAMES = 20;
  const MAX_ARCHIVE_MONTHS = 12;
  const movesKeyCache = new Map();

  const el = id => document.getElementById(id);

  const TIME_CLASSES = [
    { key: "rapid", apiKey: "chess_rapid", label: "Rapid", icon: "⏱️" },
    { key: "blitz", apiKey: "chess_blitz", label: "Blitz", icon: "⚡" },
    { key: "bullet", apiKey: "chess_bullet", label: "Bullet", icon: "🚀" },
    { key: "daily", apiKey: "chess_daily", label: "Daily", icon: "📅" },
    { key: "tactics", apiKey: "tactics", label: "Zadania", icon: "🧩" }
  ];

  const TIME_CLASS_PL = {
    rapid: "Rapid",
    blitz: "Blitz",
    bullet: "Bullet",
    daily: "Daily"
  };

  function esc(val) {
    if (typeof SharedUtils !== "undefined" && SharedUtils.escapeHtml) {
      return SharedUtils.escapeHtml(String(val ?? ""));
    }
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function toast(msg) {
    if (typeof SharedUtils !== "undefined" && SharedUtils.showToast) {
      SharedUtils.showToast(msg);
      return;
    }
    const t = el("globalToast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => t.classList.remove("show"), 2600);
  }

  function safeHttpsUrl(url) {
    if (typeof url !== "string" || !url) return "";
    try {
      const u = new URL(url);
      return u.protocol === "https:" ? u.href : "";
    } catch (_) {
      return "";
    }
  }

  function normalizeUsername(raw) {
    return String(raw || "").trim().replace(/^@+/, "").toLowerCase();
  }

  function isValidUsername(name) {
    return /^[a-z0-9_-]{2,30}$/.test(name);
  }

  function loadSaved() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const d = JSON.parse(raw);
      if (!d || typeof d !== "object" || Array.isArray(d)) return null;
      if (typeof d.username !== "string" || !isValidUsername(d.username)) return null;
      return {
        username: d.username,
        profile: d.profile && typeof d.profile === "object" ? d.profile : null,
        stats: d.stats && typeof d.stats === "object" ? d.stats : null,
        recentGames: Array.isArray(d.recentGames) ? d.recentGames : [],
        lastSyncedAt: typeof d.lastSyncedAt === "number" && Number.isFinite(d.lastSyncedAt) ? d.lastSyncedAt : 0
      };
    } catch (_) {
      return null;
    }
  }

  const saved = loadSaved();
  const state = {
    username: saved ? saved.username : "",
    profile: saved ? saved.profile : null,
    stats: saved ? saved.stats : null,
    recentGames: saved ? saved.recentGames : [],
    lastSyncedAt: saved ? saved.lastSyncedAt : 0,
    loading: false,
    error: "",
    syncToken: 0
  };

  function persist() {
    try {
      if (!state.username) {
        localStorage.removeItem(STORAGE_KEY);
        return;
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        username: state.username,
        profile: state.profile,
        stats: state.stats,
        recentGames: state.recentGames,
        lastSyncedAt: state.lastSyncedAt
      }));
    } catch (_) {}
  }

  async function fetchJson(url) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 12000) : null;
    try {
      const res = await fetch(url, {
        method: "GET",
        cache: "no-cache",
        headers: { Accept: "application/json" },
        signal: ctrl ? ctrl.signal : undefined
      });
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function extractOpening(pgn) {
    if (typeof pgn !== "string") return "";
    const ecoMatch = pgn.match(/\[ECO\s+"([^"]+)"\]/i);
    const urlMatch = pgn.match(/\[ECOUrl\s+"https:\/\/www\.chess\.com\/openings\/([^"]+)"\]/i);
    let label = "";
    if (urlMatch && urlMatch[1]) {
      try {
        label = decodeURIComponent(urlMatch[1]).replace(/-/g, " ").replace(/\s+/g, " ").trim();
      } catch (_) {
        label = urlMatch[1].replace(/-/g, " ").trim();
      }
      if (label.length > 52) label = label.slice(0, 52).trim() + "…";
    }
    const eco = ecoMatch && ecoMatch[1] ? ecoMatch[1] : "";
    if (eco && label) return `${eco} · ${label}`;
    return eco || label || "";
  }

  function mapResult(resCode) {
    if (resCode === "win") return { key: "win", label: "Wygrana" };
    if (["checkmated", "timeout", "resigned", "abandoned", "lose", "kingofthehill", "threecheck", "bughousepartnerlose"].includes(resCode)) {
      return { key: "loss", label: "Przegrana" };
    }
    return { key: "draw", label: "Remis" };
  }

  function parseStats(raw) {
    const out = {};
    if (!raw || typeof raw !== "object") return out;
    for (const tc of TIME_CLASSES) {
      const node = raw[tc.apiKey];
      if (!node || typeof node !== "object") continue;
      if (tc.key === "tactics") {
        const hi = node.highest && typeof node.highest.rating === "number" ? node.highest.rating : null;
        const lo = node.lowest && typeof node.lowest.rating === "number" ? node.lowest.rating : null;
        if (hi !== null) out[tc.key] = { rating: hi, best: hi, low: lo, wins: null, losses: null, draws: null };
        continue;
      }
      const last = node.last && typeof node.last.rating === "number" ? node.last.rating : null;
      const best = node.best && typeof node.best.rating === "number" ? node.best.rating : null;
      const rec = node.record && typeof node.record === "object" ? node.record : {};
      if (last !== null || best !== null) {
        out[tc.key] = {
          rating: last ?? best,
          best,
          wins: typeof rec.win === "number" ? rec.win : 0,
          losses: typeof rec.loss === "number" ? rec.loss : 0,
          draws: typeof rec.draw === "number" ? rec.draw : 0
        };
      }
    }
    return out;
  }

  function parseRecentGames(rawGames, lowerUsername) {
    const filtered = rawGames
      .filter(g => g && g.pgn && (!g.rules || g.rules === "chess") && g.white && g.black)
      .sort((a, b) => (b.end_time || 0) - (a.end_time || 0))
      .slice(0, MAX_RECENT_GAMES);

    return filtered.map(g => {
      const wName = String(g.white.username || "Białe");
      const bName = String(g.black.username || "Czarne");
      const isWhite = wName.toLowerCase() === lowerUsername;
      const me = isWhite ? g.white : g.black;
      const opp = isWhite ? g.black : g.white;
      const res = mapResult(me.result);
      const rawAcc = g.accuracies ? (isWhite ? g.accuracies.white : g.accuracies.black) : null;
      const accuracy = typeof rawAcc === "number" && Number.isFinite(rawAcc)
        ? Math.round(rawAcc * 10) / 10
        : null;

      return {
        url: safeHttpsUrl(g.url),
        endTime: typeof g.end_time === "number" ? g.end_time : 0,
        timeClass: TIME_CLASS_PL[g.time_class] || g.time_class || "Partia",
        rated: !!g.rated,
        userColor: isWhite ? "white" : "black",
        userRating: typeof me.rating === "number" ? me.rating : null,
        oppName: String(opp.username || "Przeciwnik"),
        oppRating: typeof opp.rating === "number" ? opp.rating : null,
        resultKey: res.key,
        resultLabel: res.label,
        opening: extractOpening(g.pgn),
        accuracy,
        pgn: String(g.pgn)
      };
    });
  }

  function formatSyncTime(ts) {
    if (!ts) return "Nigdy";
    try {
      return new Date(ts).toLocaleString("pl-PL", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch (_) {
      return "";
    }
  }

  function formatGameDate(unixSec) {
    if (!unixSec) return "";
    try {
      return new Date(unixSec * 1000).toLocaleDateString("pl-PL", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric"
      });
    } catch (_) {
      return "";
    }
  }
  
  function normalizePgn(pgn) {
    return String(pgn || "").replace(/\s+/g, " ").trim();
  }

  function getGameMovesKey(game) {
    if (!game || !game.pgn) return "";
    if (movesKeyCache.has(game.pgn)) return movesKeyCache.get(game.pgn);
    const key = (typeof AnalysisApp !== "undefined" && AnalysisApp.getPgnMovesKey)
      ? AnalysisApp.getPgnMovesKey(game.pgn)
      : "";
    if (key) movesKeyCache.set(game.pgn, key);
    return key;
  }

  function pruneMovesKeyCache() {
    const activePgns = new Set(state.recentGames.map(g => g && g.pgn).filter(Boolean));
    for (const key of movesKeyCache.keys()) {
      if (!activePgns.has(key)) movesKeyCache.delete(key);
    }
  }

  function hasDisplayedGame(movesKey, normPgn) {
    const cleanMovesKey = typeof movesKey === "string" ? movesKey.trim() : "";
    const cleanNormPgn = typeof normPgn === "string" ? normPgn.trim() : "";
    if (!cleanMovesKey && !cleanNormPgn) return false;
    return state.recentGames.some(g => {
      if (!g || !g.pgn) return false;
      if (cleanMovesKey && getGameMovesKey(g) === cleanMovesKey) return true;
      if (cleanNormPgn && normalizePgn(g.pgn) === cleanNormPgn) return true;
      return false;
    });
  }

  function getGameAnalysisStatus(game) {
    if (!game || !game.pgn || typeof AnalysisApp === "undefined" || !AnalysisApp.getSavedGameStatus) {
      return null;
    }
    return AnalysisApp.getSavedGameStatus(game.pgn, getGameMovesKey(game));
  }
  
  async function syncAccount(rawInput, silent = false) {
    const clean = normalizeUsername(rawInput);
    if (!isValidUsername(clean)) {
      state.error = "Podaj poprawny nick z Chess.com (litery, cyfry, „_” lub „-”, min. 2 znaki).";
      render();
      return;
    }

    const token = ++state.syncToken;
    state.username = clean;
    state.loading = true;
    state.error = "";
    persist();
    render();

    const encoded = encodeURIComponent(clean);
    try {
      const [profileRaw, statsRaw, archivesRaw] = await Promise.all([
        fetchJson(`https://api.chess.com/pub/player/${encoded}`),
        fetchJson(`https://api.chess.com/pub/player/${encoded}/stats`),
        fetchJson(`https://api.chess.com/pub/player/${encoded}/games/archives`)
      ]);

      if (token !== state.syncToken) return;

      let recentGames = [];
      const now = new Date();
      const curYear = now.getUTCFullYear();
      const curMonth = String(now.getUTCMonth() + 1).padStart(2, "0");
      const currentMonthUrl = `https://api.chess.com/pub/player/${encoded}/games/${curYear}/${curMonth}`;

      const archives = archivesRaw && Array.isArray(archivesRaw.archives) ? archivesRaw.archives : [];
      const seenUrls = new Set();
      const latestUrls = [currentMonthUrl, ...archives.slice(-2).reverse()].filter(u => {
        const key = String(u || "").toLowerCase().replace(/\/+$/, "");
        if (!key || seenUrls.has(key)) return false;
        seenUrls.add(key);
        return true;
      }).slice(0, 2);

      const collected = [];
      let loadedAnyMonth = false;
      for (const aUrl of latestUrls) {
        const safeUrl = safeHttpsUrl(aUrl);
        if (!safeUrl) continue;
        try {
          const monthData = await fetchJson(safeUrl);
          loadedAnyMonth = true;
          if (monthData && Array.isArray(monthData.games)) {
            collected.push(...monthData.games);
          }
          if (collected.length >= MAX_RECENT_GAMES) break;
        } catch (err) {
          if (err && err.status === 429) throw err;
        }
      }

      if (token !== state.syncToken) return;

      recentGames = (loadedAnyMonth || state.username !== clean)
        ? parseRecentGames(collected, clean)
        : state.recentGames;
      state.username = typeof profileRaw.username === "string"
        ? profileRaw.username.toLowerCase()
        : clean;
      state.profile = {
        displayName: String(profileRaw.username || clean),
        title: typeof profileRaw.title === "string" ? profileRaw.title : "",
        avatar: safeHttpsUrl(profileRaw.avatar),
        url: safeHttpsUrl(profileRaw.url) || `https://www.chess.com/member/${encoded}`,
        followers: typeof profileRaw.followers === "number" ? profileRaw.followers : 0
      };
      state.stats = parseStats(statsRaw);
      state.recentGames = recentGames;
      pruneMovesKeyCache();
      state.lastSyncedAt = Date.now();
      state.loading = false;
      state.error = "";
      persist();
      render();
      if (!silent) toast(`Zsynchronizowano konto ${state.profile.displayName}`);
    } catch (err) {
      if (token !== state.syncToken) return;
      state.loading = false;
      if (err && err.status === 404) {
        state.error = `Nie znaleziono gracza „${clean}” na Chess.com.`;
      } else if (err && err.status === 429) {
        state.error = "Chess.com chwilowo ograniczył liczbę zapytań. Odczekaj chwilę i spróbuj ponownie.";
      } else if (err && err.name === "AbortError") {
        state.error = "Przekroczono czas odpowiedzi z Chess.com. Spróbuj ponownie.";
      } else {
        state.error = "Nie udało się połączyć z API Chess.com (sprawdź połączenie z internetem).";
      }
      render();
    }
  }

  function disconnectAccount() {
    state.syncToken++;
    state.username = "";
    state.profile = null;
    state.stats = null;
    state.recentGames = [];
    movesKeyCache.clear();
    state.lastSyncedAt = 0;
    state.loading = false;
    state.error = "";
    persist();
    const input = el("ccsync-usernameInput");
    if (input) input.value = "";
    render();
    toast("Odłączono konto Chess.com");
  }

  function copyPgn(pgn) {
    if (!pgn) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(pgn)
        .then(() => toast("Skopiowano PGN partii do schowka"))
        .catch(() => fallbackCopy(pgn));
      return;
    }
    fallbackCopy(pgn);
  }

  function fallbackCopy(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      toast("Skopiowano PGN partii do schowka");
    } catch (_) {
      toast("Nie udało się skopiować PGN");
    }
    document.body.removeChild(ta);
  }

  function openGameInAnalyzer(game) {
    if (!game || !game.pgn) return;
    const status = getGameAnalysisStatus(game);
    const goBtn = document.querySelector(".js-go-analysis");

    if (status && status.isMaxDepth && typeof AnalysisApp !== "undefined" && AnalysisApp.loadSavedGame) {
      if (goBtn) goBtn.click();
      AnalysisApp.loadSavedGame(status.id, { userColor: game.userColor });
      return;
    }

    if (goBtn) goBtn.click();

    setTimeout(() => {
      const modal = el("an-pgnModal");
      if (modal && !modal.classList.contains("open")) {
        el("an-btnOpenImport")?.click();
      }
      el("an-importError")?.classList.remove("show");
      el("an-importProgress")?.classList.remove("show");
      const pgnInput = el("an-pgnInput");
      if (!pgnInput) {
        copyPgn(game.pgn);
        toast("Skopiowano PGN — wklej go ręcznie w oknie importu");
        return;
      }
      pgnInput.value = game.pgn;
      pgnInput.dispatchEvent(new Event("input", { bubbles: true }));

      const pickBtn = el(game.userColor === "black" ? "an-btnPickBlack" : "an-btnPickWhite");
      if (pickBtn) pickBtn.click();
      const flipCb = el("an-importFlipBlack");
      if (flipCb) {
        flipCb.checked = game.userColor === "black";
        flipCb.dispatchEvent(new Event("change", { bubbles: true }));
      }
      toast(
        status
          ? `Wklejono PGN od nowa (poprzednio: ${status.depth === 0 ? "podgląd" : "głęb. " + status.depth}) — wybierz głębokość i kliknij „Wczytaj i przeanalizuj”`
          : "Wklejono partię z Chess.com — kliknij „Wczytaj i przeanalizuj”"
      );
    }, 60);
  }

  function render() {
    const badge = el("ccsync-statusBadge");
    const refreshBtn = el("ccsync-btnRefresh");
    const disconnectBtn = el("ccsync-btnDisconnect");
    const submitBtn = el("ccsync-btnSaveSync");
    const errBox = el("ccsync-error");
    const body = el("ccsync-body");
    const input = el("ccsync-usernameInput");
    if (!body) return;

    if (input && document.activeElement !== input && state.username && !input.value) {
      input.value = state.profile ? state.profile.displayName : state.username;
    }

    const hasAccount = Boolean(state.username);
    if (refreshBtn) {
      refreshBtn.style.display = hasAccount ? "" : "none";
      refreshBtn.disabled = state.loading;
    }
    if (disconnectBtn) {
      disconnectBtn.style.display = hasAccount ? "" : "none";
    }
    if (submitBtn) {
      submitBtn.disabled = state.loading;
      submitBtn.textContent = state.loading ? "⏳ Pobieranie..." : "🔄 Zapisz i synchronizuj";
    }

    if (badge) {
      badge.className = "ccsync-status-pill";
      if (state.loading) {
        badge.classList.add("is-loading");
        badge.textContent = "Synchronizacja...";
      } else if (state.error) {
        badge.classList.add("is-error");
        badge.textContent = "Błąd";
      } else if (state.profile) {
        badge.classList.add("is-connected");
        badge.textContent = `Połączono: ${state.profile.displayName}`;
      } else if (state.username) {
        badge.classList.add("is-connected");
        badge.textContent = `Zapisano: ${state.username}`;
      } else {
        badge.textContent = "Niepołączono";
      }
    }

    if (errBox) {
      if (state.error) {
        errBox.style.display = "block";
        errBox.textContent = state.error;
      } else {
        errBox.style.display = "none";
        errBox.textContent = "";
      }
    }

    if (!state.profile && !state.stats) {
      body.innerHTML = state.loading
        ? `<div class="ccsync-empty">Pobieram profil, rankingi oraz ostatnie partie z Chess.com…</div>`
        : `<div class="ccsync-empty">Wpisz swój nick z Chess.com powyżej — zostanie zapisany lokalnie w przeglądarce razem z aktualnymi rankingami i listą ostatnich partii gotowych do wrzucenia do Analizy Partii.</div>`;
      return;
    }

    const displayName = state.profile ? state.profile.displayName : state.username;
    const profileUrl = state.profile ? safeHttpsUrl(state.profile.url) : "";
    const avatarUrl = state.profile ? safeHttpsUrl(state.profile.avatar) : "";
    const avatarHtml = avatarUrl
      ? `<img class="ccsync-avatar" src="${esc(avatarUrl)}" alt="Awatar ${esc(displayName)}" loading="lazy" />`
      : `<div class="ccsync-avatar-fallback" aria-hidden="true">${esc(displayName.slice(0, 1).toUpperCase())}</div>`;
    const titleHtml = state.profile && state.profile.title
      ? `<span class="ccsync-title-tag">${esc(state.profile.title)}</span>`
      : "";
    const nameHtml = profileUrl
      ? `<a class="ccsync-user-link" href="${esc(profileUrl)}" target="_blank" rel="noopener noreferrer">${esc(displayName)} ↗</a>`
      : `<span class="ccsync-user-link">${esc(displayName)}</span>`;

    const ratingsHtml = TIME_CLASSES.map(tc => {
      const s = state.stats && state.stats[tc.key];
      if (!s) {
        return `
          <div class="ccsync-rate-card">
            <div class="ccsync-rate-label"><span>${tc.label}</span><span>${tc.icon}</span></div>
            <div class="ccsync-rate-val" style="color:var(--text-muted);">—</div>
            <div class="ccsync-rate-sub">Brak danych</div>
          </div>
        `;
      }
      const subText = tc.key === "tactics"
        ? (s.low !== null ? `Najniższy: ${s.low}` : "Najwyższy wynik")
        : `W/R/P: ${s.wins}/${s.draws}/${s.losses}${s.best ? ` · max ${s.best}` : ""}`;
      return `
        <div class="ccsync-rate-card">
          <div class="ccsync-rate-label"><span>${tc.label}</span><span>${tc.icon}</span></div>
          <div class="ccsync-rate-val">${esc(s.rating)}</div>
          <div class="ccsync-rate-sub">${esc(subText)}</div>
        </div>
      `;
    }).join("");

    let gamesHtml = "";
    if (!state.recentGames.length) {
      gamesHtml = `<div class="ccsync-empty">Brak niedawnych partii w publicznym archiwum Chess.com.</div>`;
    } else {
      const renderedRows = state.recentGames.map((g, idx) => {
        const status = getGameAnalysisStatus(g);
        const isMax = !!(status && status.isMaxDepth);
        const sideLabel = g.userColor === "white" ? "Białe" : "Czarne";
        const oppStr = g.oppRating ? `${g.oppName} (${g.oppRating})` : g.oppName;
        const accStr = g.accuracy !== null ? ` · Dokł. ${g.accuracy}%` : "";
        const dateStr = formatGameDate(g.endTime);
        const depthLabel = status ? (status.depth === 0 ? "Podgląd" : `Głęb. ${status.depth}`) : "";
        const statusPillHtml = status
          ? (isMax
              ? `<span class="ccsync-an-pill is-max" title="Przeanalizowana na maksymalnej głębokości (${esc(status.depth)})">✓ Maks. głęb. (${esc(status.depth)})</span>`
              : `<span class="ccsync-an-pill" title="Poprzednia analiza na niższej głębokości — kliknięcie Analizuj wklei PGN od nowa">✓ ${esc(depthLabel)}</span>`)
          : "";
        const analyzeBtnHtml = isMax
          ? `<button type="button" class="btn btn-teal ccsync-btn-sm" data-cc-analyze="${idx}" title="Otwórz zapisaną analizę (maks. głębokość ${esc(status.depth)})">✓ Otwórz analizę</button>`
          : `<button type="button" class="btn btn-primary ccsync-btn-sm" data-cc-analyze="${idx}" title="${status ? `Wklej PGN od nowa (poprzednio: ${depthLabel})` : "Wklej tę partię do Analizy Partii"}">🔍 Analizuj</button>`;

        return {
          isMax,
          html: `
            <div class="ccsync-game-row ${isMax ? "is-analyzed-max" : (status ? "is-analyzed" : "")}">
              <span class="ccsync-res-pill ${esc(g.resultKey)}">${esc(g.resultLabel)}</span>
              <div class="ccsync-game-players">
                <span class="ccsync-game-opp">vs ${esc(oppStr)} <span style="color:var(--text-muted); font-weight:600;">(${sideLabel})</span></span>
                <span class="ccsync-game-opening">${esc(g.opening || "Partia standardowa")}</span>
              </div>
              <div class="ccsync-game-meta">
                <span>${esc(g.timeClass)}${g.rated ? " · rankingowa" : " · towarzyska"}${esc(accStr)}</span>
                <span style="color:var(--text-muted);">${esc(dateStr)}</span>
                ${statusPillHtml}
              </div>
              <div class="ccsync-game-actions">
                <button type="button" class="btn ccsync-btn-sm" data-cc-copy="${idx}" title="Skopiuj zapis PGN">📋 PGN</button>
                ${analyzeBtnHtml}
              </div>
            </div>
          `
        };
      });
      const maxCount = renderedRows.filter(r => r.isMax).length;
      const countSuffix = maxCount > 0 ? ` · maks. głęb.: ${maxCount}` : "";

      gamesHtml = `
        <div class="ccsync-games-wrap">
          <div class="ccsync-section-title">Ostatnie partie na Chess.com (${state.recentGames.length}${countSuffix})</div>
          <div class="ccsync-games-list">
            ${renderedRows.map(r => r.html).join("")}
          </div>
        </div>
      `;
    }

    body.innerHTML = `
      <div class="ccsync-profile-bar">
        <div class="ccsync-profile-main">
          ${avatarHtml}
          <div class="ccsync-user-meta">
            <div class="ccsync-user-line">${titleHtml}${nameHtml}</div>
            <div class="ccsync-sync-time">Ostatnia synchronizacja: ${esc(formatSyncTime(state.lastSyncedAt))}</div>
          </div>
        </div>
      </div>
      <div class="ccsync-ratings-grid">${ratingsHtml}</div>
      ${gamesHtml}
    `;
  }

  function bindEvents() {
    el("ccsync-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const val = el("ccsync-usernameInput")?.value || "";
      syncAccount(val, false);
    });

    el("ccsync-btnRefresh")?.addEventListener("click", () => {
      if (state.username) syncAccount(state.username, false);
    });

    el("ccsync-btnDisconnect")?.addEventListener("click", disconnectAccount);

    el("ccsync-body")?.addEventListener("click", (e) => {
      const copyBtn = e.target.closest("[data-cc-copy]");
      if (copyBtn) {
        const g = state.recentGames[Number(copyBtn.dataset.ccCopy)];
        if (g) copyPgn(g.pgn);
        return;
      }
      const anBtn = e.target.closest("[data-cc-analyze]");
      if (anBtn) {
        const g = state.recentGames[Number(anBtn.dataset.ccAnalyze)];
        if (g) openGameInAnalyzer(g);
      }
    });
  }

  function init() {
    if (!el("st-chesscomPanel")) return;
    bindEvents();
    render();
    if (state.username && (!state.lastSyncedAt || Date.now() - state.lastSyncedAt > AUTO_REFRESH_MS)) {
      syncAccount(state.username, true);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

return {
    getUsername: () => state.username,
    refresh: () => (state.username ? syncAccount(state.username, false) : undefined),
    disconnect: disconnectAccount,
    hasDisplayedGame,
    refreshView: render
  };
})();
