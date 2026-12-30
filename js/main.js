// =========================================================================
// 6. ROUTER, STRONA GŁÓWNA, STATYSTYKI I KOPIA ZAPASOWA (js/main.js)
// =========================================================================
const AppRouter = (() => {
  "use strict";

  const VIEWS = {
    home: "homeView",
    analysis: "analysisView",
    trainer: "trainerView",
    stats: "statsView"
  };

  const DIFF_META = {
    1: { label: "🟢 Początkujący", cls: "diff-1" },
    2: { label: "🟡 Średniozaaw.", cls: "diff-2" },
    3: { label: "🔴 Zaawansowany", cls: "diff-3" }
  };

  let currentView = "home";
  let initialized = false;
  let recommendedOpeningId = null;

  const el = id => document.getElementById(id);

  function plPlural(n, one, few, many) {
    const abs = Math.abs(n);
    const mod10 = abs % 10;
    const mod100 = abs % 100;
    if (abs === 1) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
    return many;
  }

  function formatSavedDate(raw) {
    if (!raw) return "";
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return String(raw);
    return d.toLocaleDateString("pl-PL", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric"
    });
  }

  function switchView(viewKey) {
    if (!VIEWS[viewKey]) return;

    if (currentView === "analysis" && viewKey !== "analysis") {
      if (typeof AnalysisApp !== "undefined" && AnalysisApp.stopAutoplay) {
        AnalysisApp.stopAutoplay();
      }
    }
    if (currentView === "trainer" && viewKey !== "trainer") {
      if (typeof TrainerApp !== "undefined" && TrainerApp.clearBotTimer) {
        TrainerApp.clearBotTimer();
      }
    }

    currentView = viewKey;
    for (const [key, domId] of Object.entries(VIEWS)) {
      const node = el(domId);
      if (node) node.classList.toggle("active", key === viewKey);
    }

    if (viewKey === "home" || viewKey === "stats") {
      refreshDashboards();
    } else if (viewKey === "trainer") {
      if (typeof TrainerApp !== "undefined" && TrainerApp.resumeBotIfNeeded) {
        TrainerApp.resumeBotIfNeeded();
      }
    }

    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function goHome() {
    switchView("home");
  }

  function goAnalysis() {
    switchView("analysis");
  }

  function goTrainer() {
    switchView("trainer");
  }

  function goStats() {
    switchView("stats");
  }

  function openInTrainer(openingId, mode = "train") {
    switchView("trainer");
    if (typeof TrainerApp !== "undefined" && TrainerApp.loadOpening) {
      TrainerApp.loadOpening(openingId, mode);
    }
  }

  function renderHomeDashboard() {
    // 1. Karta: Analiza Partii
    const anSummary = (typeof AnalysisApp !== "undefined" && AnalysisApp.getSummaryForHome)
      ? AnalysisApp.getSummaryForHome()
      : null;

    const anStatus = el("homeAnalysisStatus");
    const anSub = el("homeAnalysisSub");
    const anAcc = el("homeAnalysisAcc");

    if (anSummary) {
      if (anStatus) anStatus.textContent = anSummary.title || "Wczytana partia";
      if (anSub) anSub.textContent = anSummary.opening || "";
      if (anAcc) anAcc.textContent = anSummary.accText || "";
    } else {
      if (anStatus) anStatus.textContent = "Brak wczytanej partii";
      if (anSub) anSub.textContent = "Wklej PGN lub sprawdź przykładową partię";
      if (anAcc) anAcc.textContent = "";
    }

    // 2. Karta: Trener Otwarć
    const trSummary = (typeof TrainerApp !== "undefined" && TrainerApp.getSummaryForHome)
      ? TrainerApp.getSummaryForHome()
      : { total: 0, mastered: 0, pct: 0, streak: 0, bestStreak: 0, nextRecommendation: null };

    const trBadge = el("homeTrainerBadge");
    const trProgText = el("homeTrainerProgressText");
    const trProgFill = el("homeTrainerProgressFill");
    const trStreak = el("homeTrainerStreak");
    const trCount = el("homeTrainerCount");

    if (trBadge) {
      trBadge.textContent = trSummary.total > 0
        ? `ECO (${trSummary.total} ${plPlural(trSummary.total, "linia", "linie", "linii")})`
        : "Repertuar ECO";
    }
    if (trProgText) {
      trProgText.textContent = `${trSummary.mastered} / ${trSummary.total} ${plPlural(trSummary.total, "linia", "linie", "linii")}`;
    }
    if (trProgFill) {
      trProgFill.style.width = `${trSummary.pct}%`;
    }
    if (trStreak) {
      trStreak.textContent = `🔥 ${trSummary.streak}`;
    }
    if (trCount) {
      trCount.textContent = `${trSummary.pct}%`;
    }

    // 3. Karta: Statystyki
    const stData = (typeof AnalysisApp !== "undefined" && AnalysisApp.getStatsData)
      ? AnalysisApp.getStatsData()
      : { games: [], gamesCount: 0, ratedGamesCount: 0, avgElo: null, avgAcc: null, totalFixedErrors: 0, totalErrorsAllGames: 0 };

    const stBadge = el("homeStatsBadge");
    const stAvgElo = el("homeStatsAvgElo");
    const stFixed = el("homeStatsFixed");
    const stStreak = el("homeStatsStreak");

    if (stBadge) {
      stBadge.textContent = `${stData.gamesCount} ${plPlural(stData.gamesCount, "partia", "partie", "partii")}`;
    }
    if (stAvgElo) {
      stAvgElo.textContent = stData.avgElo !== null ? `~${stData.avgElo} Elo` : "—";
    }
    if (stFixed) {
      stFixed.textContent = String(stData.totalFixedErrors);
    }
    if (stStreak) {
      stStreak.textContent = `🔥 ${trSummary.streak}`;
    }
  }

  function renderStatsGamesList(games) {
    const badge = el("st-gamesCountBadge");
    const listEl = el("st-gamesList");
    if (badge) {
      badge.textContent = `${games.length} ${plPlural(games.length, "partia", "partie", "partii")}`;
    }
    if (!listEl) return;

    if (!games || games.length === 0) {
      listEl.innerHTML = `
        <div style="padding:28px 18px; text-align:center; color:var(--text-muted); font-size:13px;">
          Brak zapisanych partii. Kliknij <strong>„Wklej nową partię (PGN)”</strong>, aby przeanalizować pierwszą grę i zacząć budować historię.
        </div>
      `;
      return;
    }

    listEl.innerHTML = games.map(g => {
      const idEsc = SharedUtils.escapeHtml(g.id || "");
      const whiteEsc = SharedUtils.escapeHtml(g.white || "Białe");
      const blackEsc = SharedUtils.escapeHtml(g.black || "Czarne");
      const openingLabel = g.openingName
        ? `${g.openingEco ? SharedUtils.escapeHtml(g.openingEco) + " " : ""}${SharedUtils.escapeHtml(g.openingName)}`
        : `${Number(g.movesCount) || 0} ${plPlural(Number(g.movesCount) || 0, "półruch", "półruchy", "półruchów")}`;
      const sideLabel = g.userSide === BLACK ? "Czarne" : "Białe";
      const dateStr = formatSavedDate(g.date || g.savedAt || g.createdAt);
      const fixedCnt = Array.isArray(g.fixedErrorMoves) ? g.fixedErrorMoves.length : 0;
      const errDenom = fixedCnt > (g.totalErrorsUser || 0) ? (g.totalErrorsAll || fixedCnt) : (g.totalErrorsUser || 0);
      const eloStr = typeof g.eloUser === "number" && Number.isFinite(g.eloUser) ? `~${g.eloUser} Elo` : "Brak Elo";
      const accStr = typeof g.accuracyUser === "number" && Number.isFinite(g.accuracyUser) ? `${g.accuracyUser.toFixed(1)}%` : "—";
      const depthStr = typeof g.depth === "number" ? (g.depth === 0 ? "Podgląd" : `Głęb. ${g.depth}`) : "";
      const resultBadge = g.result ? `<span class="cat-tag">${SharedUtils.escapeHtml(g.result)}</span>` : "";

      return `
        <div class="stats-game-row" style="display:flex; align-items:center; justify-content:space-between; gap:12px; padding:12px 14px; border-bottom:1px solid rgba(255,255,255,0.07); flex-wrap:wrap;">
          <div style="display:flex; flex-direction:column; gap:4px; min-width:220px; flex:1;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <strong style="font-size:13.5px;">${whiteEsc} – ${blackEsc}</strong>
              ${resultBadge}
              <span class="cat-tag">Strona: ${sideLabel}</span>
              ${depthStr ? `<span style="font-size:11px; color:var(--text-muted);">${depthStr}</span>` : ""}
              ${dateStr ? `<span style="font-size:11px; color:var(--text-muted);">${SharedUtils.escapeHtml(dateStr)}</span>` : ""}
            </div>
            <div style="font-size:12px; color:var(--text-muted);">${openingLabel}</div>
          </div>

          <div style="display:flex; align-items:center; gap:14px; flex-wrap:wrap; font-family:var(--mono); font-size:12px;">
            <span title="Szacowany ranking w tej partii" style="color:#a8d2ff; font-weight:800;">${eloStr}</span>
            <span title="Dokładność wybranej strony" style="color:var(--accent); font-weight:700;">${accStr}</span>
            <span title="Poprawione błędy / wszystkie błędy" style="color:var(--warn);">🛠️ ${fixedCnt}/${errDenom}</span>
          </div>

          <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
            <button type="button" class="btn btn-primary" style="min-height:30px; padding:4px 10px; font-size:11.5px;" data-load-game="${idEsc}">Wczytaj</button>
            <button type="button" class="btn" style="min-height:30px; padding:4px 9px; font-size:11.5px;" data-delete-game="${idEsc}" title="Usuń partię z historii">🗑️</button>
          </div>
        </div>
      `;
    }).join("");
  }

  function renderStatsNextOpening(rec) {
    const card = el("st-nextOpeningCard");
    const badge = el("st-nextBadge");
    const lastInfo = el("st-lastMasteredInfo");
    const ecoEl = el("st-nextEco");
    const nameEl = el("st-nextName");
    const catEl = el("st-nextCat");
    const diffEl = el("st-nextDiff");
    const descEl = el("st-nextDesc");
    const jumpBtn = el("st-btnJumpNextOpening");

    if (!rec || !rec.nextOp) {
      recommendedOpeningId = null;
      if (card) card.style.opacity = "0.7";
      if (badge) badge.textContent = "Brak bazy";
      if (lastInfo) lastInfo.textContent = "Brak załadowanych otwarć";
      if (ecoEl) ecoEl.textContent = "—";
      if (nameEl) nameEl.textContent = "Najpierw wygeneruj bazę Lichess (js/openings-lichess-data.js)";
      if (catEl) catEl.textContent = "";
      if (diffEl) {
        diffEl.className = "diff-badge diff-1";
        diffEl.textContent = "";
      }
      if (descEl) descEl.textContent = "Po załadowaniu pliku z bazą ECO pojawi się tu kolejne zalecane otwarcie.";
      if (jumpBtn) jumpBtn.disabled = true;
      return;
    }

    const { lastOp, nextOp, reason } = rec;
    recommendedOpeningId = nextOp.id;
    if (card) card.style.opacity = "1";
    if (jumpBtn) jumpBtn.disabled = false;

    const badgeLabels = {
      first: "Pierwsze otwarcie",
      "next-variant": "Następny wariant",
      "next-opening": "Następne otwarcie",
      "all-mastered": "Powtórka repertuaru"
    };
    if (badge) badge.textContent = badgeLabels[reason] || "Zalecane otwarcie";
    if (lastInfo) {
      lastInfo.textContent = lastOp
        ? `Ostatnio opanowane: ${lastOp.eco} ${lastOp.name}`
        : "Ostatnio opanowane: brak";
    }
    if (ecoEl) ecoEl.textContent = nextOp.eco || "A00";
    if (nameEl) nameEl.textContent = nextOp.name || "";
    if (catEl) catEl.textContent = nextOp.category || "";

    const dm = DIFF_META[nextOp.diff || 1] || DIFF_META[1];
    if (diffEl) {
      diffEl.className = `diff-badge ${dm.cls}`;
      diffEl.textContent = dm.label;
    }
    if (descEl) descEl.textContent = nextOp.desc || "";
  }

  function renderStatsDashboard() {
    const stData = (typeof AnalysisApp !== "undefined" && AnalysisApp.getStatsData)
      ? AnalysisApp.getStatsData()
      : { games: [], gamesCount: 0, ratedGamesCount: 0, avgElo: null, avgAcc: null, totalFixedErrors: 0, totalErrorsAllGames: 0 };

    const trSummary = (typeof TrainerApp !== "undefined" && TrainerApp.getSummaryForHome)
      ? TrainerApp.getSummaryForHome()
      : { total: 0, mastered: 0, pct: 0, streak: 0, bestStreak: 0, nextRecommendation: null };

    // KPI: Średnie Elo
    const eloEl = el("st-kpiAvgElo");
    const eloSub = el("st-kpiEloSub");
    if (eloEl) eloEl.textContent = stData.avgElo !== null ? `~${stData.avgElo}` : "—";
    if (eloSub) {
      if (stData.ratedGamesCount > 0) {
        const accPart = stData.avgAcc !== null ? ` • średnia dokładność ${stData.avgAcc.toFixed(1)}%` : "";
        eloSub.textContent = `Na podstawie ${stData.ratedGamesCount} ${plPlural(stData.ratedGamesCount, "partii", "partii", "partii")}${accPart}`;
      } else {
        eloSub.textContent = "Przeanalizuj pierwszą partię, aby wyliczyć średni ranking.";
      }
    }

    // KPI: Poprawione błędy
    const fixedEl = el("st-kpiFixedTotal");
    const fixedSub = el("st-kpiFixedSub");
    const fixedBar = el("st-kpiFixedBar");
    const fixedPct = stData.totalErrorsAllGames > 0
      ? Math.min(100, Math.round((stData.totalFixedErrors / stData.totalErrorsAllGames) * 100))
      : 0;
    if (fixedEl) fixedEl.textContent = String(stData.totalFixedErrors);
    if (fixedSub) {
      fixedSub.textContent = `Ze wszystkich wgranych partii (${stData.totalErrorsAllGames} ${plPlural(stData.totalErrorsAllGames, "błąd", "błędy", "błędów")})`;
    }
    if (fixedBar) fixedBar.style.width = `${fixedPct}%`;

    // KPI: Opanowane otwarcia
    const mastEl = el("st-kpiMastered");
    const mastSub = el("st-kpiMasteredSub");
    const mastBar = el("st-kpiMasteredBar");
    if (mastEl) mastEl.textContent = `${trSummary.mastered} / ${trSummary.total}`;
    if (mastSub) mastSub.textContent = `${trSummary.pct}% repertuaru ECO`;
    if (mastBar) mastBar.style.width = `${trSummary.pct}%`;

    // KPI: Streak
    const streakEl = el("st-kpiStreak");
    const streakSub = el("st-kpiStreakSub");
    if (streakEl) streakEl.textContent = `🔥 ${trSummary.streak}`;
    if (streakSub) streakSub.textContent = `Najdłuższa seria: 🔥 ${trSummary.bestStreak}`;

    renderStatsNextOpening(trSummary.nextRecommendation);
    renderStatsGamesList(stData.games);
    if (typeof ChessComSync !== "undefined" && ChessComSync.refreshView) {
      ChessComSync.refreshView();
    }
  }

  function refreshDashboards() {
    if (!initialized) return;
    renderHomeDashboard();
    renderStatsDashboard();
  }

  function exportBackup() {
    const payload = {
      app: "CentrumSzachowe",
      version: 1,
      exportedAt: new Date().toISOString(),
      analysis: (typeof AnalysisApp !== "undefined" && AnalysisApp.exportState) ? AnalysisApp.exportState() : { games: [] },
      trainer: (typeof TrainerApp !== "undefined" && TrainerApp.exportState) ? TrainerApp.exportState() : {}
    };
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const datePart = new Date().toISOString().slice(0, 10);
    const a = document.createElement("a");
    a.href = url;
    a.download = `centrum-szachowe-backup-${datePart}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    SharedUtils.showToast("Wyeksportowano kopię zapasową JSON.");
  }

  async function handleImportBackupFile(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Nieprawidłowa struktura pliku JSON.");
      }

      let importedAny = false;
      if (parsed.analysis && typeof AnalysisApp !== "undefined" && AnalysisApp.importState) {
        AnalysisApp.importState(parsed.analysis);
        importedAny = true;
      }
      if (parsed.trainer && typeof TrainerApp !== "undefined" && TrainerApp.importState) {
        TrainerApp.importState(parsed.trainer);
        importedAny = true;
      }

      if (!importedAny) {
        throw new Error("Plik nie zawiera danych Analizy ani Trenera.");
      }

      refreshDashboards();
      SharedUtils.showToast("Wczytano kopię zapasową statystyk i historii.");
    } catch (err) {
      SharedUtils.showToast(`Błąd importu JSON: ${err.message || "nieprawidłowy plik"}`);
    }
  }

  function jumpToRecommendedOpening() {
    if (!recommendedOpeningId) {
      goTrainer();
      return;
    }
    openInTrainer(recommendedOpeningId, "train");
  }

  function bindEvents() {
    // Globalne przyciski paska nawigacji
    document.addEventListener("click", e => {
      if (e.target.closest(".js-go-home")) { goHome(); return; }
      if (e.target.closest(".js-go-analysis")) { goAnalysis(); return; }
      if (e.target.closest(".js-go-trainer")) { goTrainer(); return; }
      if (e.target.closest(".js-go-stats")) { goStats(); return; }
    });

    // Strona główna
    el("homeGoAnalysis")?.addEventListener("click", goAnalysis);
    el("homeQuickImport")?.addEventListener("click", () => {
      goAnalysis();
      if (typeof AnalysisApp !== "undefined" && AnalysisApp.openImportModal) {
        AnalysisApp.openImportModal();
      }
    });
    el("homeGoTrainer")?.addEventListener("click", goTrainer);
    el("homeQuickRandom")?.addEventListener("click", () => {
      goTrainer();
      if (typeof TrainerApp !== "undefined" && TrainerApp.pickRandomOpening) {
        TrainerApp.pickRandomOpening();
      }
    });
    el("homeGoStats")?.addEventListener("click", goStats);

    // Statystyki: nowa partia, zalecane otwarcie, kopia zapasowa
    el("st-btnNewGame")?.addEventListener("click", () => {
      goAnalysis();
      if (typeof AnalysisApp !== "undefined" && AnalysisApp.openImportModal) {
        AnalysisApp.openImportModal();
      }
    });

    el("st-btnJumpNextOpening")?.addEventListener("click", e => {
      e.stopPropagation();
      jumpToRecommendedOpening();
    });

    el("st-nextOpeningCard")?.addEventListener("click", jumpToRecommendedOpening);
    el("st-nextOpeningCard")?.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        jumpToRecommendedOpening();
      }
    });

    el("st-btnExportBackup")?.addEventListener("click", exportBackup);
    el("st-btnImportBackup")?.addEventListener("click", () => {
      el("st-importFileInput")?.click();
    });
    el("st-importFileInput")?.addEventListener("change", e => {
      const input = e.target;
      const file = input.files && input.files[0];
      if (file) handleImportBackupFile(file);
      input.value = "";
    });

    // Statystyki: akcje na liście zapisanych partii
    el("st-gamesList")?.addEventListener("click", e => {
      const loadBtn = e.target.closest("[data-load-game]");
      if (loadBtn) {
        const gameId = loadBtn.dataset.loadGame;
        goAnalysis();
        if (typeof AnalysisApp !== "undefined" && AnalysisApp.loadSavedGame) {
          AnalysisApp.loadSavedGame(gameId);
        }
        return;
      }

      const delBtn = e.target.closest("[data-delete-game]");
      if (delBtn) {
        const gameId = delBtn.dataset.deleteGame;
        if (window.confirm("Usunąć tę partię z historii statystyk?")) {
          if (typeof AnalysisApp !== "undefined" && AnalysisApp.deleteSavedGame) {
            AnalysisApp.deleteSavedGame(gameId);
          }
          refreshDashboards();
        }
      }
    });

    // Globalna obsługa klawiatury dla aktywnego modułu
    document.addEventListener("keydown", e => {
      if (currentView === "analysis" && typeof AnalysisApp !== "undefined" && AnalysisApp.handleKeydown) {
        AnalysisApp.handleKeydown(e);
      } else if (currentView === "trainer" && typeof TrainerApp !== "undefined" && TrainerApp.handleKeydown) {
        TrainerApp.handleKeydown(e);
      }
    });
  }

  function init() {
    if (initialized) return;
    bindEvents();

    if (typeof AnalysisApp !== "undefined" && AnalysisApp.init) {
      AnalysisApp.init();
    }
    if (typeof TrainerApp !== "undefined" && TrainerApp.init) {
      TrainerApp.init();
    }

    initialized = true;
    refreshDashboards();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  return {
    init,
    goHome,
    goAnalysis,
    goTrainer,
    goStats,
    openInTrainer,
    refreshDashboards
  };
})();
