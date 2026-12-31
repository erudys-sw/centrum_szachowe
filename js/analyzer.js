    // =========================================================================
    // 4. MODUŁ ANALIZY PARTII (#analysisView)
    // =========================================================================
    const AnalysisApp = (() => {
      const SAMPLE_PGN = `[Event "Partia Operowa w Paryżu"]
[Site "Paryż"]
[Date "1858.11.02"]
[White "Paul Morphy"]
[Black "Książę Brunszwicki & Hrabia Isouard"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;

      const CATEGORIES = {
        book:       { label: "Teoria",         sym: "book", color: "#a88865", bg: "rgba(168, 136, 101, 0.22)" },
        brilliant:  { label: "Genialny",       sym: "!!",   color: "#1baca6", bg: "rgba(27, 172, 166, 0.24)" },
        great:      { label: "Świetny",        sym: "!",    color: "#5c8bb0", bg: "rgba(92, 139, 176, 0.24)" },
        best:       { label: "Najlepszy",      sym: "★",    color: "#96bc4b", bg: "rgba(150, 188, 75, 0.22)" },
        excellent:  { label: "Znakomity",      sym: "✓",    color: "#81b64c", bg: "rgba(129, 182, 76, 0.18)" },
        good:       { label: "Dobry",          sym: "✓",    color: "#6b9342", bg: "rgba(107, 147, 66, 0.18)" },
        inaccuracy: { label: "Niedokładność",  sym: "?!",   color: "#f7c631", bg: "rgba(247, 198, 49, 0.2)" },
        mistake:    { label: "Błąd",           sym: "?",     color: "#ffa459", bg: "rgba(255, 164, 89, 0.22)" },
        miss:       { label: "Przeoczenie",    sym: "wrong", color: "#ff7769", bg: "rgba(255, 119, 105, 0.24)" },
        blunder:    { label: "Gruby błąd",     sym: "??",    color: "#ca3431", bg: "rgba(202, 52, 49, 0.25)" }
      };

      const STORAGE_KEY = "chess_hub_analysis_v1";
      const el = id => document.getElementById(id);

      const savedStore = (() => {
        try {
          const raw = localStorage.getItem(STORAGE_KEY);
          const parsed = raw ? JSON.parse(raw) : null;
          return parsed && Array.isArray(parsed.games) ? parsed : { games: [] };
        } catch (_) { return { games: [] }; }
      })();

      let savedGames = savedStore.games;

function persistGames() {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify({ games: savedGames }));
        } catch (_) {
          // Przy braku miejsca w localStorage usuń najstarsze cache analizy, zachowując statystyki
          for (let i = savedGames.length - 1; i >= 0; i--) {
            if (savedGames[i] && savedGames[i].analysisCache) {
              delete savedGames[i].analysisCache;
              try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify({ games: savedGames }));
                break;
              } catch (__) {}
            }
          }
        }
        if (typeof AppRouter !== "undefined" && AppRouter.refreshDashboards) {
          AppRouter.refreshDashboards();
        }
      }

      function normalizePgnKey(pgn) {
        return String(pgn || "").replace(/\s+/g, " ").trim();
      }

      function getMovesSignature(parsedMoves) {
        return Array.isArray(parsedMoves)
          ? parsedMoves.map(m => m.san).join(" ").trim()
          : "";
      }

      function getSavedGameKey(game) {
        if (!game) return "";
        if (typeof game.movesKey === "string" && game.movesKey.trim()) {
          return game.movesKey.trim();
        }
        if (typeof game.pgn === "string" && game.pgn.trim()) {
          try {
            return getMovesSignature(parsePgnText(game.pgn).parsedMoves);
          } catch (_) {
            return normalizePgnKey(game.pgn);
          }
        }
        return "";
      }

      function getMaxImportDepth() {
        const sel = el("an-importDepth");
        if (sel && sel.options && sel.options.length > 0) {
          let maxD = -Infinity;
          for (const opt of sel.options) {
            const v = parseInt(opt.value, 10);
            if (Number.isFinite(v) && v > maxD) maxD = v;
          }
          if (maxD > 0) return maxD;
        }
        return 5;
      }

      function getPgnMovesKey(pgn) {
        if (typeof pgn !== "string" || !pgn.trim()) return "";
        try {
          return getMovesSignature(parsePgnText(pgn).parsedMoves);
        } catch (_) {
          return "";
        }
      }

      function findSavedGameRecord(pgn, knownMovesKey = "") {
        const movesKey = knownMovesKey || getPgnMovesKey(pgn);
        const normPgn = normalizePgnKey(pgn);
        let best = null;
        for (const g of savedGames) {
          const savedKey = getSavedGameKey(g);
          const isMatch = (movesKey && savedKey === movesKey) || (normPgn && normalizePgnKey(g.pgn) === normPgn);
          if (!isMatch) continue;
          if (!best) {
            best = g;
            continue;
          }
          const dG = typeof g.depth === "number" ? g.depth : -1;
          const dBest = typeof best.depth === "number" ? best.depth : -1;
          if (dG > dBest || (dG === dBest && (g.savedAt || 0) > (best.savedAt || 0))) {
            best = g;
          }
        }
        return best;
      }

      function getSavedGameStatus(pgn, knownMovesKey = "") {
        const g = findSavedGameRecord(pgn, knownMovesKey);
        if (!g) return null;
        const maxDepth = getMaxImportDepth();
        const depth = typeof g.depth === "number" ? g.depth : 0;
        return {
          id: g.id,
          depth,
          maxDepth,
          isMaxDepth: depth >= maxDepth,
          hasCache: !!(g.analysisCache && g.analysisCache.v === 1 && Array.isArray(g.analysisCache.moves)),
          userSide: g.userSide === BLACK ? BLACK : WHITE
        };
      }

      function packMove(m) {
        return m ? [m.from, m.to, m.promo || 0] : null;
      }

      function matchLegalMove(pos, packed) {
        if (!Array.isArray(packed) || packed.length < 2) return null;
        const from = packed[0], to = packed[1], promo = packed[2] || 0;
        const legal = pos.generateLegalMoves(false);
        return legal.find(x => x.from === from && x.to === to && (x.promo || 0) === promo) || null;
      }

      function serializeAnalysisCache(analyzedMoves, depth) {
        return {
          v: 1,
          depth,
          moves: analyzedMoves.map(rec => ({
            eb: rec.evalBefore,
            mb: rec.mateBefore ?? null,
            ea: rec.evalAfter,
            ma: rec.mateAfter ?? null,
            bm: packMove(rec.bestMove),
            bs: rec.bestSan || null,
            pv: Array.isArray(rec.pvMoves) ? rec.pvMoves.map(packMove).filter(Boolean) : [],
            ps: Array.isArray(rec.pvSans) ? rec.pvSans : [],
            wl: Math.round((rec.wpLoss || 0) * 100) / 100,
            cl: Math.round((rec.cpLoss || 0) * 10) / 10,
            og: rec.onlyMoveGap || 0,
            ow: Math.round((rec.onlyMoveWpGap || 0) * 100) / 100,
            c: rec.category,
            a: Math.round((rec.accuracy || 0) * 100) / 100
          }))
        };
      }

      function restoreMovesFromCache(parsed, cache) {
        if (!cache || cache.v !== 1 || !Array.isArray(cache.moves)) return null;
        const { positions, parsedMoves } = parsed;
        if (cache.moves.length !== parsedMoves.length) return null;

        const restored = [];
        for (let i = 0; i < parsedMoves.length; i++) {
          const pm = parsedMoves[i];
          const cm = cache.moves[i];
          if (!cm || typeof cm !== "object") return null;

          const posBefore = positions[i];
          const posAfter = positions[i + 1];
          const bestMove = cm.bm ? matchLegalMove(posBefore, cm.bm) : null;

          const pvMoves = [];
          if (Array.isArray(cm.pv) && cm.pv.length > 0) {
            const sim = posBefore.clone();
            for (let j = 0; j < cm.pv.length; j++) {
              const mv = matchLegalMove(sim, cm.pv[j]);
              if (!mv) break;
              pvMoves.push(mv);
              sim.makeMove(mv);
            }
          }

          const bookMatches = OpeningBook.getMatchesAtHash(posAfter.hash);
          const nonTrapBookMatches = bookMatches.filter(m => m.category !== "Pułapki");
          const openingMatch = nonTrapBookMatches.length > 0
            ? nonTrapBookMatches[0]
            : (bookMatches.length > 0 ? bookMatches[0] : null);

          const rec = {
            ply: i + 1,
            side: pm.side,
            san: pm.san,
            move: pm.move,
            evalBefore: typeof cm.eb === "number" ? cm.eb : 0,
            mateBefore: cm.mb ?? null,
            evalAfter: typeof cm.ea === "number" ? cm.ea : 0,
            mateAfter: cm.ma ?? null,
            bestMove,
            bestSan: cm.bs || (bestMove ? posBefore.moveToSan(bestMove) : null),
            pvMoves,
            pvSans: Array.isArray(cm.ps) ? cm.ps : [],
            wpLoss: typeof cm.wl === "number" ? cm.wl : 0,
            cpLoss: typeof cm.cl === "number" ? cm.cl : 0,
            onlyMoveGap: typeof cm.og === "number" ? cm.og : 0,
            onlyMoveWpGap: typeof cm.ow === "number" ? cm.ow : 0,
            openingMatch,
            category: cm.c && CATEGORIES[cm.c] ? cm.c : "good",
            accuracy: typeof cm.a === "number" ? cm.a : 0
          };
          rec.note = buildMoveNote(rec, rec.category);
          restored.push(rec);
        }
        return restored;
      }

      const state = {
        positions: [new Position()],
        moves: [], // [{ ply, side, san, move, evalBefore, evalAfter, mateAfter, bestMove, bestSan, pvMoves, pvSans, category, accuracy, wpLoss, note, openingMatch }]
        headers: { White: "Białe", Black: "Czarne", Result: "*", Event: "" },
        rawPgn: "",
        currentGameId: null,
        currentDepth: null,
        currentPly: 0,
        flipped: false,
        showArrow: true,
        soundEnabled: true,
        playTimer: null,
        userSide: WHITE,
        detectedOpening: null, // { line, matchedPly }
        accuracy: { white: null, black: null, eloWhite: null, eloBlack: null },
        variant: null, // { basePly, title, note, positions: [], moves: [], step: 0, evalWhite: 0, mateIn: null }
        engineResult: null,
        showEngineArrow: false,
        analyzing: false,
        cancelToken: 0,
        drill: {
          active: false,
          sideFilter: WHITE,     // WHITE | BLACK | "both"
          scopeFilter: "errors", // "errors" (domyślnie) | "all" (dobre i gorsze)
          items: [],             // [{ moveIndex, status, attempts, solvedPos, solvedMove, solvedSan, solvedEval, solvedMate }]
          index: 0,
          correctSq: -1,
          wrongSq: -1,
          hintLevel: 0,          // 0 = brak, 1 = pole startowe, 2 = strzałka
          viewingGameMove: false,
          pendingPromo: null,
          drag: null,
          feedback: { type: "normal", text: "", actions: [] }
        },
        autoAnalyze: (() => {
          try { return localStorage.getItem("chess_hub_auto_analyze_v1") === "1"; }
          catch (_) { return false; }
        })(),
        reviewUi: {
          selectedSq: -1,
          pendingPromo: null,
          drag: null
        },
        userDraw: {
          marks: new Set(),      // pola zaznaczone na czerwono (kliknięcie PPM)
          arrows: new Map(),     // "from-to" -> { from, to } (przeciągnięcie PPM)
          rightDrag: null        // { fromSq, toSq } podgląd w trakcie przeciągania
        }
      };

      let variantReqToken = 0;
      let engineReqToken = 0;
      let drillReqToken = 0;
      let drillBusy = false;

      function resetAsyncUiButtons() {
        const deepVarBtn = el("an-btnDeepenVariant");
        if (deepVarBtn) {
          deepVarBtn.disabled = false;
          deepVarBtn.textContent = "⚡ Pogłęb wariant (głęb. 5)";
        }
        const deepDrillBtn = el("an-drillVarDeepen");
        if (deepDrillBtn) {
          deepDrillBtn.disabled = false;
          deepDrillBtn.textContent = "⚡ Pogłęb";
        }
        const runEngBtn = el("an-btnRunEngine");
        if (runEngBtn) runEngBtn.disabled = false;
        const drillAnBtn = el("an-drillBtnAnalyze");
        if (drillAnBtn) {
          const item = state.drill.items[state.drill.index];
          drillAnBtn.disabled = state.drill.active && (!item || item.status === "pending" || state.drill.viewingGameMove);
          drillAnBtn.textContent = "🔍 Analizuj pozycję";
        }
        const drillEngSt = el("an-drillEngineStatus");
        if (drillEngSt) drillEngSt.textContent = "";
      }

      function cancelDrillPending() {
        drillReqToken++;
        drillBusy = false;
        const deepenBtn = el("an-drillVarDeepen");
        if (deepenBtn) {
          deepenBtn.disabled = false;
          deepenBtn.textContent = "⚡ Pogłęb";
        }
      }

      function sqName(sq) {
        return "abcdefgh"[sq & 7] + (8 - (sq >> 3));
      }

      function getCurrentPosition() {
        if (state.drill.active) {
          const item = state.drill.items[state.drill.index];
          if (!item) return state.positions[0];
          if (item.solvedPos) {
            if (state.drill.viewingGameMove) return state.positions[item.moveIndex + 1];
            if (item.variant) return item.variant.positions[item.variant.step] || item.solvedPos;
            return item.solvedPos;
          }
          return state.positions[item.moveIndex];
        }
        if (state.variant) return state.variant.positions[state.variant.step];
        return state.positions[state.currentPly];
      }

      function getBadgeHtml(catKey, isBoard = false) {
        const c = CATEGORIES[catKey] || CATEGORIES.good;
        const inner = c.sym === "book"
          ? BADGE_SVGS.book
          : (c.sym === "✓" ? BADGE_SVGS.check : (c.sym === "wrong" ? BADGE_SVGS.wrong : c.sym));
        const cls = isBoard ? "board-badge" : "badge-icon";
        const textStyle = catKey === "inaccuracy" ? "color:#1b1a18;" : "";
        return `<span class="${cls}" style="background:${c.color};${textStyle}" title="${c.label}">${inner}</span>`;
      }

      function computeCaptured(pos) {
        const startCount = { 1: 8, 2: 2, 3: 2, 4: 2, 5: 1, 9: 8, 10: 2, 11: 2, 12: 2, 13: 1 };
        const curCount = {};
        let matW = 0, matB = 0;
        for (let sq = 0; sq < 64; sq++) {
          const pc = pos.board[sq];
          if (!pc) continue;
          curCount[pc] = (curCount[pc] || 0) + 1;
          const pt = pieceType(pc);
          if (pieceColor(pc) === WHITE) matW += PIECE_MAT_VAL[pt];
          else matB += PIECE_MAT_VAL[pt];
        }
        // Białe zbite (do pokazania przy Czarnych) i Czarne zbite (do pokazania przy Białych)
        const whiteLost = [], blackLost = [];
        [5, 4, 3, 2, 1].forEach(pt => {
          const wPc = makePiece(WHITE, pt), bPc = makePiece(BLACK, pt);
          const wMissing = Math.max(0, (startCount[wPc] || 0) - (curCount[wPc] || 0));
          const bMissing = Math.max(0, (startCount[bPc] || 0) - (curCount[bPc] || 0));
          for (let i = 0; i < wMissing; i++) whiteLost.push(CAPTURED_UNICODE[wPc]);
          for (let i = 0; i < bMissing; i++) blackLost.push(CAPTURED_UNICODE[bPc]);
        });
        return {
          capturedByWhite: blackLost.join(""),
          capturedByBlack: whiteLost.join(""),
          diffWhite: matW - matB
        };
      }

      function renderPlayerBars() {
        const pos = getCurrentPosition();
        const cap = computeCaptured(pos);
        const topIsWhite = state.flipped;
        const topName = topIsWhite ? (state.headers.White || "Białe") : (state.headers.Black || "Czarne");
        const botName = topIsWhite ? (state.headers.Black || "Czarne") : (state.headers.White || "Białe");

        el("an-topName").textContent = topName;
        el("an-bottomName").textContent = botName;
        el("an-topAvatar").className = "player-avatar " + (topIsWhite ? "avatar-white" : "avatar-black");
        el("an-topAvatar").textContent = topIsWhite ? "B" : "C";
        el("an-bottomAvatar").className = "player-avatar " + (topIsWhite ? "avatar-black" : "avatar-white");
        el("an-bottomAvatar").textContent = topIsWhite ? "C" : "B";

        el("an-topCaptured").textContent = topIsWhite ? cap.capturedByWhite : cap.capturedByBlack;
        el("an-bottomCaptured").textContent = topIsWhite ? cap.capturedByBlack : cap.capturedByWhite;

        const topDiff = topIsWhite ? cap.diffWhite : -cap.diffWhite;
        const botDiff = -topDiff;
        if (topDiff > 0) { el("an-topDiff").style.display = "inline-block"; el("an-topDiff").textContent = "+" + topDiff; }
        else el("an-topDiff").style.display = "none";
        if (botDiff > 0) { el("an-bottomDiff").style.display = "inline-block"; el("an-bottomDiff").textContent = "+" + botDiff; }
        else el("an-bottomDiff").style.display = "none";
      }

      function renderEvalBar() {
        let hasEval = true;
        let cpWhite = 30, mateIn = null;
        if (state.drill.active) {
          const item = state.drill.items[state.drill.index];
          if (item) {
            const rec = state.moves[item.moveIndex];
            if (state.drill.viewingGameMove && rec) {
              cpWhite = rec.evalAfter ?? 0;
              mateIn = rec.mateAfter ?? null;
            } else if (item.variant) {
              cpWhite = item.variant.evals[item.variant.step] ?? item.solvedEval ?? 0;
              mateIn = item.variant.mates[item.variant.step] ?? item.solvedMate ?? null;
            } else if (item.solvedPos && item.solvedEval !== undefined) {
              cpWhite = item.solvedEval;
              mateIn = item.solvedMate ?? null;
            } else if (rec) {
              cpWhite = rec.evalBefore ?? 30;
              mateIn = rec.mateBefore ?? null;
            }
          }
        } else if (state.engineResult && state.showEngineArrow) {
          cpWhite = state.engineResult.scoreWhite;
          mateIn = state.engineResult.mateIn;
        } else if (state.variant) {
          const vEv = state.variant.evals[state.variant.step];
          if (vEv === null || vEv === undefined) {
            hasEval = false;
            cpWhite = 0;
            mateIn = null;
          } else {
            cpWhite = vEv;
            mateIn = state.variant.mates[state.variant.step] ?? null;
          }
        } else if (state.currentPly > 0 && state.moves[state.currentPly - 1]) {
          cpWhite = state.moves[state.currentPly - 1].evalAfter;
          mateIn = state.moves[state.currentPly - 1].mateAfter;
        }

        const whitePct = evalToWhitePct(cpWhite, mateIn);
        const topPct = state.flipped ? whitePct : (100 - whitePct);
        const botPct = 100 - topPct;
        const evalTop = el("an-evalBlack");
        const evalBot = el("an-evalWhite");
        evalTop.className = "eval-fill " + (state.flipped ? "eval-fill-white" : "eval-fill-black");
        evalBot.className = "eval-fill " + (state.flipped ? "eval-fill-black" : "eval-fill-white");
        evalTop.style.height = topPct.toFixed(1) + "%";
        evalBot.style.height = botPct.toFixed(1) + "%";

        const label = el("an-evalLabel");
        label.textContent = hasEval ? formatEval(cpWhite, mateIn) : "—";
        const whiteWinning = (mateIn !== null && mateIn !== 0) ? mateIn > 0 : cpWhite >= 0;
        const showOnBottom = state.flipped ? !whiteWinning : whiteWinning;
        if (showOnBottom) {
          label.style.bottom = "4px";
          label.style.top = "auto";
          label.style.color = state.flipped ? "#f4f4ef" : "#161512";
        } else {
          label.style.top = "4px";
          label.style.bottom = "auto";
          label.style.color = state.flipped ? "#161512" : "#f4f4ef";
        }
      }

      function applyUserSquareMarks() {
        const boardEl = el("an-chessboard");
        if (!boardEl) return;
        boardEl.querySelectorAll(".sq-user-mark-layer").forEach(n => n.remove());
        state.userDraw.marks.forEach(sq => {
          const sqEl = boardEl.querySelector(`[data-sq="${sq}"]`);
          if (!sqEl) return;
          const mark = document.createElement("div");
          mark.className = "sq-user-mark-layer";
          sqEl.appendChild(mark);
        });
      }

      function clearUserDraw(skipRender = false) {
        const hadAny =
          state.userDraw.marks.size > 0 ||
          state.userDraw.arrows.size > 0 ||
          !!state.userDraw.rightDrag;
        state.userDraw.marks.clear();
        state.userDraw.arrows.clear();
        state.userDraw.rightDrag = null;
        if (hadAny && !skipRender) {
          applyUserSquareMarks();
          renderArrows();
        }
      }

      function renderArrows() {
        const arrows = [];
        if (state.drill.active) {
          const item = state.drill.items[state.drill.index];
          const rec = item ? state.moves[item.moveIndex] : null;
          if (rec) {
            const bestTarget = rec.bestMove || rec.move;
            if (bestTarget && !item.solvedMove && state.drill.hintLevel >= 2) {
              arrows.push({ from: bestTarget.from, to: bestTarget.to, color: "#f7c631", width: 17, opacity: 0.92 });
            } else if (item.solvedMove) {
              const v = item.variant;
              const onFirstStep = !v || v.step === 1;
              const wasSolvedError = (item.status === "clean" || item.status === "retry") && ERROR_CATS.has(rec.category);
              if (onFirstStep && wasSolvedError && rec.move && moveKey(item.solvedMove) !== moveKey(rec.move)) {
                arrows.push({ from: rec.move.from, to: rec.move.to, color: "#f7c631", width: 16, opacity: 0.92 });
              }
              if (state.drill.viewingGameMove) {
                arrows.push({ from: item.solvedMove.from, to: item.solvedMove.to, color: "#96bc4b", width: 15, opacity: 0.85 });
              } else if (state.showEngineArrow && state.engineResult && state.engineResult.bestMove) {
                arrows.push({ from: state.engineResult.bestMove.from, to: state.engineResult.bestMove.to, color: "#4f9cf9", width: 17, opacity: 0.92 });
              } else if (v && v.step < v.moves.length) {
                const nextVarMv = v.moves[v.step].move;
                arrows.push({ from: nextVarMv.from, to: nextVarMv.to, color: "#1baca6", width: 15, opacity: 0.85 });
              } else if (onFirstStep && rec.bestMove && moveKey(item.solvedMove) !== moveKey(rec.bestMove)) {
                arrows.push({ from: rec.bestMove.from, to: rec.bestMove.to, color: "#1baca6", width: 15, opacity: 0.78 });
              }
            }
          }
        } else if (state.showEngineArrow && state.engineResult && state.engineResult.bestMove) {
          arrows.push({
            from: state.engineResult.bestMove.from,
            to: state.engineResult.bestMove.to,
            color: "#4f9cf9",
            width: 17,
            opacity: 0.92
          });
        } else if (state.showArrow && !state.variant && state.currentPly > 0) {
          const rec = state.moves[state.currentPly - 1];
          if (rec && rec.bestMove && (rec.category === "blunder" || rec.category === "miss" || rec.category === "mistake" || rec.category === "inaccuracy")) {
            arrows.push({
              from: rec.bestMove.from,
              to: rec.bestMove.to,
              color: "#1baca6",
              width: 16,
              opacity: 0.88
            });
          } else if (rec && rec.bestMove && rec.move && moveKey(rec.bestMove) === moveKey(rec.move)) {
            arrows.push({
              from: rec.move.from,
              to: rec.move.to,
              color: "#96bc4b",
              width: 15,
              opacity: 0.65
            });
          }
        } else if (state.showArrow && state.variant && state.variant.step < state.variant.moves.length) {
          const nextMv = state.variant.moves[state.variant.step].move;
          arrows.push({ from: nextMv.from, to: nextMv.to, color: "#1baca6", width: 15, opacity: 0.8 });
        }

        // Strzałki użytkownika (PPM przeciągnięcie) — zamień "#ff8a2a" na "#eb6150", jeśli wolisz czerwone
        state.userDraw.arrows.forEach(a => {
          arrows.push({ from: a.from, to: a.to, color: "#ff8a2a", width: 16, opacity: 0.88 });
        });

        // Podgląd strzałki w trakcie przeciągania PPM
        const rd = state.userDraw.rightDrag;
        if (rd && rd.fromSq >= 0 && rd.toSq >= 0 && rd.fromSq !== rd.toSq) {
          arrows.push({ from: rd.fromSq, to: rd.toSq, color: "#ff8a2a", width: 16, opacity: 0.55 });
        }

        SharedUtils.renderSvgArrow(el("an-arrowLayer"), arrows, state.flipped);
      }

      function renderBoard() {
        const pos = getCurrentPosition();
        const boardEl = el("an-chessboard");
        const wrapper = el("an-boardWrapper");
        el("analysisView").classList.toggle("drill-active", state.drill.active);
        const inDrillVar = state.drill.active && !state.drill.viewingGameMove &&
          !!(state.drill.items[state.drill.index]?.variant && state.drill.items[state.drill.index].variant.step > 1);
        wrapper.classList.toggle("variant-active", (!state.drill.active && !!state.variant) || inDrillVar);

        let lastMove = null;
        let badgeSq = -1;
        let badgeCat = null;
        let selectedSq = -1;
        let correctSq = -1;
        let wrongSq = -1;
        let hintFromSq = -1;
        let legalTargets = null;

        if (state.drill.active) {
          const item = state.drill.items[state.drill.index];
          if (item) {
            const rec = state.moves[item.moveIndex];
            if (item.solvedMove) {
              if (state.drill.viewingGameMove && rec && rec.move) {
                lastMove = rec.move;
                wrongSq = rec.move.to;
                badgeSq = rec.move.to;
                badgeCat = rec.category;
              } else if (item.variant) {
                const st = item.variant.step;
                if (st > 0) {
                  const vMv = item.variant.moves[st - 1];
                  lastMove = vMv.move;
                  if (st === 1) correctSq = lastMove.to;
                  const cat = vMv.category || (st === 1 ? item.solvedCategory : null);
                  if (cat) {
                    badgeSq = lastMove.to;
                    badgeCat = cat;
                  }
                } else if (item.moveIndex > 0) {
                  lastMove = state.moves[item.moveIndex - 1].move;
                }
              } else {
                lastMove = item.solvedMove;
                correctSq = item.solvedMove.to;
                if (item.solvedCategory) {
                  badgeSq = lastMove.to;
                  badgeCat = item.solvedCategory;
                }
              }
            } else if (item.moveIndex > 0) {
              lastMove = state.moves[item.moveIndex - 1].move;
            }
            selectedSq = state.drill.selectedSq;
            if (!state.drill.viewingGameMove) wrongSq = state.drill.wrongSq;
            if (!item.solvedMove && state.drill.hintLevel >= 1) {
              const targetHintMove = rec.bestMove || rec.move;
              if (targetHintMove) hintFromSq = targetHintMove.from;
            }
            if (!item.solvedMove && selectedSq !== -1) {
              legalTargets = new Map();
              pos.generateLegalMoves(false)
                .filter(m => m.from === selectedSq)
                .forEach(m => legalTargets.set(m.to, m));
            }
          }
        } else if (state.variant) {
          if (state.variant.step > 0) {
            const vMv = state.variant.moves[state.variant.step - 1];
            lastMove = vMv.move;
            if (vMv.category) {
              badgeSq = lastMove.to;
              badgeCat = vMv.category;
            }
          }
          selectedSq = state.reviewUi.selectedSq;
          if (selectedSq !== -1) {
            legalTargets = new Map();
            pos.generateLegalMoves(false)
              .filter(m => m.from === selectedSq)
              .forEach(m => legalTargets.set(m.to, m));
          }
        } else {
          if (state.currentPly > 0) {
            const rec = state.moves[state.currentPly - 1];
            lastMove = rec.move;
            badgeSq = rec.move.to;
            badgeCat = rec.category;
          }
          selectedSq = state.reviewUi.selectedSq;
          if (selectedSq !== -1) {
            legalTargets = new Map();
            pos.generateLegalMoves(false)
              .filter(m => m.from === selectedSq)
              .forEach(m => legalTargets.set(m.to, m));
          }
        }

        const checkSq = pos.inCheck(pos.turn) ? pos.kingSq[pos.turn] : -1;
        SharedUtils.renderBoardGrid(boardEl, pos, {
          flipped: state.flipped,
          lastMove,
          checkSq,
          selectedSq,
          correctSq,
          wrongSq,
          hintFromSq,
          badgeSq,
          badgeHtml: badgeCat ? getBadgeHtml(badgeCat, true) : "",
          legalTargets,
          setDataSq: true
        });

        applyUserSquareMarks();
        renderArrows();
      }

        // Rysowanie strzałek (trening / silnik na żywo / lepszy ruch)
        const arrows = [];
        if (state.drill.active) {
          const item = state.drill.items[state.drill.index];
          const rec = item ? state.moves[item.moveIndex] : null;
          if (rec) {
            const bestTarget = rec.bestMove || rec.move;
            if (bestTarget && !item.solvedMove && state.drill.hintLevel >= 2) {
              arrows.push({ from: bestTarget.from, to: bestTarget.to, color: "#f7c631", width: 17, opacity: 0.92 });
            } else if (item.solvedMove) {
              const v = item.variant;
              const onFirstStep = !v || v.step === 1;
              const wasSolvedError = (item.status === "clean" || item.status === "retry") && ERROR_CATS.has(rec.category);
              if (onFirstStep && wasSolvedError && rec.move && moveKey(item.solvedMove) !== moveKey(rec.move)) {
                arrows.push({ from: rec.move.from, to: rec.move.to, color: "#f7c631", width: 16, opacity: 0.92 });
              }
              if (state.drill.viewingGameMove) {
                arrows.push({ from: item.solvedMove.from, to: item.solvedMove.to, color: "#96bc4b", width: 15, opacity: 0.85 });
              } else if (v && v.step < v.moves.length) {
                const nextVarMv = v.moves[v.step].move;
                arrows.push({ from: nextVarMv.from, to: nextVarMv.to, color: "#1baca6", width: 15, opacity: 0.85 });
              } else if (onFirstStep && rec.bestMove && moveKey(item.solvedMove) !== moveKey(rec.bestMove)) {
                arrows.push({ from: rec.bestMove.from, to: rec.bestMove.to, color: "#1baca6", width: 15, opacity: 0.78 });
              }
            }
          }
        } else if (state.showEngineArrow && state.engineResult && state.engineResult.bestMove) {
          arrows.push({
            from: state.engineResult.bestMove.from,
            to: state.engineResult.bestMove.to,
            color: "#4f9cf9",
            width: 17,
            opacity: 0.92
          });
        } else if (state.showArrow && !state.variant && state.currentPly > 0) {
          const rec = state.moves[state.currentPly - 1];
          if (rec && rec.bestMove && (rec.category === "blunder" || rec.category === "miss" || rec.category === "mistake" || rec.category === "inaccuracy")) {
            arrows.push({
              from: rec.bestMove.from,
              to: rec.bestMove.to,
              color: "#1baca6",
              width: 16,
              opacity: 0.88
            });
          } else if (rec && rec.bestMove && rec.move && moveKey(rec.bestMove) === moveKey(rec.move)) {
            arrows.push({
              from: rec.move.from,
              to: rec.move.to,
              color: "#96bc4b",
              width: 15,
              opacity: 0.65
            });
          }
        } else if (state.showArrow && state.variant && state.variant.step < state.variant.moves.length) {
          const nextMv = state.variant.moves[state.variant.step].move;
          arrows.push({ from: nextMv.from, to: nextMv.to, color: "#1baca6", width: 15, opacity: 0.8 });
        }
        SharedUtils.renderSvgArrow(el("an-arrowLayer"), arrows, state.flipped);
      }

      function renderHeaderAndSummary() {
        const hasMoves = state.moves.length > 0;
        el("an-btnResetGame").style.display = hasMoves ? "inline-flex" : "none";
        el("an-headerSideLegend").style.display = hasMoves ? "inline" : "none";
        el("an-btnCopyPgn").disabled = !hasMoves;

        const titleEl = el("an-gameTitleHeader");
        if (!hasMoves) {
          titleEl.innerHTML = `Analiza partii • <span style="color:var(--text-muted); font-weight:600;">Pozycja startowa</span>`;
        } else if (state.detectedOpening) {
          const op = state.detectedOpening.line;
          titleEl.innerHTML = `${SharedUtils.escapeHtml(state.headers.White || "Białe")} – ${SharedUtils.escapeHtml(state.headers.Black || "Czarne")} • <button type="button" class="opening-header-link" data-open-trainer="${op.id}" title="Kliknij, aby ćwiczyć to otwarcie w Trenerze">${op.eco} ${SharedUtils.escapeHtml(op.name)}</button>`;
        } else {
          titleEl.textContent = `${state.headers.White || "Białe"} – ${state.headers.Black || "Czarne"} (${state.headers.Result || "*"})`;
        }

        // Pasek wykrytego otwarcia (klikalny -> Trener Otwarć)
        const opBar = el("an-detectedOpeningBar");
        if (hasMoves && state.detectedOpening) {
          const op = state.detectedOpening.line;
          opBar.classList.add("show");
          opBar.innerHTML = `
            <button type="button" class="opening-launch-btn" data-open-trainer="${op.id}" title="Przejdź do Trenera Otwarć z wczytanym debiutem ${SharedUtils.escapeHtml(op.name)}">
              <span class="opening-launch-left">
                <span class="eco-badge">${SharedUtils.escapeHtml(op.eco)}</span>
                <span class="opening-launch-name">📚 ${SharedUtils.escapeHtml(op.name)}</span>
              </span>
              <span class="opening-launch-cta">Ćwicz w Trenerze →</span>
            </button>
          `;
        } else {
          opBar.classList.remove("show");
          opBar.innerHTML = "";
        }

        // Dokładność i szacowane Elo
        const accStrip = el("an-accuracyStrip");
        if (hasMoves && state.accuracy.white !== null) {
          accStrip.style.display = "grid";
          const sides = [
            { side: WHITE, name: state.headers.White || "Białe", acc: state.accuracy.white, elo: state.accuracy.eloWhite, dot: "acc-dot-w" },
            { side: BLACK, name: state.headers.Black || "Czarne", acc: state.accuracy.black, elo: state.accuracy.eloBlack, dot: "acc-dot-b" }
          ];
          accStrip.innerHTML = sides.map(s => {
            const color = s.acc >= 85 ? "#96bc4b" : (s.acc >= 70 ? "#f7c631" : "#ffa459");
            const isUser = s.side === state.userSide;
            return `
              <div class="acc-card ${isUser ? "acc-selected" : ""}">
                <div class="acc-card-top">
                  <div class="acc-side">
                    <span class="acc-dot ${s.dot}"></span>
                    <span class="acc-side-name">${SharedUtils.escapeHtml(s.name)}</span>
                    ${isUser ? `<span class="acc-you-tag">Ty</span>` : ""}
                  </div>
                  <span class="acc-pct" style="color:${color};">${s.acc.toFixed(1)}%</span>
                </div>
                <div class="acc-bar-track"><div class="acc-bar-fill" style="width:${Math.min(100, s.acc)}%; background:${color};"></div></div>
                <div class="acc-card-bottom">
                  <span>Est. siła gry</span>
                  <span class="elo-pill">~${s.elo} Elo</span>
                </div>
              </div>
            `;
          }).join("");
        } else {
          accStrip.style.display = "none";
        }

        // Podsumowanie kategorii ruchów
        const strip = el("an-summaryStrip");
        if (!hasMoves) {
          strip.innerHTML = `<span style="font-size:11.5px; color:var(--text-muted);">Brak wczytanej partii — kliknij „📥 Wklej PGN”, aby uruchomić pełną analizę.</span>`;
          el("an-reportBar").style.display = "none";
          return;
        }

        const counts = {};
        Object.keys(CATEGORIES).forEach(k => counts[k] = [0, 0]);
        state.moves.forEach(m => { if (counts[m.category]) counts[m.category][m.side]++; });

        const order = ["brilliant", "great", "best", "book", "inaccuracy", "mistake", "miss", "blunder"];
        strip.innerHTML = order.map(k => {
          const [cw, cb] = counts[k];
          if (cw === 0 && cb === 0 && (k === "brilliant" || k === "great")) return "";
          const c = CATEGORIES[k];
          const symHtml = c.sym === "book" ? BADGE_SVGS.book : (c.sym === "wrong" ? BADGE_SVGS.wrong : c.sym);
          const textStyle = k === "inaccuracy" ? "color:#1b1a18;" : "";
          return `
            <span class="sum-chip" title="${c.label}: Białe ${cw} / Czarne ${cb}">
              <span class="badge-icon" style="width:15px;height:15px;font-size:8.5px;background:${c.color};${textStyle}">${symHtml}</span>
              <span class="cnt-w">${cw}</span><span class="cnt-sep">/</span><span class="cnt-b">${cb}</span>
            </span>
          `;
        }).join("");

        el("an-reportBar").style.display = state.drill.active ? "none" : "flex";
        const uName = state.userSide === WHITE ? (state.headers.White || "Białe") : (state.headers.Black || "Czarne");
        const uErrorsCount = state.moves.filter(m => m.side === state.userSide && ERROR_CATS.has(m.category)).length;
        const errWord = uErrorsCount === 1
          ? "błąd"
          : (uErrorsCount % 10 >= 2 && uErrorsCount % 10 <= 4 && (uErrorsCount % 100 < 12 || uErrorsCount % 100 > 14))
            ? "błędy"
            : "błędów";
        el("an-drillBtnSub").textContent = `${uName} • ${uErrorsCount} ${errWord} do poprawy`;
      }

      function renderCommentCard() {
        const card = el("an-commentCard");
        const moveName = el("an-commentMoveName");
        const catPill = el("an-commentCatPill");
        const evalPill = el("an-commentEvalPill");
        const textEl = el("an-commentText");
        const actionsEl = el("an-commentActions");
        actionsEl.innerHTML = "";

        if (state.variant) {
          card.classList.add("variant-active");
          const step = state.variant.step;
          const mv = step > 0 ? state.variant.moves[step - 1] : null;
          moveName.textContent = mv ? `Wariant: ${mv.label}` : `Początek wariantu`;
          catPill.style.display = "inline-flex";
          if (mv && mv.category) {
            const cat = CATEGORIES[mv.category] || CATEGORIES.good;
            catPill.style.background = cat.bg;
            catPill.style.color = cat.color;
            catPill.textContent = cat.label;
          } else {
            catPill.style.background = "rgba(27, 172, 166, 0.25)";
            catPill.style.color = "#8bf2ec";
            catPill.textContent = state.variant.isManual ? "Wariant własny" : "Linia silnika";
          }
          const ev = state.variant.evals[step];
          evalPill.textContent = (ev === null || ev === undefined) ? "—" : formatEval(ev, state.variant.mates[step] ?? null);
          textEl.textContent = (mv && mv.note) ? mv.note : state.variant.note;
          return;
        }

        card.classList.remove("variant-active");
        if (state.currentPly === 0 || state.moves.length === 0) {
          moveName.textContent = "Pozycja startowa";
          catPill.style.display = "none";
          evalPill.textContent = "+0.3";
          textEl.textContent = state.moves.length === 0
            ? "Plansza jest gotowa w pozycji wyjściowej. Wklej zapis PGN lub listę ruchów, aby przeanalizować partię ruch po ruchu."
            : "Użyj strzałek (← / →) lub kliknij dowolny ruch na liście, aby przejrzeć analizę partii.";
          return;
        }

        const rec = state.moves[state.currentPly - 1];
        const moveNum = Math.floor((rec.ply - 1) / 2) + 1;
        const prefix = rec.side === WHITE ? `${moveNum}. ` : `${moveNum}... `;
        const cat = CATEGORIES[rec.category] || CATEGORIES.good;

        moveName.textContent = prefix + rec.san;
        catPill.style.display = "inline-flex";
        catPill.style.background = cat.bg;
        catPill.style.color = cat.color;
        catPill.textContent = cat.label;
        evalPill.textContent = formatEval(rec.evalAfter, rec.mateAfter);
        textEl.textContent = rec.note;

        // Przycisk sprawdzenia lepszego wariantu jeśli to niedokładność / błąd / gruby błąd
        if (rec.bestSan && rec.bestSan !== rec.san && (rec.category === "blunder" || rec.category === "miss" || rec.category === "mistake" || rec.category === "inaccuracy")) {
          const btn = document.createElement("button");
          btn.className = "btn btn-variant-cta";
          const pvStr = rec.pvSans && rec.pvSans.length > 0 ? rec.pvSans.slice(0, 5).join(" ") : rec.bestSan;
          btn.textContent = `🔍 Zobacz lepszy wariant: ${pvStr}`;
          btn.addEventListener("click", () => enterVariantFromMove(rec));
          actionsEl.appendChild(btn);
        }

        // Jeśli na tym półruchu wykryto teorię z naszej bazy, dodaj szybki link do Trenera
        if (rec.openingMatch) {
          const opBtn = document.createElement("button");
          opBtn.type = "button";
          opBtn.className = "opening-inline-chip";
          opBtn.innerHTML = `♟️ Ćwicz „${SharedUtils.escapeHtml(rec.openingMatch.name)}” (${rec.openingMatch.eco}) w Trenerze →`;
          opBtn.addEventListener("click", () => AppRouter.openInTrainer(rec.openingMatch.id, "train"));
          actionsEl.appendChild(opBtn);
        }
      }

      function renderEvalGraph() {
        const svg = el("an-evalGraph");
        const tpBox = el("an-turningPoints");
        const n = state.moves.length;

        if (n === 0) {
          svg.innerHTML = `<line x1="0" y1="33" x2="400" y2="33" stroke="#3d3a35" stroke-dasharray="3 3"/>`;
          tpBox.innerHTML = `<span style="font-size:11px; color:var(--text-muted);">Wykres oceny pozycji pojawi się po wczytaniu partii.</span>`;
          return;
        }

        const w = 400, h = 66, mid = 33;
        const pts = [{ ply: 0, pct: 52 }];
        for (let i = 0; i < n; i++) {
          pts.push({ ply: i + 1, pct: evalToWhitePct(state.moves[i].evalAfter, state.moves[i].mateAfter), cat: state.moves[i].category });
        }

        const coords = pts.map((p, i) => {
          const x = (i / Math.max(1, n)) * w;
          const y = h - (p.pct / 100) * h;
          return { x, y, ply: p.ply, cat: p.cat };
        });

        const linePath = coords.map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(" ");
        const areaWhite = `${linePath} L${w},${h} L0,${h} Z`;
        const curPt = coords[Math.min(state.currentPly, coords.length - 1)];

        const dots = coords.filter(pt => pt.cat === "blunder" || pt.cat === "miss" || pt.cat === "mistake" || pt.cat === "brilliant").map(pt => {
          const col = CATEGORIES[pt.cat].color;
          return `<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="3.2" fill="${col}" stroke="#161512" stroke-width="1"/>`;
        }).join("");

        svg.innerHTML = `
          <rect x="0" y="0" width="${w}" height="${h}" fill="#1b1a17"/>
          <path d="${areaWhite}" fill="rgba(235, 236, 208, 0.22)"/>
          <line x1="0" y1="${mid}" x2="${w}" y2="${mid}" stroke="#4a4640" stroke-width="1" stroke-dasharray="3 3"/>
          <path d="${linePath}" fill="none" stroke="#ebecd0" stroke-width="1.6"/>
          ${dots}
          <line x1="${curPt.x.toFixed(1)}" y1="0" x2="${curPt.x.toFixed(1)}" y2="${h}" stroke="#96bc4b" stroke-width="1.6"/>
          <circle cx="${curPt.x.toFixed(1)}" cy="${curPt.y.toFixed(1)}" r="4" fill="#96bc4b" stroke="#161512" stroke-width="1.4"/>
        `;

        // Punkty zwrotne (najważniejsze błędy lub genialne zagrania)
        const keyMoves = state.moves
          .filter(m => m.category === "blunder" || m.category === "miss" || m.category === "mistake" || m.category === "brilliant")
          .sort((a, b) => (b.wpLoss || 0) - (a.wpLoss || 0))
          .slice(0, 6)
          .sort((a, b) => a.ply - b.ply);

        if (keyMoves.length === 0) {
          tpBox.innerHTML = `<span style="font-size:11px; color:#96bc4b; font-weight:700;">✓ Bardzo czysta partia — brak grubych błędów!</span>`;
        } else {
          tpBox.innerHTML = keyMoves.map(m => {
            const num = Math.floor((m.ply - 1) / 2) + 1;
            const pref = m.side === WHITE ? `${num}.` : `${num}…`;
            const c = CATEGORIES[m.category];
            const active = !state.variant && state.currentPly === m.ply ? "active" : "";
            const symTxt = c.sym === "wrong" ? "✕" : c.sym;
            return `<button type="button" class="tp-chip ${active}" data-jump-ply="${m.ply}" style="border-left:3px solid ${c.color};">${pref}${SharedUtils.escapeHtml(m.san)} ${symTxt}</button>`;
          }).join("");
        }
      }

      function renderMoveList() {
        const listEl = el("an-moveList");
        const banner = el("an-variantBanner");

        if (state.variant) {
          banner.classList.add("active");
          el("an-variantBannerTitle").textContent = state.variant.title;
          el("an-variantBannerNote").textContent = state.variant.note;
          el("an-movesPanelTitle").textContent = state.variant.isManual ? "Zapis wariantu (Własny)" : "Zapis wariantu (Silnik)";
          el("an-movesCountInfo").textContent = `${state.variant.moves.length} półruchów`;
          const deepBtn = el("an-btnDeepenVariant");
          if (deepBtn) deepBtn.style.display = state.variant.isManual ? "none" : "";

          const html = state.variant.moves.map((m, idx) => {
            const active = state.variant.step === idx + 1 ? "variant-step-active" : "";
            const ev = state.variant.evals[idx + 1];
            const evTxt = (ev === null || ev === undefined) ? "—" : formatEval(ev, state.variant.mates[idx + 1]);
            const badgeHtml = m.category ? getBadgeHtml(m.category, false) : "";
            return `<button type="button" class="move-btn ${active}" data-var-step="${idx + 1}" style="margin-bottom:3px;">
              <span>${SharedUtils.escapeHtml(m.label)}</span>
              <span style="display:inline-flex; align-items:center; gap:5px;">
                ${badgeHtml}
                <span style="font-size:10.5px; color:#8bf2ec;">${evTxt}</span>
              </span>
            </button>`;
          }).join("");
          listEl.innerHTML = html || `<div class="empty-moves-state">Brak dalszych ruchów w wariancie.</div>`;
          return;
        }

        banner.classList.remove("active");
        el("an-movesPanelTitle").textContent = "Zapis ruchów (Partia główna)";
        el("an-movesCountInfo").textContent = `${state.moves.length} półruchów`;

        if (state.moves.length === 0) {
          listEl.innerHTML = `
            <div class="empty-moves-state">
              <div style="font-size:28px;">♟️</div>
              <div><strong>Brak wczytanych ruchów</strong><br/>Wklej PGN z Chess.com/Lichess albo przetestuj przykładową Partię Operową.</div>
              <div style="display:flex; gap:6px; flex-wrap:wrap; justify-content:center;">
                <button type="button" class="btn btn-primary" id="an-emptyImportBtn">📥 Wklej PGN</button>
                <button type="button" class="btn" id="an-emptySampleBtn">⚡ Analizuj przykład</button>
              </div>
            </div>
          `;
          el("an-emptyImportBtn")?.addEventListener("click", openImportModal);
          el("an-emptySampleBtn")?.addEventListener("click", () => {
            openImportModal();
            el("an-pgnInput").value = SAMPLE_PGN;
            syncPickerLabelsFromPgn();
            startImportAndAnalyze();
          });
          return;
        }

        const rows = [];
        for (let i = 0; i < state.moves.length; i += 2) {
          const moveNum = (i >> 1) + 1;
          const wMove = state.moves[i];
          const bMove = state.moves[i + 1];

          const renderCell = (m) => {
            if (!m) return `<div></div>`;
            const isActive = state.currentPly === m.ply ? "active" : "";
            const hasAlt = (m.category === "blunder" || m.category === "miss" || m.category === "mistake" || m.category === "inaccuracy") && m.bestSan && m.bestSan !== m.san ? "has-alt" : "";
            return `
              <button type="button" class="move-btn ${isActive} ${hasAlt}" data-ply="${m.ply}">
                <span>${SharedUtils.escapeHtml(m.san)}</span>
                ${getBadgeHtml(m.category, false)}
              </button>
            `;
          };

          rows.push(`
            <div class="move-row">
              <div class="move-num">${moveNum}.</div>
              ${renderCell(wMove)}
              ${renderCell(bMove)}
            </div>
          `);
        }
        listEl.innerHTML = rows.join("");

        const activeBtn = listEl.querySelector(".move-btn.active");
        if (activeBtn) activeBtn.scrollIntoView({ block: "nearest" });
      }

      function renderNavButtons() {
        if (state.drill.active) {
          const total = state.drill.items.length;
          el("an-btnStart").disabled = total === 0 || state.drill.index <= 0;
          el("an-btnPrev").disabled = total === 0 || state.drill.index <= 0;
          el("an-btnNext").disabled = total === 0 || state.drill.index >= total - 1;
          el("an-btnEnd").disabled = total === 0 || state.drill.index >= total - 1;
          el("an-btnPlay").disabled = true;
          el("an-btnPlay").textContent = "▶";
          return;
        }
        if (state.variant) {
          el("an-btnStart").disabled = state.variant.step === 0;
          el("an-btnPrev").disabled = state.variant.step === 0;
          el("an-btnNext").disabled = state.variant.step >= state.variant.moves.length;
          el("an-btnEnd").disabled = state.variant.step >= state.variant.moves.length;
          el("an-btnPlay").disabled = true;
          return;
        }
        const total = state.moves.length;
        el("an-btnStart").disabled = state.currentPly === 0;
        el("an-btnPrev").disabled = state.currentPly === 0;
        el("an-btnNext").disabled = state.currentPly >= total;
        el("an-btnEnd").disabled = state.currentPly >= total;
        el("an-btnPlay").disabled = total === 0;
        el("an-btnPlay").textContent = state.playTimer ? "⏸" : "▶";
      }

      function clearLiveEngineDisplay() {
        engineReqToken++;
        state.engineResult = null;
        state.showEngineArrow = false;
        el("an-engineOutput").style.display = "none";
        el("an-btnEngineArrow").style.display = "none";
        el("an-btnEngineArrow").classList.remove("active");
        el("an-engineStatus").textContent = "Gotowy";
        const runEngBtn = el("an-btnRunEngine");
        if (runEngBtn) runEngBtn.disabled = false;
        const drillAnBtn = el("an-drillBtnAnalyze");
        if (drillAnBtn) {
          const item = state.drill.items[state.drill.index];
          drillAnBtn.disabled = state.drill.active && (!item || item.status === "pending" || state.drill.viewingGameMove);
          drillAnBtn.textContent = "🔍 Analizuj pozycję";
        }
        const drillEngSt = el("an-drillEngineStatus");
        if (drillEngSt) drillEngSt.textContent = "";
      }

      function renderAll() {
        const inDrill = state.drill.active;
        el("an-drillPanel").classList.toggle("active", inDrill);
        document.querySelectorAll("#analysisView .js-an-review-panel").forEach(p => {
          p.style.display = inDrill ? "none" : "";
        });

        renderPlayerBars();
        renderEvalBar();
        renderBoard();
        renderHeaderAndSummary();
        if (inDrill) {
          renderDrillPanel();
        } else {
          renderCommentCard();
          renderEvalGraph();
          renderMoveList();
        }
        renderNavButtons();
      }

      function goToPly(ply, playMoveSound = false) {
        state.reviewUi.selectedSq = -1;
        state.reviewUi.pendingPromo = null;
        el("an-promoOverlay")?.classList.remove("open");
        if (state.variant) {
          const clamped = Math.max(0, Math.min(state.variant.moves.length, ply));
          if (clamped !== state.variant.step) {
            clearUserDraw(true);
            state.variant.step = clamped;
            clearLiveEngineDisplay();
            if (playMoveSound && clamped > 0) {
              const mv = state.variant.moves[clamped - 1].move;
              const pos = state.variant.positions[clamped];
              const snd = pos.inCheck(pos.turn) ? "check" : (mv.cap ? "capture" : "move");
              SharedUtils.playSound(snd, state.soundEnabled);
            }
            renderAll();
            maybeAutoAnalyze();
          }
          return;
        }
        variantReqToken++;
        const clamped = Math.max(0, Math.min(state.moves.length, ply));
        const changed = clamped !== state.currentPly;
        if (changed) clearUserDraw(true);
        state.currentPly = clamped;
        clearLiveEngineDisplay();
        if (changed && playMoveSound && clamped > 0) {
          const rec = state.moves[clamped - 1];
          const pos = state.positions[clamped];
          const snd = pos.inCheck(pos.turn) ? "check" : (rec.move.cap ? "capture" : "move");
          SharedUtils.playSound(snd, state.soundEnabled);
        }
        renderAll();
      }

      function stopAutoplay() {
        cancelDrillDrag();
        if (state.playTimer) {
          clearInterval(state.playTimer);
          state.playTimer = null;
          renderNavButtons();
        }
      }

      function toggleAutoplay() {
        if (state.variant || state.moves.length === 0) return;
        if (state.playTimer) {
          stopAutoplay();
          return;
        }
        if (state.currentPly >= state.moves.length) goToPly(0, false);
        state.playTimer = setInterval(() => {
          if (state.currentPly >= state.moves.length) {
            stopAutoplay();
          } else {
            goToPly(state.currentPly + 1, true);
          }
        }, 780);
        renderNavButtons();
      }

      async function enterVariantFromMove(rec) {
        stopAutoplay();
        const myReq = ++variantReqToken;
        const basePos = state.positions[rec.ply - 1].clone();
        const positions = [basePos.clone()];
        const moves = [];
        const evals = [rec.evalBefore];
        const mates = [rec.mateBefore ?? null];
        const sim = basePos.clone();

        const pvList = (rec.pvMoves && rec.pvMoves.length > 0)
          ? rec.pvMoves
          : (rec.bestMove ? [rec.bestMove] : []);

        try {
          for (let i = 0; i < pvList.length; i++) {
            const cand = pvList[i];
            const legal = sim.generateLegalMoves(false);
            const m = legal.find(x => x.from === cand.from && x.to === cand.to && x.promo === cand.promo);
            if (!m) break;
            const san = sim.moveToSan(m, legal);
            const plyIdx = rec.ply + i;
            const num = Math.floor((plyIdx - 1) / 2) + 1;
            const label = (sim.turn === WHITE ? `${num}. ` : `${num}... `) + san;
            sim.makeMove(m);
            positions.push(sim.clone());
            moves.push({ move: m, san, label });

            if (i === 0) {
              evals.push(rec.evalBefore);
              mates.push(rec.mateBefore ?? null);
            } else {
              const qRes = await searchPositionAsync(sim, 6, 400, { useRawDepth: true });
              if (myReq !== variantReqToken) return;
              evals.push(qRes.scoreWhite);
              mates.push(qRes.mateIn ?? null);
            }
          }
        } catch (err) {
          if (myReq !== variantReqToken) return;
          SharedUtils.showToast(`Błąd silnika przy budowie wariantu: ${err.message}`);
          return;
        }

        if (myReq !== variantReqToken) return;
        const num = Math.floor((rec.ply - 1) / 2) + 1;
        const pref = rec.side === WHITE ? `${num}.` : `${num}...`;
        state.variant = {
          basePly: rec.ply,
          startPly: rec.ply,
          isManual: false,
          title: `Zamiast ${pref}${rec.san} → lepsze ${pref}${rec.bestSan}`,
          note: `Silnik proponował ${rec.bestSan}, co utrzymywało ocenę ok. ${formatEval(rec.evalBefore, rec.mateBefore ?? null)} zamiast ${formatEval(rec.evalAfter, rec.mateAfter)}.`,
          positions,
          moves,
          evals,
          mates,
          step: moves.length > 0 ? 1 : 0
        };
        clearLiveEngineDisplay();
        SharedUtils.playSound("move", state.soundEnabled);
        renderAll();
      }

      function exitVariant() {
        variantReqToken++;
        const deepVarBtn = el("an-btnDeepenVariant");
        if (deepVarBtn) {
          deepVarBtn.disabled = false;
          deepVarBtn.textContent = "⚡ Pogłęb wariant (głęb. 5)";
        }
        if (!state.variant) return;
        const backPly = state.variant.basePly;
        state.variant = null;
        state.reviewUi.selectedSq = -1;
        state.reviewUi.pendingPromo = null;
        clearUserDraw(true);
        clearLiveEngineDisplay();
        goToPly(backPly, false);
      }

      async function deepenVariant() {
        if (!state.variant) return;
        const btn = el("an-btnDeepenVariant");
        const basePos = state.variant.positions[0].clone();
        const myReq = ++variantReqToken;

        btn.disabled = true;
        btn.textContent = "⏳ Liczę głęb. 5...";
        try {
          const res = await searchPositionAsync(basePos, 14, 2800, { useRawDepth: true });
          if (myReq !== variantReqToken || !state.variant || state.variant.positions[0].hash !== basePos.hash) {
            return;
          }
          const positions = [basePos.clone()];
          const moves = [];
          const evals = [res.scoreWhite];
          const mates = [res.mateIn];
          const sim = basePos.clone();
          for (let i = 0; i < res.pvMoves.length; i++) {
            const m = res.pvMoves[i];
            const plyIdx = (state.variant.startPly ?? state.variant.basePly) + i;
            const num = Math.floor((plyIdx - 1) / 2) + 1;
            const label = (sim.turn === WHITE ? `${num}. ` : `${num}... `) + res.pvSans[i];
            sim.makeMove(m);
            positions.push(sim.clone());
            moves.push({ move: m, san: res.pvSans[i], label });
            evals.push(res.scoreWhite);
            mates.push(res.mateIn);
          }
          state.variant.positions = positions;
          state.variant.moves = moves;
          state.variant.evals = evals;
          state.variant.mates = mates;
          state.variant.step = moves.length > 0 ? 1 : 0;
          state.variant.note = `Pogłębiona linia (głęb. ${res.depth}, ${res.nodes.toLocaleString("pl-PL")} węzłów): ${res.pvSans.join(" ")} (ocena ${formatEval(res.scoreWhite, res.mateIn)}).`;
          renderAll();
          SharedUtils.showToast("Wariant pogłębiony!");
        } catch (err) {
          if (myReq === variantReqToken) {
            SharedUtils.showToast(`Błąd silnika: ${err.message}`);
          }
        } finally {
          if (myReq === variantReqToken) {
            btn.disabled = false;
            btn.textContent = "⚡ Pogłęb wariant (głęb. 5)";
          }
        }
      }

      const posSearchCache = new Map(); // klucz: `${hash}_${depth}`

      async function searchCachedAsync(pos, depth, movetime) {
        const key = `${pos.hash}_${depth}`;
        if (posSearchCache.has(key)) return posSearchCache.get(key);
        const res = await searchPositionAsync(pos, depth, movetime, { useRawDepth: true });
        posSearchCache.set(key, res);
        if (posSearchCache.size > 300) {
          posSearchCache.delete(posSearchCache.keys().next().value);
        }
        return res;
      }

      async function classifyMoveTransitionAsync(posBefore, move, posAfter, uiDepth, precomputedAfter = null) {
        const spec = getEngineSearchSpec(Math.max(1, uiDepth || 3));
        const beforeRes = await searchCachedAsync(posBefore, spec.depth, spec.movetime);
        const afterRes = precomputedAfter || await searchCachedAsync(posAfter, spec.depth, spec.movetime);
        const san = posBefore.moveToSan(move);
        const sacInfo = detectMaterialSacrifice(posBefore, move, posAfter);

        const probeRec = {
          side: posBefore.turn,
          san,
          move,
          evalBefore: beforeRes.scoreWhite,
          mateBefore: beforeRes.mateIn ?? null,
          evalAfter: afterRes.scoreWhite,
          mateAfter: afterRes.mateIn ?? null,
          bestMove: beforeRes.bestMove,
          bestSan: beforeRes.bestSan,
          pvMoves: beforeRes.pvMoves,
          pvSans: beforeRes.pvSans,
          onlyMoveGap: beforeRes.onlyMoveGap || 0,
          wpLoss: 0,
          onlyMoveWpGap: 0
        };

        let cls = classifyMove(probeRec, false, sacInfo, null);
        const playedSameAsBest = beforeRes.bestMove && moveKey(move) === moveKey(beforeRes.bestMove);
        const needsVerify =
          spec.verifyDepth > spec.depth && (
            (playedSameAsBest && Math.abs(afterRes.scoreWhite - beforeRes.scoreWhite) > 180) ||
            cls.category === "blunder" ||
            cls.category === "miss" ||
            cls.category === "brilliant" ||
            cls.category === "great"
          );

        if (needsVerify) {
          const vBefore = await searchCachedAsync(posBefore, spec.verifyDepth, spec.verifyTime);
          const vAfter = await searchCachedAsync(posAfter, spec.verifyDepth, spec.verifyTime);
          probeRec.evalBefore = vBefore.scoreWhite;
          probeRec.mateBefore = vBefore.mateIn ?? null;
          probeRec.evalAfter = vAfter.scoreWhite;
          probeRec.mateAfter = vAfter.mateIn ?? null;
          probeRec.bestMove = vBefore.bestMove;
          probeRec.bestSan = vBefore.bestSan;
          probeRec.pvMoves = vBefore.pvMoves;
          probeRec.pvSans = vBefore.pvSans;
          probeRec.onlyMoveGap = vBefore.onlyMoveGap || 0;
          cls = classifyMove(probeRec, false, sacInfo, null);
        }

        return {
          category: cls.category,
          accuracy: cls.accuracy,
          cpLoss: cls.cpLoss || 0,
          wpLoss: probeRec.wpLoss || 0,
          evalBefore: probeRec.evalBefore,
          mateBefore: probeRec.mateBefore,
          evalAfter: probeRec.evalAfter,
          mateAfter: probeRec.mateAfter,
          bestMove: probeRec.bestMove,
          bestSan: probeRec.bestSan,
          pvMoves: probeRec.pvMoves,
          pvSans: probeRec.pvSans,
          onlyMoveGap: probeRec.onlyMoveGap,
          note: buildMoveNote(probeRec, cls.category),
          depth: uiDepth
        };
      }

      async function runLiveEngine() {
        if (state.drill.active) {
          const item = state.drill.items[state.drill.index];
          if (!item || item.status === "pending" || !item.solvedMove || state.drill.viewingGameMove) return;
        }
        const pos = getCurrentPosition();
        const startHash = pos.hash;
        const depth = parseInt(el("an-engineDepth").value, 10) || 4;
        const btn = el("an-btnRunEngine");
        const drillBtn = el("an-drillBtnAnalyze");
        const drillEngSt = el("an-drillEngineStatus");
        const myReq = ++engineReqToken;

        if (btn) btn.disabled = true;
        if (drillBtn) {
          drillBtn.disabled = true;
          drillBtn.textContent = "⏳ Analizuję...";
        }
        const loadingMsg = StockfishEngine.ready ? `Analizuję (głęb. ${depth})...` : "Ładuję Stockfisha...";
        el("an-engineStatus").textContent = loadingMsg;
        if (drillEngSt) drillEngSt.textContent = loadingMsg;

        try {
          const liveSpec = getEngineSearchSpec(depth);
          const res = await searchPositionAsync(pos, liveSpec.depth, depth >= 5 ? 3400 : 1800, { useRawDepth: true });
          if (myReq !== engineReqToken || getCurrentPosition().hash !== startHash) {
            return;
          }
          state.engineResult = res;
          state.showEngineArrow = true;
          const statusTxt = `Głęb. ${res.depth} • ${res.elapsedMs} ms`;
          el("an-engineStatus").textContent = statusTxt;
          if (drillEngSt) drillEngSt.textContent = statusTxt;
          el("an-engineOutput").style.display = "flex";
          el("an-btnEngineArrow").style.display = "inline-flex";
          el("an-btnEngineArrow").classList.add("active");

          el("an-engineBestMove").textContent = res.bestSan ? `Najlepszy: ${res.bestSan}` : "Brak legalnych ruchów";
          el("an-engineEvalPill").textContent = formatEval(res.scoreWhite, res.mateIn);
          el("an-enginePv").textContent = "PV: " + (res.pvSans.length ? res.pvSans.join(" ") : "—");
          const nps = res.nps > 0
            ? res.nps
            : Math.round((res.nodes / Math.max(1, res.elapsedMs)) * 1000);
          const hashPct = ((res.ttHits || 0) / 10).toFixed(1);
          el("an-engineStats").innerHTML = `<span>Węzły: ${res.nodes.toLocaleString("pl-PL")}</span><span>Prędkość: ${(nps / 1000).toFixed(1)} kN/s</span><span>Hash: ${hashPct}%</span>`;

          // Czy aktualna pozycja pasuje do otwarcia z bazy?
          const matches = OpeningBook.getMatchesAtHash(pos.hash);
          const opRow = el("an-engineOpeningRow");
          if (matches.length > 0) {
            const topOp = matches[0];
            opRow.style.display = "flex";
            opRow.innerHTML = `<button type="button" class="opening-inline-chip" data-open-trainer="${topOp.id}">📚 Teoria: ${topOp.eco} ${SharedUtils.escapeHtml(topOp.name)} — ćwicz w Trenerze →</button>`;
          } else {
            opRow.style.display = "none";
            opRow.innerHTML = "";
          }

          // Klasyfikacja ostatniego ruchu w wariancie lub treningu
          if (!state.drill.active && state.variant && state.variant.step > 0) {
            const st = state.variant.step;
            const vMv = state.variant.moves[st - 1];
            const posBefore = state.variant.positions[st - 1];
            if (vMv && posBefore && (vMv.analysisDepth || 0) < depth) {
              const clsInfo = await classifyMoveTransitionAsync(posBefore, vMv.move, pos, depth, res);
              if (myReq !== engineReqToken || getCurrentPosition().hash !== startHash) return;
              vMv.category = clsInfo.category;
              vMv.note = clsInfo.note;
              vMv.analysisDepth = depth;
              state.variant.evals[st] = clsInfo.evalAfter;
              state.variant.mates[st] = clsInfo.mateAfter;
              if (state.variant.evals[st - 1] === null || state.variant.evals[st - 1] === undefined) {
                state.variant.evals[st - 1] = clsInfo.evalBefore;
                state.variant.mates[st - 1] = clsInfo.mateBefore;
              }
              renderCommentCard();
              renderMoveList();
            }
          } else if (state.drill.active) {
            const item = state.drill.items[state.drill.index];
            if (item && item.solvedMove && !state.drill.viewingGameMove) {
              const v = item.variant;
              const st = v ? v.step : 1;
              if (v && st > 0) {
                const vMv = v.moves[st - 1];
                const posBefore = v.positions[st - 1];
                if (vMv && posBefore && !vMv.preserveBook && (vMv.analysisDepth || 0) < depth) {
                  const clsInfo = await classifyMoveTransitionAsync(posBefore, vMv.move, pos, depth, res);
                  if (myReq !== engineReqToken || getCurrentPosition().hash !== startHash) return;
                  vMv.category = clsInfo.category;
                  vMv.analysisDepth = depth;
                  v.evals[st] = clsInfo.evalAfter;
                  v.mates[st] = clsInfo.mateAfter;
                  if (st === 1) {
                    item.solvedCategory = clsInfo.category;
                    item.solvedEval = clsInfo.evalAfter;
                    item.solvedMate = clsInfo.mateAfter;
                  }
                  renderDrillPanel();
                }
              } else if (!v) {
                const posBefore = state.positions[item.moveIndex];
                const clsInfo = await classifyMoveTransitionAsync(posBefore, item.solvedMove, pos, depth, res);
                if (myReq !== engineReqToken || getCurrentPosition().hash !== startHash) return;
                item.solvedCategory = clsInfo.category;
                item.solvedEval = clsInfo.evalAfter;
                item.solvedMate = clsInfo.mateAfter;
                renderDrillPanel();
              }
            }
          }

          renderEvalBar();
          renderBoard();
        } catch (err) {
          if (myReq === engineReqToken) {
            el("an-engineStatus").textContent = "Błąd silnika";
            if (drillEngSt) drillEngSt.textContent = "Błąd silnika";
            SharedUtils.showToast(err.message);
          }
        } finally {
          if (myReq === engineReqToken) {
            if (btn) btn.disabled = false;
            if (drillBtn) {
              const curItem = state.drill.items[state.drill.index];
              drillBtn.disabled = state.drill.active && (!curItem || curItem.status === "pending" || state.drill.viewingGameMove);
              drillBtn.textContent = "🔍 Analizuj pozycję";
            }
            if (getCurrentPosition().hash !== startHash) {
              el("an-engineStatus").textContent = "Gotowy";
              if (drillEngSt) drillEngSt.textContent = "";
            }
          }
        }
      }
      // --- PARSER PGN I ANALIZA PARTII ---
      function parsePgnText(raw) {
        const headers = { White: "Białe", Black: "Czarne", Result: "*", Event: "" };
        const headerRegex = /\[([A-Za-z0-9_]+)\s+"([^"]*)"\]/g;
        let match;
        while ((match = headerRegex.exec(raw)) !== null) {
          headers[match[1]] = match[2];
        }

        // Usuń nagłówki, komentarze { ... }, warianty ( ... ), NAG ($1)
        let body = raw
          .replace(/\[[^\]]*\]/g, " ")
          .replace(/\{[^}]*\}/g, " ")
          .replace(/;[^\n]*/g, " ")
          .replace(/\$\d+/g, " ");

        // Usuwanie zagnieżdżonych nawiasów wariantów
        let prev;
        do {
          prev = body;
          body = body.replace(/\([^()]*\)/g, " ");
        } while (body !== prev);

        // Podziel na tokeny
        const rawTokens = body
          .replace(/\r?\n/g, " ")
          .replace(/\d+\.(\.\.)?/g, " ")
          .replace(/\.\.\./g, " ")
          .trim()
          .split(/\s+/)
          .filter(Boolean);

        const pos = new Position();
        const positions = [pos.clone()];
        const parsedMoves = [];

        for (let i = 0; i < rawTokens.length; i++) {
          const tok = rawTokens[i];
          if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(tok)) {
            if (headers.Result === "*") headers.Result = tok;
            break;
          }
          const mv = parseSanFlexible(pos, tok);
          if (!mv) {
            throw new Error(`Nieprawidłowy lub nielegalny ruch „${tok}” w półruchu ${parsedMoves.length + 1}.`);
          }
          const san = pos.moveToSan(mv);
          parsedMoves.push({ side: pos.turn, move: mv, san });
          pos.makeMove(mv);
          positions.push(pos.clone());
        }

        if (parsedMoves.length === 0) {
          throw new Error("Nie znaleziono żadnych poprawnych ruchów szachowych.");
        }

        return { headers, positions, parsedMoves };
      }

      const SAC_VAL = [0, 1, 3, 3, 5, 9, 100]; // [EMPTY, P, N, B, R, Q, K]

      function getEngineSearchSpec(uiDepth) {
        if (uiDepth <= 0) return { depth: 0, movetime: 150, verifyDepth: 0, verifyTime: 150 };
        if (uiDepth === 1) return { depth: 6, movetime: 150, verifyDepth: 8, verifyTime: 260 };
        if (uiDepth === 2) return { depth: 8, movetime: 220, verifyDepth: 10, verifyTime: 360 };
        if (uiDepth === 3) return { depth: 10, movetime: 380, verifyDepth: 12, verifyTime: 600 };
        if (uiDepth === 4) return { depth: 12, movetime: 650, verifyDepth: 14, verifyTime: 950 };
        return { depth: 14, movetime: 1100, verifyDepth: 16, verifyTime: 1600 };
      }

      // Statyczna analiza wymian (SEE) na legalnych biciach — ignoruje związane figury
      function seeOnSquare(sim, targetSq, depth = 0) {
        if (depth >= 8) return 0;
        const caps = sim.generateLegalMoves(true).filter(m => m.to === targetSq);
        if (caps.length === 0) return 0;

        let bestCap = null;
        let bestAttackerVal = Infinity;
        let bestGain = -1;

        for (let i = 0; i < caps.length; i++) {
          const m = caps[i];
          const attackerVal = SAC_VAL[pieceType(sim.board[m.from])];
          const capPt = m.cap ? pieceType(m.cap) : pieceType(sim.board[m.to]);
          const promoBonus = m.promo ? (SAC_VAL[m.promo] - SAC_VAL[PAWN]) : 0;
          const gain = SAC_VAL[capPt] + promoBonus;
          if (attackerVal < bestAttackerVal || (attackerVal === bestAttackerVal && gain > bestGain)) {
            bestAttackerVal = attackerVal;
            bestGain = gain;
            bestCap = m;
          }
        }
        if (!bestCap) return 0;

        sim.makeMove(bestCap);
        const reply = seeOnSquare(sim, targetSq, depth + 1);
        sim.unmakeMove();
        return Math.max(0, bestGain - reply);
      }

      function detectMaterialSacrifice(posBefore, move, posAfter) {
        const movedPc = posBefore.board[move.from];
        const movedPt = pieceType(movedPc);
        if (movedPt === KING || movedPt === EMPTY) {
          return { isSacrifice: false, isDirectSac: false, isIndirectSac: false, netLoss: 0 };
        }

        const us = pieceColor(movedPc);
        const them = us ^ 1;
        const capturedVal = move.cap ? SAC_VAL[pieceType(move.cap)] : 0;
        const sim = posAfter.clone();

        // 1. Poświęcenie bezpośrednie (również z biciem, np. Nxb5, Bxh7+, Rxd7, Qb8+)
        let isDirectSac = false;
        let directNet = 0;
        if (movedPt >= KNIGHT && movedPt <= QUEEN && sim.isSquareAttacked(move.to, them)) {
          const directSee = seeOnSquare(sim, move.to);
          directNet = capturedVal - directSee;
          if (directSee >= 2 && directNet <= -1) {
            isDirectSac = true;
          }
        }

        // 2. Poświęcenie pośrednie (świadome zostawienie innej figury pod biciem)
        let isIndirectSac = false;
        let indirectNet = 0;
        if (!isDirectSac && !sim.inCheck(sim.turn)) {
          let maxOtherSee = 0;
          for (let sq = 0; sq < 64; sq++) {
            if (sq === move.to) continue;
            const pc = sim.board[sq];
            if (!pc || pieceColor(pc) !== us) continue;
            const pt = pieceType(pc);
            if (pt < KNIGHT || pt > QUEEN) continue;
            if (!sim.isSquareAttacked(sq, them)) continue;
            const s = seeOnSquare(sim, sq);
            if (s > maxOtherSee) maxOtherSee = s;
          }
          indirectNet = capturedVal - maxOtherSee;
          if (maxOtherSee >= 2 && indirectNet <= -2) {
            isIndirectSac = true;
          }
        }

        return {
          isSacrifice: isDirectSac || isIndirectSac,
          isDirectSac,
          isIndirectSac,
          netLoss: isDirectSac ? Math.abs(directNet) : (isIndirectSac ? Math.abs(indirectNet) : 0)
        };
      }

      function classifyMove(rec, isBook, sacInfo, prevMoveCategory = null) {
        const sac = (sacInfo && typeof sacInfo === "object")
          ? sacInfo
          : { isSacrifice: !!sacInfo, isDirectSac: !!sacInfo, isIndirectSac: false, netLoss: 0 };

        const sideSign = rec.side === WHITE ? 1 : -1;
        const evalBeforeSide = rec.evalBefore * sideSign;
        const evalAfterSide = rec.evalAfter * sideSign;

        const wpBefore = rec.side === WHITE ? cpToWinProbWhite(rec.evalBefore) : (100 - cpToWinProbWhite(rec.evalBefore));
        const wpAfter  = rec.side === WHITE ? cpToWinProbWhite(rec.evalAfter)  : (100 - cpToWinProbWhite(rec.evalAfter));
        const wpLoss = Math.max(0, wpBefore - wpAfter);
        rec.wpLoss = wpLoss;

        // Różnica szansy na wygraną między #1 i #2 ruchem silnika (z onlyMoveGap)
        let onlyMoveWpGap = 0;
        if (rec.onlyMoveGap > 0) {
          const secondEvalSide = evalBeforeSide - rec.onlyMoveGap;
          const wpBestSide = cpToWinProbWhite(evalBeforeSide);
          const wpSecondSide = cpToWinProbWhite(secondEvalSide);
          onlyMoveWpGap = Math.max(0, wpBestSide - wpSecondSide);
        }
        rec.onlyMoveWpGap = onlyMoveWpGap;

        const rawCpLoss = Math.max(0, evalBeforeSide - evalAfterSide);

        const mateBeforeSide = (rec.mateBefore !== null && rec.mateBefore !== undefined && rec.mateBefore !== 0)
          ? rec.mateBefore * sideSign
          : null;
        const mateAfterSide = (rec.mateAfter !== null && rec.mateAfter !== undefined)
          ? (rec.mateAfter === 0 ? (evalAfterSide >= 0 ? 1 : -1) : rec.mateAfter * sideSign)
          : null;

        const mateBeforeForMe     = evalBeforeSide > MATE_SCORE - 100 || (mateBeforeSide !== null && mateBeforeSide > 0);
        const mateAfterForMe      = evalAfterSide  > MATE_SCORE - 100 || (mateAfterSide !== null && mateAfterSide > 0);
        const mateBeforeAgainstMe = evalBeforeSide < -MATE_SCORE + 100 || (mateBeforeSide !== null && mateBeforeSide < 0);
        const mateAfterAgainstMe  = evalAfterSide  < -MATE_SCORE + 100 || (mateAfterSide !== null && mateAfterSide < 0);

        const playedBest = !!(rec.bestMove && moveKey(rec.bestMove) === moveKey(rec.move));

        // Teoria tylko bez wpadnięcia w pułapkę lub wypuszczenia wygranej
        if (isBook && wpLoss < 5 && rawCpLoss < 95 && !mateAfterAgainstMe && !mateBeforeForMe) {
          rec.wpLoss = 0;
          return { category: "book", accuracy: 100, cpLoss: 0 };
        }

        // Krzywa dokładności dopasowana do cpToWinProbWhite z engine.js (model Lichess)
        const acc = Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * wpLoss) - 3.1669));

        // Utrzymanie lub dostawienie własnego wymuszonego mata
        if (mateAfterForMe) {
          rec.wpLoss = 0;
          const isBrilliantMate = playedBest && sac.isDirectSac && (rec.onlyMoveGap >= 2 || rec.san.includes("+"));
          return {
            category: isBrilliantMate ? "brilliant" : "best",
            accuracy: 100,
            cpLoss: 0
          };
        }

        // Wpuszczenie wymuszonego mata przeciwnika (jeśli gracz nie zagrał #1 obrony)
        if (!playedBest && mateAfterAgainstMe && !mateBeforeAgainstMe) {
          return { category: "blunder", accuracy: Math.min(acc, 5), cpLoss: Math.max(rawCpLoss, 600) };
        }

        // Przeoczenie własnego wymuszonego mata
        if (!playedBest && mateBeforeForMe && !mateAfterForMe) {
          if (wpAfter >= 47) {
            return { category: "miss", accuracy: Math.min(acc, 35), cpLoss: Math.max(rawCpLoss, 300) };
          }
          return { category: "blunder", accuracy: Math.min(acc, 10), cpLoss: Math.max(rawCpLoss, 500) };
        }

        // Genialny (!!): realne poświęcenie materiału, najlepszy lub prawie najlepszy ruch,
        // bez zbędnych fajerwerków w już rozstrzygniętej pozycji (wpBefore < 92)
        const minGapForBrilliant = sac.isIndirectSac ? 7.0 : 5.0;
        if (
          sac.isSacrifice &&
          (playedBest || wpLoss <= 2.0) &&
          wpBefore < 92 &&
          wpAfter >= 48 &&
          onlyMoveWpGap >= minGapForBrilliant
        ) {
          if (playedBest) rec.wpLoss = 0;
          return { category: "brilliant", accuracy: playedBest ? 100 : Math.max(94, acc), cpLoss: playedBest ? 0 : rawCpLoss };
        }

        // Świetny (!): jedyny wyraźnie dobry ruch w kluczowym momencie
        if (
          (playedBest || wpLoss <= 0.8) &&
          onlyMoveWpGap >= 12.0 &&
          wpBefore < 90 &&
          wpAfter >= 40
        ) {
          if (playedBest) rec.wpLoss = 0;
          return { category: "great", accuracy: playedBest ? 100 : Math.max(97, acc), cpLoss: playedBest ? 0 : rawCpLoss };
        }

        if (playedBest || wpLoss <= 0.4) {
          if (playedBest) rec.wpLoss = 0;
          return { category: "best", accuracy: playedBest ? 100 : Math.max(96, acc), cpLoss: playedBest ? 0 : rawCpLoss };
        }
        if (wpLoss <= 2.0) {
          return { category: "excellent", accuracy: acc, cpLoss: rawCpLoss };
        }
        if (wpLoss <= 5.0) {
          return { category: "good", accuracy: acc, cpLoss: rawCpLoss };
        }

        // Przeoczenie (Miss): niewykorzystana wyraźna szansa lub błąd rywala,
        // przy zachowaniu pozycji co najmniej bliskiej równej (wpAfter >= 47)
        const opponentJustErred = prevMoveCategory === "blunder" || prevMoveCategory === "mistake" || prevMoveCategory === "miss";
        const hadBigChance = wpBefore >= 72 || (opponentJustErred && wpBefore >= 62);
        const staysNotLosing = wpAfter >= 47;
        const lostClearEdge = wpAfter <= 72 || wpLoss >= 20.0;
        if (hadBigChance && wpLoss >= 12.0 && staysNotLosing && lostClearEdge) {
          return { category: "miss", accuracy: Math.min(acc, 55), cpLoss: rawCpLoss };
        }

        if (wpLoss <= 10.0) {
          return { category: "inaccuracy", accuracy: acc, cpLoss: rawCpLoss };
        }
        if (wpLoss <= 20.0) {
          return { category: "mistake", accuracy: acc, cpLoss: rawCpLoss };
        }
        return { category: "blunder", accuracy: Math.min(acc, 38), cpLoss: rawCpLoss };
      }

      function buildMoveNote(rec, cat) {
        const moveStr = rec.san;
        const evalBeforeStr = formatEval(rec.evalBefore, rec.mateBefore);
        const evalAfterStr = formatEval(rec.evalAfter, rec.mateAfter);
        if (cat === "book") {
          return rec.openingMatch
            ? `Ruch teoretyczny z debiutu: ${rec.openingMatch.name} (${rec.openingMatch.eco}).`
            : "Standardowy ruch książkowy z teorii debiutów.";
        }
        if (cat === "brilliant") return `Genialne poświęcenie ${moveStr}! Ofiarujesz materiał za decydujący atak lub przewagę.`;
        if (cat === "great") return `Świetne znalezienie ${moveStr} — jedyny ruch utrzymujący inicjatywę w kluczowej pozycji.`;
        if (cat === "best") return `${moveStr} to najlepszy wybór silnika w tej pozycji.`;
        if (cat === "excellent") return `${moveStr} to bardzo silny ruch, utrzymujący ocenę pozycji.`;
        if (cat === "good") return `${moveStr} to solidna kontynuacja.${rec.bestSan && rec.bestSan !== moveStr ? ` Silnik lekko preferował ${rec.bestSan}.` : ""}`;
        if (cat === "inaccuracy") return `Niedokładność (${moveStr}). Bardziej precyzyjne było ${rec.bestSan || "inne zagranie"} (${evalBeforeStr} → ${evalAfterStr}).`;
        if (cat === "mistake") return `Błąd (${moveStr}) pogarsza pozycję z ${evalBeforeStr} na ${evalAfterStr}. Lepsze było ${rec.bestSan || "inne zagranie"}.`;
        if (cat === "miss") return `Przeoczenie (${moveStr})! Zmarnowana wyraźna szansa taktyczna lub wygrywająca (${evalBeforeStr} → ${evalAfterStr}). Decydujące było ${rec.bestSan || "inne zagranie"}.`;
        return `Gruby błąd (${moveStr})! Ocena spada z ${evalBeforeStr} do ${evalAfterStr}. Ratowało ${rec.bestSan || "inne zagranie"}.`;
      }

      function computeSideAccuracy(ownMoves) {
        if (!ownMoves || !ownMoves.length) return 0;
        // Ruchy teoretyczne nie zawyżają dokładności właściwej gry
        const scored = ownMoves.filter(m => m.category !== "book");
        if (!scored.length) return 95;

        let wSum = 0, wTotal = 0, harmDenom = 0;
        for (const m of scored) {
          const errWeight = (m.category === "blunder" || m.category === "miss") ? 1.45
            : (m.category === "mistake" ? 1.25 : 1.0);
          wSum += m.accuracy * errWeight;
          wTotal += errWeight;
          harmDenom += 1 / Math.max(8, m.accuracy);
        }
        const weightedMean = wSum / wTotal;
        const harmonicMean = scored.length / harmDenom;
        return Math.max(0, Math.min(100, 0.55 * weightedMean + 0.45 * harmonicMean));
      }

      function estimateElo(avgAcc, ownMoves) {
        if (!ownMoves || !ownMoves.length) return 800;
        const scored = ownMoves.filter(m => m.category !== "book");
        const nonBookCount = scored.length;
        if (!nonBookCount) return 1200;

        const blunders     = scored.filter(m => m.category === "blunder").length;
        const misses       = scored.filter(m => m.category === "miss").length;
        const mistakes     = scored.filter(m => m.category === "mistake").length;
        const inaccuracies = scored.filter(m => m.category === "inaccuracy").length;

        const avgCpLoss = scored.reduce((s, m) => s + Math.min(600, m.cpLoss || 0), 0) / nonBookCount;

        // 1. Ostra krzywa oparta o dokładność (wysokie Elo wymaga bardzo wysokiej precyzji)
        const baseFromAcc = 200 + 2500 * Math.pow(Math.max(0, Math.min(100, avgAcc)) / 100, 2.35);
        const lengthScale = Math.min(1.5, 22 / Math.max(12, nonBookCount));
        const errPenalty = (blunders * 110 + misses * 70 + mistakes * 42 + inaccuracies * 14) * lengthScale;
        const accElo = Math.max(200, baseFromAcc - errPenalty);

        // 2. Krzywa kontrolna oparta o ACPL (Average Centipawn Loss)
        const acplElo = 2700 * Math.exp(-0.0085 * avgCpLoss);
        let est = 0.65 * accElo + 0.35 * acplElo;

        // 3. Twarde sufity za grube błędy i serię przeoczeń
        if (blunders >= 1) {
          const cap = Math.max(950, 1850 - (blunders - 1) * 185);
          est = Math.min(est, cap);
        }
        if (misses >= 2) {
          est = Math.min(est, Math.max(1300, 1950 - (misses - 2) * 150));
        }

        // 4. Konserwatywne tłumienie dla krótkich partii (< 8 ruchów poza teorią)
        if (nonBookCount < 8) {
          const confidence = nonBookCount / 8;
          est = 1150 * (1 - confidence) + est * confidence;
        }

        return Math.max(250, Math.min(2750, Math.round(est / 25) * 25));
      }

      function openImportModal() {
        stopAutoplay();
        el("an-importError").classList.remove("show");
        el("an-importProgress").classList.remove("show");
        el("an-btnStartImport").disabled = false;
        syncPickerLabelsFromPgn();
        el("an-pgnModal").classList.add("open");
      }

      function closeImportModal() {
        if (state.analyzing) {
          state.cancelToken++;
          state.analyzing = false;
          StockfishEngine.stop();
          el("an-btnStartImport").disabled = false;
          el("an-importProgress").classList.remove("show");
        }
        el("an-pgnModal").classList.remove("open");
      }

      function syncPickerLabelsFromPgn() {
        const txt = el("an-pgnInput").value || "";
        const wM = txt.match(/\[White\s+"([^"]+)"\]/);
        const bM = txt.match(/\[Black\s+"([^"]+)"\]/);
        el("an-pickWhiteLabel").textContent = wM ? wM[1] : "Białe";
        el("an-pickBlackLabel").textContent = bM ? bM[1] : "Czarne";
      }

      function setPickerSide(side) {
        state.userSide = side;
        el("an-btnPickWhite").classList.toggle("active", side === WHITE);
        el("an-btnPickBlack").classList.toggle("active", side === BLACK);
        el("an-importFlipBlack").checked = side === BLACK;
      }

      async function startImportAndAnalyze(opts = {}) {
        const existingGameId = opts && typeof opts === "object" && typeof opts.existingGameId === "string" ? opts.existingGameId : null;
        const raw = el("an-pgnInput").value.trim();
        const errBox = el("an-importError");
        errBox.classList.remove("show");

        let parsed;
        try {
          parsed = parsePgnText(raw);
        } catch (err) {
          errBox.textContent = err.message;
          errBox.classList.add("show");
          return;
        }

        if (state.analyzing) {
          state.cancelToken++;
          state.analyzing = false;
          StockfishEngine.stop();
        }

        const depth = parseInt(el("an-importDepth").value, 10);
        const flipBlack = el("an-importFlipBlack").checked;
        const myToken = ++state.cancelToken;
        state.analyzing = true;

        const progBox = el("an-importProgress");
        const progFill = el("an-progressFill");
        const progPct = el("an-progressPct");
        const progLbl = el("an-progressLabel");
        progBox.classList.add("show");
        el("an-btnStartImport").disabled = true;

        const { headers, positions, parsedMoves } = parsed;
        const total = parsedMoves.length;
        const analyzedMoves = [];
        const spec = getEngineSearchSpec(depth);

        let prevEvalWhite = 30;
        let prevBestRes = null;
        let inBook = true;

        try {
          if (!StockfishEngine.ready) {
            progLbl.textContent = "Ładuję silnik Stockfish 19...";
            await StockfishEngine.init();
            if (state.cancelToken !== myToken) return;
          }

          for (let i = 0; i < total; i++) {
            if (state.cancelToken !== myToken) return;
            const pct = Math.round(((i + 1) / total) * 100);
            progFill.style.width = pct + "%";
            progPct.textContent = pct + "%";
            progLbl.textContent = depth === 0
              ? `Wczytuję ruch ${i + 1} / ${total}...`
              : `Analizuję ruch ${i + 1} / ${total} (${parsedMoves[i].san})...`;

            await new Promise(r => setTimeout(r, 4));
            if (state.cancelToken !== myToken) return;

            const posBefore = positions[i];
            const posAfter = positions[i + 1];
            const pm = parsedMoves[i];

            const bookMatches = OpeningBook.getMatchesAtHash(posAfter.hash);
            const nonTrapBookMatches = bookMatches.filter(m => m.category !== "Pułapki");
            const isBookPos = inBook && i < 16 && nonTrapBookMatches.length > 0;
            if (!isBookPos) inBook = false;

            let evalBefore = prevEvalWhite;
            let mateBefore = prevBestRes ? prevBestRes.mateIn : null;
            let bestMove = null, bestSan = null, pvMoves = [], pvSans = [], onlyMoveGap = 0;
            let evalAfter = 0, mateAfter = null;

            const sacInfo = detectMaterialSacrifice(posBefore, pm.move, posAfter);
            const prevMoveCategory = i > 0 ? analyzedMoves[i - 1].category : null;

            if (depth > 0) {
              if (!prevBestRes) {
                prevBestRes = await searchPositionAsync(posBefore, spec.depth, spec.movetime, { useRawDepth: true });
                if (state.cancelToken !== myToken) return;
                evalBefore = prevBestRes.scoreWhite;
                mateBefore = prevBestRes.mateIn;
              }
              bestMove = prevBestRes.bestMove;
              bestSan = prevBestRes.bestSan;
              pvMoves = prevBestRes.pvMoves;
              pvSans = prevBestRes.pvSans;
              onlyMoveGap = prevBestRes.onlyMoveGap || 0;

              let afterRes = await searchPositionAsync(posAfter, spec.depth, spec.movetime, { useRawDepth: true });
              if (state.cancelToken !== myToken) return;
              evalAfter = afterRes.scoreWhite;
              mateAfter = afterRes.mateIn;

              // Wstępna klasyfikacja do wykrycia kandydatów wymagających głębszej weryfikacji
              const probeRec = {
                side: pm.side,
                san: pm.san,
                move: pm.move,
                evalBefore,
                mateBefore,
                evalAfter,
                mateAfter,
                bestMove,
                onlyMoveGap,
                wpLoss: 0,
                onlyMoveWpGap: 0
              };
              const prelim = classifyMove(probeRec, isBookPos, sacInfo, prevMoveCategory);
              const playedSameAsBest = bestMove && moveKey(pm.move) === moveKey(bestMove);
              const needsVerify =
                (playedSameAsBest && Math.abs(evalAfter - evalBefore) > 180) ||
                prelim.category === "blunder" ||
                prelim.category === "miss" ||
                prelim.category === "brilliant" ||
                prelim.category === "great";

              if (needsVerify && spec.verifyDepth > spec.depth) {
                const verifyBefore = await searchPositionAsync(posBefore, spec.verifyDepth, spec.verifyTime, { useRawDepth: true });
                if (state.cancelToken !== myToken) return;
                evalBefore = verifyBefore.scoreWhite;
                mateBefore = verifyBefore.mateIn;
                bestMove = verifyBefore.bestMove;
                bestSan = verifyBefore.bestSan;
                pvMoves = verifyBefore.pvMoves;
                pvSans = verifyBefore.pvSans;
                onlyMoveGap = verifyBefore.onlyMoveGap || 0;

                const verifyAfter = await searchPositionAsync(posAfter, spec.verifyDepth, spec.verifyTime, { useRawDepth: true });
                if (state.cancelToken !== myToken) return;
                evalAfter = verifyAfter.scoreWhite;
                mateAfter = verifyAfter.mateIn;
                afterRes = verifyAfter; // następny ruch skorzysta już z głębszej oceny
              }

              prevEvalWhite = evalAfter;
              prevBestRes = afterRes;
            } else {
              const rawEvalSide = await evaluateAsync(posAfter, 1, 150);
              if (state.cancelToken !== myToken) return;
              evalAfter = posAfter.turn === WHITE ? rawEvalSide : -rawEvalSide;
              prevEvalWhite = evalAfter;
            }

            const rec = {
              ply: i + 1,
              side: pm.side,
              san: pm.san,
              move: pm.move,
              evalBefore,
              mateBefore,
              evalAfter,
              mateAfter,
              bestMove,
              bestSan,
              pvMoves,
              pvSans,
              wpLoss: 0,
              cpLoss: 0,
              onlyMoveGap,
              onlyMoveWpGap: 0,
              openingMatch: nonTrapBookMatches.length > 0 ? nonTrapBookMatches[0] : (bookMatches.length > 0 ? bookMatches[0] : null)
            };

            const cls = depth === 0
              ? { category: isBookPos ? "book" : "good", accuracy: 88, cpLoss: 0 }
              : classifyMove(rec, isBookPos, sacInfo, prevMoveCategory);
            rec.category = cls.category;
            rec.accuracy = cls.accuracy;
            rec.cpLoss = cls.cpLoss || 0;
            rec.note = buildMoveNote(rec, rec.category);
            analyzedMoves.push(rec);
          }

          if (state.cancelToken !== myToken) return;

          // Wylicz dokładności i Elo (model rygorystyczny)
          const wMoves = analyzedMoves.filter(m => m.side === WHITE);
          const bMoves = analyzedMoves.filter(m => m.side === BLACK);
          const accW = depth === 0 ? null : computeSideAccuracy(wMoves);
          const accB = depth === 0 ? null : computeSideAccuracy(bMoves);

          variantReqToken++;
          engineReqToken++;
          drillReqToken++;
          drillBusy = false;
          resetAsyncUiButtons();

          state.headers = headers;
          state.rawPgn = raw;
          state.positions = positions;
          state.moves = analyzedMoves;
          state.currentPly = 0;
          state.variant = null;
          posSearchCache.clear();
          state.reviewUi.selectedSq = -1;
          state.reviewUi.pendingPromo = null;
          clearUserDraw(true);
          state.currentDepth = depth;
          state.drill.active = false;
          state.drill.pendingPromo = null;
          el("an-promoOverlay").classList.remove("open");
          state.flipped = flipBlack;
          state.detectedOpening = OpeningBook.detectFromPositions(positions);
          const eloW = accW !== null ? estimateElo(accW, wMoves) : null;
          const eloB = accB !== null ? estimateElo(accB, bMoves) : null;
          state.accuracy = {
            white: accW,
            black: accB,
            eloWhite: eloW,
            eloBlack: eloB
          };

          // Sprawdź, czy ta partia została już wcześniej wczytana (po ID lub kanonicznej sekwencji ruchów)
          const movesKey = getMovesSignature(parsedMoves);
          const normPgn = normalizePgnKey(raw);
          let existingIdx = -1;
          if (existingGameId) {
            existingIdx = savedGames.findIndex(g => g.id === existingGameId);
          }
          if (existingIdx === -1) {
            existingIdx = savedGames.findIndex(g => {
              const savedKey = getSavedGameKey(g);
              return (movesKey && savedKey === movesKey) || normalizePgnKey(g.pgn) === normPgn;
            });
          }

          const maxDepth = getMaxImportDepth();
          const isSyncedDisplayed = typeof ChessComSync !== "undefined" && ChessComSync.hasDisplayedGame
            ? ChessComSync.hasDisplayedGame(movesKey, normPgn)
            : false;
          const shouldCacheAnalysis = depth >= maxDepth && isSyncedDisplayed;
          const totalErrorsUser = analyzedMoves.filter(m => m.side === state.userSide && ERROR_CATS.has(m.category)).length;
          const totalErrorsAll = analyzedMoves.filter(m => ERROR_CATS.has(m.category)).length;

          const alreadySaved = existingIdx >= 0;
          let upgradedSaved = false;
          let cachedBackfilled = false;

          if (alreadySaved) {
            const prev = savedGames[existingIdx];
            const prevDepth = typeof prev.depth === "number" ? prev.depth : -1;
            state.currentGameId = prev.id;

            if (depth > prevDepth) {
              const prevFixed = Array.isArray(prev.fixedErrorMoves) ? prev.fixedErrorMoves : [];
              const nextFixed = prev.userSide === state.userSide
                ? prevFixed.filter(idx => Number.isInteger(idx) && idx >= 0 && idx < total && ERROR_CATS.has(analyzedMoves[idx].category))
                : [];
              Object.assign(prev, {
                pgn: raw,
                movesKey,
                savedAt: Date.now(),
                white: headers.White || "Białe",
                black: headers.Black || "Czarne",
                result: headers.Result || "*",
                event: headers.Event || "",
                userSide: state.userSide,
                depth,
                movesCount: total,
                openingId: state.detectedOpening ? state.detectedOpening.line.id : null,
                openingEco: state.detectedOpening ? state.detectedOpening.line.eco : null,
                openingName: state.detectedOpening ? state.detectedOpening.line.name : null,
                accuracyWhite: accW,
                accuracyBlack: accB,
                eloWhite: eloW,
                eloBlack: eloB,
                accuracyUser: state.userSide === WHITE ? accW : accB,
                eloUser: state.userSide === WHITE ? eloW : eloB,
                totalErrorsUser,
                totalErrorsAll,
                fixedErrorMoves: nextFixed
              });
              if (shouldCacheAnalysis) {
                prev.analysisCache = serializeAnalysisCache(analyzedMoves, depth);
              }
              upgradedSaved = true;
              persistGames();
            } else if (depth === prevDepth && shouldCacheAnalysis && !prev.analysisCache) {
              prev.analysisCache = serializeAnalysisCache(analyzedMoves, depth);
              cachedBackfilled = true;
              persistGames();
            }
          } else {
            const gameRecord = {
              id: "game_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
              pgn: raw,
              movesKey,
              savedAt: Date.now(),
              white: headers.White || "Białe",
              black: headers.Black || "Czarne",
              result: headers.Result || "*",
              event: headers.Event || "",
              userSide: state.userSide,
              depth,
              movesCount: total,
              openingId: state.detectedOpening ? state.detectedOpening.line.id : null,
              openingEco: state.detectedOpening ? state.detectedOpening.line.eco : null,
              openingName: state.detectedOpening ? state.detectedOpening.line.name : null,
              accuracyWhite: accW,
              accuracyBlack: accB,
              eloWhite: eloW,
              eloBlack: eloB,
              accuracyUser: state.userSide === WHITE ? accW : accB,
              eloUser: state.userSide === WHITE ? eloW : eloB,
              totalErrorsUser,
              totalErrorsAll,
              fixedErrorMoves: []
            };
            if (shouldCacheAnalysis) {
              gameRecord.analysisCache = serializeAnalysisCache(analyzedMoves, depth);
            }

            savedGames.unshift(gameRecord);
            if (savedGames.length > 200) savedGames = savedGames.slice(0, 200);
            state.currentGameId = gameRecord.id;
            persistGames();
          }

          el("an-pgnModal").classList.remove("open");
          clearLiveEngineDisplay();
          renderAll();
          AppRouter.refreshDashboards();
          SharedUtils.showToast(
            alreadySaved
              ? (upgradedSaved
                  ? `Zaktualizowano analizę do głęb. ${depth} (${total} półruchów)!`
                  : cachedBackfilled
                    ? `Zapisano pełną analizę (maks. głęb. ${depth}) do szybkiego otwarcia.`
                    : existingGameId
                      ? `Wczytano zapisaną partię (${total} półruchów).`
                      : `Ta partia była już wcześniej wczytana — nie dodano jej ponownie do statystyk.`)
              : `Przeanalizowano ${total} półruchów i zapisano w statystykach!`
          );
        } catch (err) {
          if (state.cancelToken === myToken) {
            errBox.textContent = err.message;
            errBox.classList.add("show");
            progBox.classList.remove("show");
          }
        } finally {
          if (state.cancelToken === myToken) {
            state.analyzing = false;
            el("an-btnStartImport").disabled = false;
          }
        }
      }

      function resetGame() {
        stopAutoplay();
        cancelDrillDrag();
        state.cancelToken++;
        state.analyzing = false;
        StockfishEngine.stop();
        variantReqToken++;
        engineReqToken++;
        drillReqToken++;
        drillBusy = false;
        resetAsyncUiButtons();
        el("an-btnStartImport").disabled = false;
        el("an-importProgress").classList.remove("show");

        state.positions = [new Position()];
        state.moves = [];
        state.headers = { White: "Białe", Black: "Czarne", Result: "*", Event: "" };
        state.rawPgn = "";
        state.currentGameId = null;
        state.currentDepth = null;
        state.currentPly = 0;
        state.variant = null;
        posSearchCache.clear();
        state.reviewUi.selectedSq = -1;
        state.reviewUi.pendingPromo = null;
        clearUserDraw(true);
        state.drill.active = false;
        state.drill.pendingPromo = null;
        el("an-promoOverlay").classList.remove("open");
        state.detectedOpening = null;
        state.accuracy = { white: null, black: null, eloWhite: null, eloBlack: null };
        clearLiveEngineDisplay();
        renderAll();
        AppRouter.refreshDashboards();
        SharedUtils.showToast("Wyczyszczono partię.");
      }

      // --- TRYB TRENINGU PARTII (WSZYSTKIE RUCHY: DOBRE I GORSZE) ---
      const GOOD_CATS = new Set(["book", "brilliant", "great", "best", "excellent", "good"]);
      const ERROR_CATS = new Set(["inaccuracy", "mistake", "miss", "blunder"]);

      async function ensureBestMoveForRec(rec) {
        if (rec.bestMove) return;
        const posBefore = state.positions[rec.ply - 1];
        const res = await searchPositionAsync(posBefore, 3, 450);
        rec.bestMove = res.bestMove;
        rec.bestSan = res.bestSan;
        rec.pvMoves = res.pvMoves;
        rec.pvSans = res.pvSans;
        rec.evalBefore = res.scoreWhite;
        rec.mateBefore = res.mateIn;
      }

      async function buildDrillVariant(item, firstMove, preferredPvMoves = null, initialEval = null, initialMate = null) {
        const rec = state.moves[item.moveIndex];
        const basePos = state.positions[item.moveIndex].clone();
        const sim = basePos.clone();

        let rawMoves = [];
        if (preferredPvMoves && preferredPvMoves.length > 0 && moveKey(preferredPvMoves[0]) === moveKey(firstMove)) {
          rawMoves = preferredPvMoves.slice(0, 8);
        } else {
          rawMoves = [firstMove];
        }

        // Dolicz kontynuację, jeśli wariant ma mniej niż 2 półruchy
        if (rawMoves.length < 2) {
          const afterFirst = basePos.clone();
          afterFirst.makeMove(firstMove);
          const contRes = await searchPositionAsync(afterFirst, 3, 280);
          if (contRes.pvMoves && contRes.pvMoves.length > 0) {
            rawMoves = [firstMove, ...contRes.pvMoves.slice(0, 7)];
            if (initialEval === null) initialEval = contRes.scoreWhite;
            if (initialMate === null) initialMate = contRes.mateIn ?? null;
          }
        }

        const positions = [basePos.clone()];
        const moves = [];
        const evals = [rec.evalBefore ?? 0];
        const mates = [rec.mateBefore ?? null];

        for (let i = 0; i < rawMoves.length; i++) {
          const cand = rawMoves[i];
          const legal = sim.generateLegalMoves(false);
          const m = legal.find(x => x.from === cand.from && x.to === cand.to && x.promo === cand.promo);
          if (!m) break;
          const san = sim.moveToSan(m, legal);
          const plyIdx = rec.ply + i;
          const num = Math.floor((plyIdx - 1) / 2) + 1;
          const label = (sim.turn === WHITE ? `${num}. ` : `${num}... `) + san;
          sim.makeMove(m);
          positions.push(sim.clone());
          moves.push({ move: m, san, label });

          if (i === 0 && initialEval !== null) {
            evals.push(initialEval);
            mates.push(initialMate);
          } else {
            const nextLegal = sim.generateLegalMoves(false);
            if (nextLegal.length === 0) {
              if (sim.inCheck(sim.turn)) {
                evals.push(sim.turn === WHITE ? -MATE_SCORE : MATE_SCORE);
                mates.push(0);
              } else {
                evals.push(0);
                mates.push(null);
              }
            } else {
              const qRes = await searchPositionAsync(sim, 6, 250, { useRawDepth: true });
              evals.push(qRes.scoreWhite);
              mates.push(qRes.mateIn ?? null);
            }
          }
        }

        const num = Math.floor((rec.ply - 1) / 2) + 1;
        const pref = rec.side === WHITE ? `${num}.` : `${num}...`;
        const firstSan = moves[0] ? moves[0].san : "";
        const isEngineBest = !!(rec.bestMove && moveKey(firstMove) === moveKey(rec.bestMove));

        return {
          title: isEngineBest
            ? `Wariant główny silnika: ${pref}${firstSan}`
            : `Wariant po Twoim ruchu: ${pref}${firstSan}`,
          isEngineBest,
          positions,
          moves,
          evals,
          mates,
          step: moves.length > 0 ? 1 : 0
        };
      }

      function stepDrillVariant(targetStep, playMoveSound = true) {
        const item = state.drill.items[state.drill.index];
        if (!item || !item.variant) return;
        const clamped = Math.max(0, Math.min(item.variant.moves.length, targetStep));
        const wasViewingGame = state.drill.viewingGameMove;
        state.drill.viewingGameMove = false;
        if (clamped !== item.variant.step || wasViewingGame) {
          clearUserDraw(true);
          clearLiveEngineDisplay();
          item.variant.step = clamped;
          if (playMoveSound && clamped > 0) {
            const mv = item.variant.moves[clamped - 1].move;
            const pos = item.variant.positions[clamped];
            const snd = pos.inCheck(pos.turn) ? "check" : (mv.cap ? "capture" : "move");
            SharedUtils.playSound(snd, state.soundEnabled);
          }
          renderAll();
          maybeAutoAnalyze();
        }
      }

      async function deepenDrillVariant() {
        const item = state.drill.items[state.drill.index];
        if (!item || !item.variant || !item.variant.moves.length || !item.variant.positions[1] || drillBusy) return;
        const btn = el("an-drillVarDeepen");
        const startIdx = state.drill.index;
        const firstMove = item.variant.moves[0].move;
        const afterFirst = item.variant.positions[1].clone();
        const myReq = ++drillReqToken;

        drillBusy = true;
        btn.disabled = true;
        btn.textContent = "⏳ Liczę...";
        try {
          const res = await searchPositionAsync(afterFirst, 4, 1800);
          let curItem = state.drill.items[state.drill.index];
          if (myReq !== drillReqToken || !state.drill.active || state.drill.index !== startIdx || curItem !== item || !curItem.variant) {
            return;
          }
          const fullPv = [firstMove, ...(res.pvMoves || [])];
          const nextVariant = await buildDrillVariant(curItem, firstMove, fullPv, res.scoreWhite, res.mateIn ?? null);
          curItem = state.drill.items[state.drill.index];
          if (myReq !== drillReqToken || !state.drill.active || state.drill.index !== startIdx || curItem !== item) {
            return;
          }
          nextVariant.title += ` (głęb. ${res.depth})`;
          curItem.variant = nextVariant;
          state.drill.viewingGameMove = false;
          renderAll();
          SharedUtils.showToast("Wariant pogłębiony!");
        } catch (err) {
          if (myReq === drillReqToken) SharedUtils.showToast(`Błąd silnika: ${err.message}`);
        } finally {
          if (myReq === drillReqToken) {
            drillBusy = false;
            btn.disabled = false;
            btn.textContent = "⚡ Pogłęb";
          }
        }
      }

      async function switchDrillVariantSource() {
        const item = state.drill.items[state.drill.index];
        if (!item || !item.variant || !item.solvedMove || drillBusy) return;
        const rec = state.moves[item.moveIndex];
        const myReq = ++drillReqToken;
        drillBusy = true;
        try {
          await ensureBestMoveForRec(rec);
          if (myReq !== drillReqToken || !state.drill.active || state.drill.items[state.drill.index] !== item || !rec.bestMove) return;
          const nextVariant = item.variant.isEngineBest
            ? await buildDrillVariant(item, item.solvedMove, null, item.solvedEval ?? null, item.solvedMate ?? null)
            : await buildDrillVariant(item, rec.bestMove, rec.pvMoves, rec.evalBefore ?? null, rec.mateBefore ?? null);
          if (myReq !== drillReqToken || !state.drill.active || state.drill.items[state.drill.index] !== item) return;
          item.variant = nextVariant;
          state.drill.viewingGameMove = false;
          SharedUtils.playSound("move", state.soundEnabled);
          renderAll();
        } catch (err) {
          if (myReq === drillReqToken) SharedUtils.showToast(`Błąd silnika: ${err.message}`);
        } finally {
          if (myReq === drillReqToken) drillBusy = false;
        }
      }

      function buildDrillItems(sideFilter, scopeFilter) {
        const list = [];
        for (let i = 0; i < state.moves.length; i++) {
          const rec = state.moves[i];
          if (sideFilter !== "both" && rec.side !== sideFilter) continue;
          if (scopeFilter === "errors" && !ERROR_CATS.has(rec.category)) continue;
          list.push({
            moveIndex: i,
            status: "pending", // "pending" | "clean" | "retry" | "skipped"
            attempts: 0,
            solvedPos: null,
            solvedMove: null,
            solvedSan: null,
            solvedEval: undefined,
            solvedMate: null,
            variant: null
          });
        }
        return list;
      }

      function startDrill(sideFilter = state.userSide, scopeFilter = "errors") {
        if (state.moves.length === 0) return;
        stopAutoplay();
        cancelDrillDrag();
        variantReqToken++;
        cancelDrillPending();
        state.variant = null;
        state.reviewUi.selectedSq = -1;
        state.reviewUi.pendingPromo = null;
        clearUserDraw(true);
        clearLiveEngineDisplay();

        state.drill.active = true;
        state.drill.sideFilter = sideFilter;
        state.drill.scopeFilter = scopeFilter;
        state.drill.items = buildDrillItems(sideFilter, scopeFilter);
        state.drill.index = 0;
        state.drill.pendingPromo = null;
        el("an-promoOverlay").classList.remove("open");

        if (sideFilter === WHITE) state.flipped = false;
        else if (sideFilter === BLACK) state.flipped = true;

        loadDrillItem(0);
      }

      function exitDrill() {
        cancelDrillDrag();
        cancelDrillPending();
        if (!state.drill.active) return;
        const item = state.drill.items[state.drill.index];
        const targetPly = item ? item.moveIndex + 1 : state.currentPly;
        state.drill.active = false;
        state.drill.viewingGameMove = false;
        state.drill.pendingPromo = null;
        state.reviewUi.selectedSq = -1;
        state.reviewUi.pendingPromo = null;
        clearUserDraw(true);
        el("an-promoOverlay").classList.remove("open");
        goToPly(targetPly, false);
      }

      function toggleDrillGameMove(forceVal = null) {
        const item = state.drill.items[state.drill.index];
        if (!item || !item.solvedMove) return;
        const rec = state.moves[item.moveIndex];
        if (!rec || !rec.move) return;
        const nextVal = forceVal === null ? !state.drill.viewingGameMove : !!forceVal;
        if (nextVal === state.drill.viewingGameMove) return;
        state.drill.viewingGameMove = nextVal;
        clearUserDraw(true);
        clearLiveEngineDisplay();
        const mv = nextVal
          ? rec.move
          : (item.variant && item.variant.step > 0 ? item.variant.moves[item.variant.step - 1].move : item.solvedMove);
        SharedUtils.playSound(mv.cap ? "capture" : "move", state.soundEnabled);
        renderAll();
      }

      function loadDrillItem(idx) {
        cancelDrillDrag();
        cancelDrillPending();
        clearUserDraw(true);
        clearLiveEngineDisplay();
        const items = state.drill.items;
        state.drill.selectedSq = -1;
        state.drill.correctSq = -1;
        state.drill.wrongSq = -1;
        state.drill.hintLevel = 0;
        state.drill.viewingGameMove = false;
        state.drill.pendingPromo = null;
        el("an-promoOverlay").classList.remove("open");

        if (items.length === 0) {
          state.drill.index = 0;
          state.drill.feedback = {
            type: "success",
            text: "Brak ruchów w tym filtrze (np. brak błędów!). Przełącz u góry na „Wszystkie ruchy”, aby trenować całą partię.",
            actions: []
          };
          renderAll();
          return;
        }

        state.drill.index = Math.max(0, Math.min(items.length - 1, idx));
        const item = items[state.drill.index];
        const rec = state.moves[item.moveIndex];
        const num = Math.floor((rec.ply - 1) / 2) + 1;
        const sideLabel = rec.side === WHITE ? "Białe" : "Czarne";

        if (item.status === "pending") {
          state.drill.feedback = {
            type: "normal",
            text: `Ruch ${num} (${sideLabel}): znajdź silne zagranie w tej pozycji (dobre z partii albo lepsze!).`,
            actions: []
          };
        } else {
          const origCat = CATEGORIES[rec.category] || CATEGORIES.good;
          state.drill.feedback = {
            type: item.status === "skipped" ? "hint" : "success",
            text: `Ukończono: zagrano ${item.solvedSan}. W partii było ${rec.san} (${origCat.label}), silnik: ${rec.bestSan || rec.san}.`,
            actions: []
          };
        }
        renderAll();
      }

      async function commitDrillMove(move) {
        const item = state.drill.items[state.drill.index];
        if (!item || item.status !== "pending" || drillBusy) return;

        const rec = state.moves[item.moveIndex];
        const myReq = ++drillReqToken;
        drillBusy = true;
        try {
          await ensureBestMoveForRec(rec);
          if (myReq !== drillReqToken || !state.drill.active || state.drill.items[state.drill.index] !== item || item.status !== "pending") return;

          const posBefore = state.positions[item.moveIndex].clone();
          const playedSan = posBefore.moveToSan(move);
          const playedKey = moveKey(move);
          const gameKey = moveKey(rec.move);
          const bestKey = rec.bestMove ? moveKey(rec.bestMove) : -1;
          const wasBadInGame = ERROR_CATS.has(rec.category);

          const posAfter = posBefore.clone();
          posAfter.makeMove(move);

          let accepted = false;
          let msg = "";
          let solvedEval = rec.evalBefore ?? 0;
          let solvedMate = rec.mateBefore ?? null;
          let altPvMoves = null;

          if (playedKey === bestKey) {
            accepted = true;
            solvedEval = rec.evalBefore ?? 0;
            solvedMate = rec.mateBefore ?? null;
            msg = wasBadInGame
              ? `★ Brawo! Poprawiłeś ${rec.san} (${CATEGORIES[rec.category].label}) na najlepszy ruch silnika: ${playedSan}!`
              : `★ Znakomicie! ${playedSan} to najlepszy ruch silnika${playedKey === gameKey ? " (tak samo jak w partii)" : ""}.`;
          } else if (playedKey === gameKey && GOOD_CATS.has(rec.category)) {
            accepted = true;
            solvedEval = rec.evalAfter ?? 0;
            solvedMate = rec.mateAfter ?? null;
            msg = `✓ Dobrze! Potwierdziłeś solidny ruch z partii: ${playedSan} (${CATEGORIES[rec.category].label}).${rec.bestSan && rec.bestSan !== playedSan ? ` Najlepszy wg silnika: ${rec.bestSan}.` : ""}`;
          } else if (playedKey === gameKey && wasBadInGame) {
            accepted = false;
            msg = `✗ To ten sam słabszy ruch co w partii (${rec.san} – ${CATEGORIES[rec.category].label}, ${formatEval(rec.evalBefore, rec.mateBefore ?? null)} → ${formatEval(rec.evalAfter, rec.mateAfter ?? null)}). Spróbuj znaleźć lepsze zagranie!`;
          } else {
            // Ocena alternatywnego ruchu w locie
            const altRes = await searchPositionAsync(posAfter, 2, 240);
            if (myReq !== drillReqToken || !state.drill.active || state.drill.items[state.drill.index] !== item || item.status !== "pending") return;

            solvedEval = altRes.scoreWhite;
            solvedMate = altRes.mateIn ?? null;
            altPvMoves = [move, ...(altRes.pvMoves || [])];
            const wpBefore = rec.side === WHITE ? cpToWinProbWhite(rec.evalBefore) : (100 - cpToWinProbWhite(rec.evalBefore));
            const wpAfter = rec.side === WHITE ? cpToWinProbWhite(altRes.scoreWhite) : (100 - cpToWinProbWhite(altRes.scoreWhite));
            const wpLoss = Math.max(0, wpBefore - wpAfter);
            const sideSign = rec.side === WHITE ? 1 : -1;
            const altEvalSide = altRes.scoreWhite * sideSign;
            const altMateSide = (altRes.mateIn !== null && altRes.mateIn !== undefined)
              ? (altRes.mateIn === 0 ? (altEvalSide >= 0 ? 1 : -1) : altRes.mateIn * sideSign)
              : null;
            const keepsMate = altEvalSide > MATE_SCORE - 100 || (altMateSide !== null && altMateSide > 0);

            if (keepsMate || wpLoss <= 4.5) {
              accepted = true;
              msg = wasBadInGame
                ? `✓ Dobra poprawa! ${playedSan} (${formatEval(altRes.scoreWhite, altRes.mateIn)}) jest wyraźnie lepsze niż ${rec.san}. Top silnika: ${rec.bestSan}.`
                : `✓ Silna alternatywa: ${playedSan} (${formatEval(altRes.scoreWhite, altRes.mateIn)}). W partii było ${rec.san}, silnik polecał ${rec.bestSan}.`;
            } else {
              accepted = false;
              msg = `✗ Ruch ${playedSan} pogarsza ocenę (${formatEval(rec.evalBefore, rec.mateBefore ?? null)} → ${formatEval(altRes.scoreWhite, altRes.mateIn)}). Spróbuj jeszcze raz lub użyj podpowiedzi.`;
            }
          }

          if (accepted) {
            const preferredPv = (playedKey === bestKey) ? rec.pvMoves : altPvMoves;
            const builtVariant = await buildDrillVariant(item, move, preferredPv, solvedEval, solvedMate);
            if (myReq !== drillReqToken || !state.drill.active || state.drill.items[state.drill.index] !== item) return;

            item.status = item.attempts === 0 && state.drill.hintLevel === 0 ? "clean" : "retry";
            if (wasBadInGame && state.currentGameId) {
              const g = savedGames.find(x => x.id === state.currentGameId);
              if (g) {
                if (!Array.isArray(g.fixedErrorMoves)) g.fixedErrorMoves = [];
                if (!g.fixedErrorMoves.includes(item.moveIndex)) {
                  g.fixedErrorMoves.push(item.moveIndex);
                  persistGames();
                }
              }
            }
            item.solvedPos = posAfter;
            item.solvedMove = move;
            item.solvedSan = playedSan;
            item.solvedEval = solvedEval;
            item.solvedMate = solvedMate;
            item.variant = builtVariant;
            const confirmedGoodGameMove = playedKey === gameKey && GOOD_CATS.has(rec.category);
            item.solvedCategory = confirmedGoodGameMove ? rec.category : null;
            if (confirmedGoodGameMove && builtVariant.moves[0]) {
              builtVariant.moves[0].category = rec.category;
              builtVariant.moves[0].preserveBook = rec.category === "book";
            }
            clearUserDraw(true);
            state.drill.selectedSq = -1;
            state.drill.wrongSq = -1;
            state.drill.correctSq = move.to;
            state.drill.hintLevel = 0;
            state.drill.viewingGameMove = false;
            SharedUtils.playSound(move.cap ? "capture" : "success", state.soundEnabled);
            state.drill.feedback = {
              type: "success",
              text: msg,
              actions: []
            };
          } else {
            item.attempts++;
            state.drill.selectedSq = -1;
            state.drill.wrongSq = move.to;
            SharedUtils.playSound("wrong", state.soundEnabled);
            state.drill.feedback = {
              type: "error",
              text: msg,
              actions: []
            };
          }
          renderAll();
          if (accepted) maybeAutoAnalyze();
        } catch (err) {
          if (myReq === drillReqToken) SharedUtils.showToast(`Błąd silnika: ${err.message}`);
        } finally {
          if (myReq === drillReqToken) drillBusy = false;
        }
      }

      async function giveDrillHint() {
        const item = state.drill.items[state.drill.index];
        if (!item || item.status !== "pending" || drillBusy) return;
        const rec = state.moves[item.moveIndex];
        const myReq = ++drillReqToken;
        drillBusy = true;
        try {
          await ensureBestMoveForRec(rec);
          if (myReq !== drillReqToken || !state.drill.active || state.drill.items[state.drill.index] !== item || item.status !== "pending") return;
          const targetMove = rec.bestMove || rec.move;
          const targetSan = rec.bestSan || rec.san;

          state.drill.hintLevel = Math.min(2, state.drill.hintLevel + 1);
          state.drill.feedback = {
            type: "hint",
            text: state.drill.hintLevel === 1
              ? `💡 Podpowiedź 1/2: wykonaj ruch bierką z pola ${sqName(targetMove.from)}.`
              : `💡 Podpowiedź 2/2: zagraj ${targetSan} (${sqName(targetMove.from)} → ${sqName(targetMove.to)}).`,
            actions: []
          };
          renderAll();
        } catch (err) {
          if (myReq === drillReqToken) SharedUtils.showToast(`Błąd silnika: ${err.message}`);
        } finally {
          if (myReq === drillReqToken) drillBusy = false;
        }
      }

      async function revealDrillMove() {
        const item = state.drill.items[state.drill.index];
        if (!item || item.status !== "pending" || drillBusy) return;
        const rec = state.moves[item.moveIndex];
        const myReq = ++drillReqToken;
        drillBusy = true;
        try {
          await ensureBestMoveForRec(rec);
          if (myReq !== drillReqToken || !state.drill.active || state.drill.items[state.drill.index] !== item || item.status !== "pending") return;
          const bestMove = rec.bestMove || rec.move;
          const bestSan = rec.bestSan || rec.san;

          const posAfter = state.positions[item.moveIndex].clone();
          posAfter.makeMove(bestMove);

          const builtVariant = await buildDrillVariant(item, bestMove, rec.pvMoves, rec.evalBefore ?? null, rec.mateBefore ?? null);
          if (myReq !== drillReqToken || !state.drill.active || state.drill.items[state.drill.index] !== item) return;

          item.status = "skipped";
          item.solvedPos = posAfter;
          item.solvedMove = bestMove;
          item.solvedSan = bestSan;
          item.solvedEval = rec.evalBefore ?? 0;
          item.solvedMate = rec.mateBefore ?? null;
          item.variant = builtVariant;
          item.solvedCategory = null;
          clearUserDraw(true);
          state.drill.selectedSq = -1;
          state.drill.wrongSq = -1;
          state.drill.hintLevel = 0;
          state.drill.viewingGameMove = false;

          SharedUtils.playSound("move", state.soundEnabled);
          state.drill.feedback = {
            type: "hint",
            text: `👁️ Rozwiązanie: ${bestSan}. W partii zagrano ${rec.san} (${(CATEGORIES[rec.category] || CATEGORIES.good).label}).`,
            actions: []
          };
          renderAll();
          maybeAutoAnalyze();
        } catch (err) {
          if (myReq === drillReqToken) SharedUtils.showToast(`Błąd silnika: ${err.message}`);
        } finally {
          if (myReq === drillReqToken) drillBusy = false;
        }
      }

      function cancelDrillDrag() {
        state.drill.drag = null;
        state.reviewUi.drag = null;
        el("tr-dragGhost").style.display = "none";
        el("an-chessboard")?.querySelectorAll(".dragging-origin").forEach(n => n.classList.remove("dragging-origin"));
      }

      function getDrillSquareFromPoint(clientX, clientY) {
        const rect = el("an-chessboard").getBoundingClientRect();
        if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return -1;
        const vc = Math.floor(((clientX - rect.left) / rect.width) * 8);
        const vr = Math.floor(((clientY - rect.top) / rect.height) * 8);
        if (vc < 0 || vc > 7 || vr < 0 || vr > 7) return -1;
        const r = state.flipped ? 7 - vr : vr;
        const c = state.flipped ? 7 - vc : vc;
        return (r << 3) | c;
      }

      function tryCommitDrillSquareMove(fromSq, toSq) {
        const pos = getCurrentPosition();
        const legal = pos.generateLegalMoves(false).filter(m => m.from === fromSq && m.to === toSq);
        if (legal.length === 0) return false;
        if (legal.length > 1 && legal[0].promo) {
          state.drill.pendingPromo = legal;
          const box = el("an-promoChoices");
          box.innerHTML = "";
          [QUEEN, ROOK, BISHOP, KNIGHT].forEach(pt => {
            const mv = legal.find(m => m.promo === pt);
            if (!mv) return;
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "promo-btn";
            btn.innerHTML = PIECE_SVGS[makePiece(pos.turn, pt)];
            btn.addEventListener("click", () => {
              el("an-promoOverlay").classList.remove("open");
              state.drill.pendingPromo = null;
              commitDrillMove(mv);
            });
            box.appendChild(btn);
          });
          el("an-promoOverlay").classList.add("open");
          return true;
        }
        commitDrillMove(legal[0]);
        return true;
      }

      function commitReviewMove(move) {
        stopAutoplay();
        variantReqToken++;
        state.reviewUi.selectedSq = -1;
        clearUserDraw(true);

        // Zgodny z kolejnym ruchem partii głównej -> po prostu przejdź dalej
        if (!state.variant && state.currentPly < state.moves.length) {
          const nextRec = state.moves[state.currentPly];
          if (nextRec && nextRec.move && moveKey(nextRec.move) === moveKey(move)) {
            goToPly(state.currentPly + 1, true);
            return;
          }
        }

        const posBefore = getCurrentPosition().clone();
        const legal = posBefore.generateLegalMoves(false);
        const san = posBefore.moveToSan(move, legal);
        const posAfter = posBefore.clone();
        posAfter.makeMove(move);

        if (!state.variant) {
          const startPly = state.currentPly + 1;
          const num = Math.floor((startPly - 1) / 2) + 1;
          const label = (posBefore.turn === WHITE ? `${num}. ` : `${num}... `) + san;
          const prevEval = state.currentPly > 0 ? state.moves[state.currentPly - 1].evalAfter : 30;
          const prevMate = state.currentPly > 0 ? (state.moves[state.currentPly - 1].mateAfter ?? null) : null;

          state.variant = {
            basePly: state.currentPly,
            startPly,
            isManual: true,
            title: `Wariant własny (od ruchu ${num}${posBefore.turn === WHITE ? "." : "..."})`,
            note: "Możesz ruszać figurami obu stron. Kliknij „Analizuj pozycję” lub włącz Auto-analizę, aby zobaczyć ikonki klasyfikacji.",
            positions: [posBefore, posAfter],
            moves: [{ move, san, label, category: null, note: null, analysisDepth: 0 }],
            evals: [prevEval, null],
            mates: [prevMate, null],
            step: 1
          };
        } else {
          const v = state.variant;
          const st = v.step;
          v.positions = v.positions.slice(0, st + 1);
          v.moves = v.moves.slice(0, st);
          v.evals = v.evals.slice(0, st + 1);
          v.mates = v.mates.slice(0, st + 1);

          const baseStartPly = v.startPly ?? v.basePly;
          const plyIdx = baseStartPly + st;
          const num = Math.floor((plyIdx - 1) / 2) + 1;
          const label = (posBefore.turn === WHITE ? `${num}. ` : `${num}... `) + san;

          v.positions.push(posAfter);
          v.moves.push({ move, san, label, category: null, note: null, analysisDepth: 0 });
          v.evals.push(null);
          v.mates.push(null);
          v.step = v.moves.length;
        }

        clearLiveEngineDisplay();
        const snd = posAfter.inCheck(posAfter.turn) ? "check" : (move.cap ? "capture" : "move");
        SharedUtils.playSound(snd, state.soundEnabled);
        renderAll();
        maybeAutoAnalyze();
      }

      function tryCommitReviewSquareMove(fromSq, toSq) {
        const pos = getCurrentPosition();
        const legal = pos.generateLegalMoves(false).filter(m => m.from === fromSq && m.to === toSq);
        if (legal.length === 0) return false;
        if (legal.length > 1 && legal[0].promo) {
          state.reviewUi.pendingPromo = legal;
          const box = el("an-promoChoices");
          box.innerHTML = "";
          [QUEEN, ROOK, BISHOP, KNIGHT].forEach(pt => {
            const mv = legal.find(m => m.promo === pt);
            if (!mv) return;
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "promo-btn";
            btn.innerHTML = PIECE_SVGS[makePiece(pos.turn, pt)];
            btn.addEventListener("click", () => {
              el("an-promoOverlay").classList.remove("open");
              state.reviewUi.pendingPromo = null;
              commitReviewMove(mv);
            });
            box.appendChild(btn);
          });
          el("an-promoOverlay").classList.add("open");
          return true;
        }
        commitReviewMove(legal[0]);
        return true;
      }

      function onDrillPointerDown(e) {
        if (state.drill.pendingPromo || state.reviewUi.pendingPromo) return;

        // PPM: rysowanie strzałek (przeciągnięcie) i czerwonych pól (kliknięcie)
        if (e.button === 2) {
          e.preventDefault();
          cancelDrillDrag();
          const sq = getDrillSquareFromPoint(e.clientX, e.clientY);
          if (sq < 0) return;
          state.userDraw.rightDrag = { fromSq: sq, toSq: sq };
          return;
        }

        if (e.button !== undefined && e.button !== 0) return;

        // LPM: wyczyść narysowane adnotacje użytkownika
        clearUserDraw(false);

        // Przegląd partii i warianty (obie strony)
        if (!state.drill.active) {
          if (state.analyzing) return;
          const sq = getDrillSquareFromPoint(e.clientX, e.clientY);
          if (sq < 0) return;

          if (state.reviewUi.selectedSq !== -1 && state.reviewUi.selectedSq !== sq) {
            if (tryCommitReviewSquareMove(state.reviewUi.selectedSq, sq)) return;
          }

          const pos = getCurrentPosition();
          const pc = pos.board[sq];
          if (!pc || pieceColor(pc) !== pos.turn) {
            state.reviewUi.selectedSq = -1;
            renderBoard();
            return;
          }

          const wasAlreadySelected = state.reviewUi.selectedSq === sq;
          state.reviewUi.selectedSq = sq;
          const rect = el("an-chessboard").getBoundingClientRect();
          state.reviewUi.drag = {
            fromSq: sq,
            piece: pc,
            startX: e.clientX,
            startY: e.clientY,
            dragging: false,
            wasAlreadySelected,
            sqSize: rect.width / 8
          };
          renderBoard();
          return;
        }

        // Tryb treningu poprawy ruchów
        const item = state.drill.items[state.drill.index];
        if (item && item.status !== "pending" && item.solvedMove) {
          const rec = state.moves[item.moveIndex];
          const onFirstStep = !item.variant || item.variant.step === 1;
          const canCompare = onFirstStep && rec && rec.move && ERROR_CATS.has(rec.category) && moveKey(item.solvedMove) !== moveKey(rec.move);
          if (canCompare) {
            const clickedSq = getDrillSquareFromPoint(e.clientX, e.clientY);
            if (!state.drill.viewingGameMove && (clickedSq === rec.move.to || clickedSq === rec.move.from)) {
              toggleDrillGameMove(true);
              return;
            }
            if (state.drill.viewingGameMove && (clickedSq === item.solvedMove.to || clickedSq === rec.move.to)) {
              toggleDrillGameMove(false);
              return;
            }
          }
        }
        if (!item || item.status !== "pending") return;

        const sq = getDrillSquareFromPoint(e.clientX, e.clientY);
        if (sq < 0) return;

        if (state.drill.selectedSq !== -1 && state.drill.selectedSq !== sq) {
          if (tryCommitDrillSquareMove(state.drill.selectedSq, sq)) return;
        }

        const pos = getCurrentPosition();
        const pc = pos.board[sq];
        if (!pc || pieceColor(pc) !== pos.turn) {
          state.drill.selectedSq = -1;
          renderBoard();
          return;
        }

        const wasAlreadySelected = state.drill.selectedSq === sq;
        state.drill.selectedSq = sq;
        const rect = el("an-chessboard").getBoundingClientRect();
        state.drill.drag = {
          fromSq: sq,
          piece: pc,
          startX: e.clientX,
          startY: e.clientY,
          dragging: false,
          wasAlreadySelected,
          sqSize: rect.width / 8
        };
        renderBoard();
      }

      function onDrillPointerMove(e) {
        if (state.userDraw.rightDrag) {
          const hoverSq = getDrillSquareFromPoint(e.clientX, e.clientY);
          if (hoverSq !== state.userDraw.rightDrag.toSq) {
            state.userDraw.rightDrag.toSq = hoverSq;
            renderArrows();
          }
          return;
        }

        const d = state.drill.drag || state.reviewUi.drag;
        if (!d) return;
        const dist = Math.hypot(e.clientX - d.startX, e.clientY - d.startY);
        const ghost = el("tr-dragGhost");
        if (!d.dragging && dist > 6) {
          d.dragging = true;
          ghost.style.width = d.sqSize + "px";
          ghost.style.height = d.sqSize + "px";
          ghost.innerHTML = PIECE_SVGS[d.piece];
          ghost.style.display = "block";
          const originPiece = el("an-chessboard").querySelector(`[data-sq="${d.fromSq}"] .piece-svg`);
          if (originPiece) originPiece.classList.add("dragging-origin");
        }
        if (d.dragging) {
          ghost.style.left = e.clientX + "px";
          ghost.style.top = e.clientY + "px";
        }
      }

      function onDrillPointerUp(e) {
        const rd = state.userDraw.rightDrag;
        if (rd && (e.type === "pointercancel" || e.button === undefined || e.button === 2)) {
          state.userDraw.rightDrag = null;
          if (e.type !== "pointercancel") {
            const dropSq = getDrillSquareFromPoint(e.clientX, e.clientY);
            if (dropSq >= 0) {
              if (dropSq === rd.fromSq) {
                if (state.userDraw.marks.has(dropSq)) state.userDraw.marks.delete(dropSq);
                else state.userDraw.marks.add(dropSq);
              } else {
                const key = `${rd.fromSq}-${dropSq}`;
                if (state.userDraw.arrows.has(key)) state.userDraw.arrows.delete(key);
                else state.userDraw.arrows.set(key, { from: rd.fromSq, to: dropSq });
              }
            }
          }
          applyUserSquareMarks();
          renderArrows();
          return;
        }

        if (e.type !== "pointercancel" && e.button !== undefined && e.button !== 0) return;

        const isDrillDrag = !!state.drill.drag;
        const ui = isDrillDrag ? state.drill : (state.reviewUi.drag ? state.reviewUi : null);
        if (!ui) return;
        const d = ui.drag;
        ui.drag = null;
        el("tr-dragGhost").style.display = "none";
        el("an-chessboard").querySelectorAll(".dragging-origin").forEach(n => n.classList.remove("dragging-origin"));

        const tryMove = isDrillDrag ? tryCommitDrillSquareMove : tryCommitReviewSquareMove;
        if (d.dragging) {
          const dropSq = getDrillSquareFromPoint(e.clientX, e.clientY);
          if (dropSq >= 0 && dropSq !== d.fromSq) {
            if (!tryMove(d.fromSq, dropSq)) {
              ui.selectedSq = -1;
              renderBoard();
            }
          } else {
            renderBoard();
          }
        } else if (d.wasAlreadySelected) {
          ui.selectedSq = -1;
          renderBoard();
        }
      }

      function renderDrillPanel() {
        const d = state.drill;
        const total = d.items.length;
        const doneCount = d.items.filter(it => it.status !== "pending").length;
        const cleanCount = d.items.filter(it => it.status === "clean").length;
        const fixedErrorsCount = d.items.filter(it =>
          (it.status === "clean" || it.status === "retry") && ERROR_CATS.has(state.moves[it.moveIndex].category)
        ).length;

        el("an-drillSidePills").querySelectorAll(".side-pill").forEach(b => {
          const v = b.dataset.drillSide === "both" ? "both" : parseInt(b.dataset.drillSide, 10);
          b.classList.toggle("active", v === d.sideFilter);
        });
        el("an-drillScopePills").querySelectorAll(".side-pill").forEach(b => {
          b.classList.toggle("active", b.dataset.drillScope === d.scopeFilter);
        });

        el("an-drillStatPos").textContent = total ? `${d.index + 1} / ${total}` : "0 / 0";
        el("an-drillStatClean").textContent = String(cleanCount);
        el("an-drillStatFixed").textContent = String(fixedErrorsCount);
        el("an-drillProgressFill").style.width = total ? `${Math.round((doneCount / total) * 100)}%` : "0%";

        const item = d.items[d.index];
        const ctxEl = el("an-drillContext");
        const drillAnBtn = el("an-drillBtnAnalyze");
        if (drillAnBtn) {
          drillAnBtn.disabled = !item || item.status === "pending" || d.viewingGameMove;
        }
        if (item) {
          const rec = state.moves[item.moveIndex];
          const num = Math.floor((rec.ply - 1) / 2) + 1;
          const pref = rec.side === WHITE ? `${num}. Białe` : `${num}... Czarne`;
          const isResolved = item.status !== "pending";
          const cat = CATEGORIES[rec.category] || CATEGORIES.good;
          const canInspectGameMove = isResolved && item.solvedMove && rec.move && moveKey(item.solvedMove) !== moveKey(rec.move);
          ctxEl.innerHTML = `
            <span style="font-family:var(--mono); font-weight:800; color:#fff;">${pref}</span>
            ${canInspectGameMove
              ? `<button type="button" class="drill-game-move-btn ${d.viewingGameMove ? "active" : ""}" data-toggle-game-move="1" title="Kliknij, aby zobaczyć na planszy ruch zagrany w partii">
                   <span>${d.viewingGameMove ? "↩ Wróć do rozwiązania" : "→ W partii:"}</span>
                   <strong style="font-family:var(--mono);">${SharedUtils.escapeHtml(rec.san)}</strong>
                   <span style="color:${cat.color};">(${cat.label})</span>
                 </button>`
              : (isResolved
                  ? `<span style="font-size:11.5px; color:#cfccc5;">W partii: <strong style="font-family:var(--mono);">${SharedUtils.escapeHtml(rec.san)}</strong> (<span style="color:${cat.color};">${cat.label}</span>)</span>`
                  : `<span style="font-size:11.5px; color:var(--text-muted);">Ruch z partii ukryty — zagraj najlepszy!</span>`
                )
            }
          `;
        } else {
          ctxEl.innerHTML = `<span style="color:var(--text-muted);">Brak ruchów do wyświetlenia.</span>`;
        }

        const fbBox = el("an-drillFeedbackBox");
        fbBox.className = "feedback-box";
        if (d.feedback.type === "error") fbBox.classList.add("fb-error");
        else if (d.feedback.type === "hint") fbBox.classList.add("fb-hint");
        else if (d.feedback.type === "success") fbBox.classList.add("fb-success");
        el("an-drillFeedbackText").textContent = d.feedback.text;

        const actBox = el("an-drillFeedbackActions");
        actBox.innerHTML = "";
        (d.feedback.actions || []).forEach(a => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = a.cls || "btn";
          btn.style.minHeight = "27px";
          btn.style.fontSize = "11.5px";
          btn.textContent = a.label;
          btn.addEventListener("click", a.fn);
          actBox.appendChild(btn);
        });
        const canSolve = !!item && item.status === "pending";
        el("an-drillHint").disabled = !canSolve || d.hintLevel >= 2;
        el("an-drillHint").textContent = (canSolve && d.hintLevel === 1) ? "💡 Pokaż strzałkę" : "💡 Podpowiedź";
        el("an-drillReveal").disabled = !canSolve;
        const drillAnBtn = el("an-drillBtnAnalyze");
        if (drillAnBtn) {
          drillAnBtn.disabled = !item || item.status === "pending" || d.viewingGameMove;
        }

        const varBox = el("an-drillVariantBox");
        if (item && item.status !== "pending" && item.variant && item.variant.moves.length > 0) {
          const v = item.variant;
          const rec = state.moves[item.moveIndex];
          varBox.classList.add("show");
          el("an-drillVarTitle").textContent = v.title;
          const curMv = (!d.viewingGameMove && v.step > 0) ? v.moves[v.step - 1] : null;
          const curCatKey = curMv ? (curMv.category || (v.step === 1 ? item.solvedCategory : null)) : null;
          const curCatTxt = curCatKey && CATEGORIES[curCatKey] ? ` • ${CATEGORIES[curCatKey].label}` : "";
          el("an-drillVarMeta").textContent = `Krok ${v.step}/${v.moves.length} • ${formatEval(v.evals[v.step] ?? 0, v.mates[v.step] ?? null)}${curCatTxt}`;

          const canSwitch = !!(rec && rec.bestMove && item.solvedMove && moveKey(rec.bestMove) !== moveKey(item.solvedMove));
          const swBtn = el("an-drillVarSwitch");
          swBtn.style.display = canSwitch ? "inline-flex" : "none";
          if (canSwitch) swBtn.textContent = v.isEngineBest ? "↩ Twój wariant" : `★ Linia #1 (${rec.bestSan})`;

          el("an-drillVarMoves").innerHTML = v.moves.map((m, idx) => {
            const active = !d.viewingGameMove && v.step === idx + 1 ? "active" : "";
            const catKey = m.category || (idx === 0 ? item.solvedCategory : null);
            const badgeHtml = catKey ? getBadgeHtml(catKey, false) : "";
            return `<button type="button" class="dv-chip ${active}" data-drill-var-step="${idx + 1}"><span>${SharedUtils.escapeHtml(m.label)}</span>${badgeHtml}</button>`;
          }).join("");

          el("an-drillVarStart").disabled = !d.viewingGameMove && v.step <= 0;
          el("an-drillVarPrev").disabled = !d.viewingGameMove && v.step <= 0;
          el("an-drillVarNext").disabled = !d.viewingGameMove && v.step >= v.moves.length;
          el("an-drillVarEnd").disabled = !d.viewingGameMove && v.step >= v.moves.length;
        } else {
          varBox.classList.remove("show");
        }

        // Podsumowanie po przejściu wszystkich ruchów
        const sumWrap = el("an-drillSummaryWrap");
        if (total > 0 && doneCount === total) {
          const pct = Math.round((cleanCount / total) * 100);
          const needRetry = d.items.filter(it => it.status === "retry" || it.status === "skipped");
          sumWrap.style.display = "block";
          sumWrap.innerHTML = `
            <div class="drill-summary-card">
              <div style="font-size:14px; font-weight:800; color:#fff;">🎉 Trening partii ukończony! (${pct}% bez błędu)</div>
              <div style="font-size:12px; color:#dfdcd5;">
                Przećwiczono ${total} ruchów • ${cleanCount} za 1. razem • ${fixedErrorsCount} poprawionych błędów z partii.
              </div>
              <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="btn btn-primary" id="an-drillRestartAll">↻ Powtórz całą partię</button>
                ${needRetry.length > 0 ? `<button type="button" class="btn btn-teal" id="an-drillRetryMissed">🎯 Powtórz tylko trudniejsze (${needRetry.length})</button>` : ""}
              </div>
            </div>
          `;
          el("an-drillRestartAll")?.addEventListener("click", () => startDrill(d.sideFilter, d.scopeFilter));
          el("an-drillRetryMissed")?.addEventListener("click", () => {
            state.drill.items = needRetry.map(it => ({
              moveIndex: it.moveIndex,
              status: "pending",
              attempts: 0,
              solvedPos: null,
              solvedMove: null,
              solvedSan: null,
              solvedEval: undefined,
              solvedMate: null,
              variant: null
            }));
            loadDrillItem(0);
          });
        } else {
          sumWrap.style.display = "none";
          sumWrap.innerHTML = "";
        }

        // Pasek kolejki ruchów
        el("an-drillQueueStrip").innerHTML = d.items.map((it, idx) => {
          const rec = state.moves[it.moveIndex];
          const num = Math.floor((rec.ply - 1) / 2) + 1;
          const label = rec.side === WHITE ? `${num}.` : `${num}…`;
          const statusCls = it.status === "clean" ? "solved-clean" : (it.status === "retry" ? "solved-retry" : (it.status === "skipped" ? "skipped" : ""));
          const curCls = idx === d.index ? "current" : "";
          const catColor = (CATEGORIES[rec.category] || CATEGORIES.good).color;
          const text = it.status === "pending" ? `${label}?` : `${label}${SharedUtils.escapeHtml(it.solvedSan)}`;
          return `<button type="button" class="dq-chip ${statusCls} ${curCls}" data-drill-jump="${idx}"><span class="dq-dot" style="background:${catColor};"></span>${text}</button>`;
        }).join("");
      }

      function bindEvents() {
        el("an-btnStart").addEventListener("click", () => {
          if (state.drill.active) { loadDrillItem(0); return; }
          stopAutoplay(); goToPly(0, false);
        });
        el("an-btnPrev").addEventListener("click", () => {
          if (state.drill.active) { loadDrillItem(state.drill.index - 1); return; }
          stopAutoplay(); goToPly((state.variant ? state.variant.step : state.currentPly) - 1, true);
        });
        el("an-btnNext").addEventListener("click", () => {
          if (state.drill.active) { loadDrillItem(state.drill.index + 1); return; }
          stopAutoplay(); goToPly((state.variant ? state.variant.step : state.currentPly) + 1, true);
        });
        el("an-btnEnd").addEventListener("click", () => {
          if (state.drill.active) { loadDrillItem(state.drill.items.length - 1); return; }
          stopAutoplay(); goToPly(state.variant ? state.variant.moves.length : state.moves.length, false);
        });
        el("an-btnPlay").addEventListener("click", toggleAutoplay);

        el("an-btnFlip").addEventListener("click", () => { state.flipped = !state.flipped; renderAll(); });
        el("an-btnArrow").addEventListener("click", () => {
          state.showArrow = !state.showArrow;
          el("an-btnArrow").classList.toggle("active", state.showArrow);
          renderBoard();
        });
        el("an-btnSound").addEventListener("click", () => {
          state.soundEnabled = !state.soundEnabled;
          el("an-btnSound").classList.toggle("active", state.soundEnabled);
        });
        el("an-btnCopyPgn").addEventListener("click", () => {
          if (!state.rawPgn) return;
          const ok = SharedUtils.copyTextToClipboard(state.rawPgn);
          SharedUtils.showToast(ok ? "Skopiowano zapis PGN!" : "Nie udało się skopiować PGN.");
        });

        el("an-btnOpenImport").addEventListener("click", openImportModal);
        el("an-btnResetGame").addEventListener("click", resetGame);
        el("an-btnCloseImport").addEventListener("click", closeImportModal);
        el("an-btnCancelImport").addEventListener("click", closeImportModal);
        el("an-btnStartImport").addEventListener("click", startImportAndAnalyze);
        el("an-btnClearPgn").addEventListener("click", () => { el("an-pgnInput").value = ""; syncPickerLabelsFromPgn(); });
        el("an-btnLoadSample").addEventListener("click", () => {
          el("an-pgnInput").value = SAMPLE_PGN;
          syncPickerLabelsFromPgn();
          SharedUtils.showToast("Wklejono Partię Operową (1858)!");
        });
        el("an-pgnInput").addEventListener("input", syncPickerLabelsFromPgn);
        el("an-btnPickWhite").addEventListener("click", () => setPickerSide(WHITE));
        el("an-btnPickBlack").addEventListener("click", () => setPickerSide(BLACK));

        el("an-btnRunEngine").addEventListener("click", runLiveEngine);
        el("an-btnEngineArrow").addEventListener("click", () => {
          state.showEngineArrow = !state.showEngineArrow;
          el("an-btnEngineArrow").classList.toggle("active", state.showEngineArrow);
          renderEvalBar();
          renderBoard();
        });

        el("an-btnExitVariant").addEventListener("click", exitVariant);
        el("an-btnDeepenVariant").addEventListener("click", deepenVariant);

        // Kliknięcie listy ruchów
        el("an-moveList").addEventListener("click", (e) => {
          const btn = e.target.closest("[data-ply], [data-var-step]");
          if (!btn) return;
          stopAutoplay();
          if (btn.dataset.varStep) goToPly(parseInt(btn.dataset.varStep, 10), true);
          else if (btn.dataset.ply) goToPly(parseInt(btn.dataset.ply, 10), true);
        });

        // Kliknięcie punktów zwrotnych
        el("an-turningPoints").addEventListener("click", (e) => {
          const chip = e.target.closest("[data-jump-ply]");
          if (!chip) return;
          stopAutoplay();
          state.variant = null;
          goToPly(parseInt(chip.dataset.jumpPly, 10), true);
        });

        // Kliknięcie wykresu oceny
        el("an-evalGraph").addEventListener("click", (e) => {
          if (state.moves.length === 0) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          stopAutoplay();
          state.variant = null;
          goToPly(Math.round(ratio * state.moves.length), true);
        });

        // Tryb Treningu Partii
        el("an-btnStartDrill").addEventListener("click", () => startDrill(state.userSide, "errors"));
        el("an-btnExitDrill").addEventListener("click", exitDrill);
        el("an-chessboard").addEventListener("pointerdown", onDrillPointerDown);
        el("an-chessboard").addEventListener("contextmenu", (e) => e.preventDefault());
        window.addEventListener("pointermove", onDrillPointerMove);
        window.addEventListener("pointerup", onDrillPointerUp);
        window.addEventListener("pointercancel", onDrillPointerUp);
        el("an-promoOverlay").addEventListener("click", (e) => {
          if (e.target === el("an-promoOverlay")) {
            el("an-promoOverlay").addEventListener("click", (e) => {
          if (e.target === el("an-promoOverlay")) {
            el("an-promoOverlay").classList.remove("open");
            state.drill.pendingPromo = null;
            state.reviewUi.pendingPromo = null;
          }
        });

        el("an-drillSidePills").addEventListener("click", (e) => {
          const btn = e.target.closest("[data-drill-side]");
          if (!btn) return;
          const sideVal = btn.dataset.drillSide === "both" ? "both" : parseInt(btn.dataset.drillSide, 10);
          startDrill(sideVal, state.drill.scopeFilter);
        });
        el("an-drillScopePills").addEventListener("click", (e) => {
          const btn = e.target.closest("[data-drill-scope]");
          if (!btn) return;
          startDrill(state.drill.sideFilter, btn.dataset.drillScope);
        });

        el("an-drillHint").addEventListener("click", giveDrillHint);
        el("an-drillReveal").addEventListener("click", revealDrillMove);
        el("an-drillVarStart").addEventListener("click", () => stepDrillVariant(0, false));
        el("an-drillVarPrev").addEventListener("click", () => {
          const v = state.drill.items[state.drill.index]?.variant;
          if (v) stepDrillVariant(v.step - 1, true);
        });
        el("an-drillVarNext").addEventListener("click", () => {
          const v = state.drill.items[state.drill.index]?.variant;
          if (v) stepDrillVariant(v.step + 1, true);
        });
        el("an-drillVarEnd").addEventListener("click", () => {
          const v = state.drill.items[state.drill.index]?.variant;
          if (v) stepDrillVariant(v.moves.length, false);
        });
        el("an-drillVarDeepen").addEventListener("click", deepenDrillVariant);
        el("an-drillVarSwitch").addEventListener("click", switchDrillVariantSource);
        el("an-drillVarMoves").addEventListener("click", (e) => {
          const chip = e.target.closest("[data-drill-var-step]");
          if (chip) stepDrillVariant(parseInt(chip.dataset.drillVarStep, 10), true);
        });
        el("an-drillQueueStrip").addEventListener("click", (e) => {
          const chip = e.target.closest("[data-drill-jump]");
          if (chip) loadDrillItem(parseInt(chip.dataset.drillJump, 10));
        });
        el("an-drillContext").addEventListener("click", (e) => {
          if (e.target.closest("[data-toggle-game-move]")) toggleDrillGameMove();
        });

        // Delegacja kliknięć w wykryte otwarcia (nagłówek, pasek, silnik)
        el("analysisView").addEventListener("click", (e) => {
          const btn = e.target.closest("[data-open-trainer]");
          if (btn) AppRouter.openInTrainer(btn.dataset.openTrainer, "train");
        });

        // Zamykanie modali kliknięciem w tło
        el("an-pgnModal").addEventListener("click", (e) => { if (e.target === el("an-pgnModal")) closeImportModal(); });
      }

      function handleKeydown(e) {
        if (el("an-pgnModal").classList.contains("open")) {
          if (e.key === "Escape") closeImportModal();
          return;
        }
        if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT") return;
        if (state.drill.active) {
          if (e.key === "Escape") {
            if (state.drill.pendingPromo) {
              el("an-promoOverlay").classList.remove("open");
              state.drill.pendingPromo = null;
            } else if (state.userDraw.marks.size > 0 || state.userDraw.arrows.size > 0) {
              clearUserDraw(false);
            } else {
              exitDrill();
            }
            return;
          }
          if (e.key === "ArrowLeft") { e.preventDefault(); loadDrillItem(state.drill.index - 1); return; }
          if (e.key === "ArrowRight") { e.preventDefault(); loadDrillItem(state.drill.index + 1); return; }
          if (e.key === "Home") { e.preventDefault(); loadDrillItem(0); return; }
          if (e.key === "End") { e.preventDefault(); loadDrillItem(state.drill.items.length - 1); return; }
          return;
        }
        if (e.key === "Escape") {
          if (state.reviewUi.pendingPromo) {
            el("an-promoOverlay").classList.remove("open");
            state.reviewUi.pendingPromo = null;
          } else if (state.userDraw.marks.size > 0 || state.userDraw.arrows.size > 0) {
            clearUserDraw(false);
          } else if (state.reviewUi.selectedSq !== -1) {
            state.reviewUi.selectedSq = -1;
            renderBoard();
          }
          return;
        }
        if (e.key === "ArrowLeft") { e.preventDefault(); stopAutoplay(); goToPly((state.variant ? state.variant.step : state.currentPly) - 1, true); }
        else if (e.key === "ArrowRight") { e.preventDefault(); stopAutoplay(); goToPly((state.variant ? state.variant.step : state.currentPly) + 1, true); }
        else if (e.key === "Home") { e.preventDefault(); stopAutoplay(); goToPly(0, false); }
        else if (e.key === "End") { e.preventDefault(); stopAutoplay(); goToPly(state.variant ? state.variant.moves.length : state.moves.length, false); }
        else if (e.key === " ") { e.preventDefault(); toggleAutoplay(); }
      }

      function restoreFromSavedCache(gameRecord, opts = {}) {
        if (!gameRecord || !gameRecord.pgn || !gameRecord.analysisCache) return false;
        let parsed;
        try {
          parsed = parsePgnText(gameRecord.pgn);
        } catch (_) {
          return false;
        }
        const restoredMoves = restoreMovesFromCache(parsed, gameRecord.analysisCache);
        if (!restoredMoves) return false;

        stopAutoplay();
        cancelDrillDrag();
        if (state.analyzing) {
          state.cancelToken++;
          state.analyzing = false;
          StockfishEngine.stop();
        }
        variantReqToken++;
        engineReqToken++;
        drillReqToken++;
        drillBusy = false;
        resetAsyncUiButtons();
        el("an-btnStartImport").disabled = false;
        el("an-importProgress").classList.remove("show");
        el("an-importError").classList.remove("show");

        const depth = typeof gameRecord.depth === "number"
          ? gameRecord.depth
          : (typeof gameRecord.analysisCache.depth === "number" ? gameRecord.analysisCache.depth : getMaxImportDepth());
        const targetSide = opts.userColor === "black"
          ? BLACK
          : (opts.userColor === "white"
              ? WHITE
              : (gameRecord.userSide === BLACK ? BLACK : WHITE));

        const wMoves = restoredMoves.filter(m => m.side === WHITE);
        const bMoves = restoredMoves.filter(m => m.side === BLACK);
        const accW = depth === 0 ? null : computeSideAccuracy(wMoves);
        const accB = depth === 0 ? null : computeSideAccuracy(bMoves);
        const eloW = accW !== null ? estimateElo(accW, wMoves) : null;
        const eloB = accB !== null ? estimateElo(accB, bMoves) : null;

        state.headers = parsed.headers;
        state.rawPgn = gameRecord.pgn;
        state.positions = parsed.positions;
        state.moves = restoredMoves;
        state.currentGameId = gameRecord.id;
        state.currentDepth = depth;
        state.currentPly = 0;
        state.variant = null;
        state.drill.active = false;
        state.drill.pendingPromo = null;
        el("an-promoOverlay").classList.remove("open");
        setPickerSide(targetSide);
        state.flipped = targetSide === BLACK;
        state.detectedOpening = OpeningBook.detectFromPositions(parsed.positions);
        state.accuracy = { white: accW, black: accB, eloWhite: eloW, eloBlack: eloB };

        el("an-pgnModal").classList.remove("open");
        clearLiveEngineDisplay();
        renderAll();
        AppRouter.refreshDashboards();
        const isMax = depth >= getMaxImportDepth();
        const depthTxt = depth === 0 ? "podgląd" : (isMax ? `maks. głęb. ${depth}` : `głęb. ${depth}`);
        SharedUtils.showToast(`Otwarto zapisaną analizę (${depthTxt}).`);
        return true;
      }

      function loadSavedGame(gameId, opts = {}) {
        const g = savedGames.find(x => x.id === gameId);
        if (!g) {
          SharedUtils.showToast("Nie znaleziono zapisanej partii.");
          return;
        }
        const targetSide = opts.userColor === "black"
          ? BLACK
          : (opts.userColor === "white"
              ? WHITE
              : (g.userSide === BLACK ? BLACK : WHITE));
        const savedDepth = typeof g.depth === "number" ? g.depth : 0;

        if (state.currentGameId === g.id && state.moves.length > 0 && state.currentDepth !== null && state.currentDepth >= savedDepth) {
          stopAutoplay();
          el("an-pgnModal").classList.remove("open");
          if (opts.userColor && state.userSide !== targetSide) {
            setPickerSide(targetSide);
            state.flipped = targetSide === BLACK;
            renderAll();
          }
          SharedUtils.showToast(`Ta partia jest już otwarta w Analizie (głęb. ${state.currentDepth}).`);
          return;
        }

        if (g.analysisCache && restoreFromSavedCache(g, opts)) {
          return;
        }

        stopAutoplay();
        if (state.analyzing) {
          state.cancelToken++;
          state.analyzing = false;
          StockfishEngine.stop();
        }
        el("an-importError").classList.remove("show");
        el("an-importProgress").classList.remove("show");
        el("an-btnStartImport").disabled = false;
        el("an-pgnInput").value = g.pgn || "";
        syncPickerLabelsFromPgn();
        setPickerSide(targetSide);
        el("an-importDepth").value = String(typeof g.depth === "number" ? g.depth : 3);
        el("an-importFlipBlack").checked = targetSide === BLACK;
        el("an-pgnModal").classList.add("open");
        startImportAndAnalyze({ existingGameId: g.id });
      }
      function deleteSavedGame(gameId) {
        const idx = savedGames.findIndex(x => x.id === gameId);
        if (idx === -1) return;
        savedGames.splice(idx, 1);
        if (state.currentGameId === gameId) state.currentGameId = null;
        persistGames();
        SharedUtils.showToast("Usunięto partię z historii.");
      }

      function getStatsData() {
        const eloValues = savedGames.map(g => g.eloUser).filter(v => typeof v === "number" && Number.isFinite(v));
        const accValues = savedGames.map(g => g.accuracyUser).filter(v => typeof v === "number" && Number.isFinite(v));
        const avgElo = eloValues.length ? Math.round(eloValues.reduce((a, b) => a + b, 0) / eloValues.length) : null;
        const avgAcc = accValues.length ? (accValues.reduce((a, b) => a + b, 0) / accValues.length) : null;
        let totalFixedErrors = 0;
        let totalErrorsAllGames = 0;
        for (const g of savedGames) {
          const fixedLen = Array.isArray(g.fixedErrorMoves) ? g.fixedErrorMoves.length : 0;
          totalFixedErrors += fixedLen;
          const denom = fixedLen > (g.totalErrorsUser || 0) ? (g.totalErrorsAll || fixedLen) : (g.totalErrorsUser || 0);
          totalErrorsAllGames += denom;
        }
        return {
          games: savedGames,
          gamesCount: savedGames.length,
          ratedGamesCount: eloValues.length,
          avgElo,
          avgAcc,
          totalFixedErrors,
          totalErrorsAllGames
        };
      }

      function exportState() {
        return { games: savedGames };
      }

      function importState(data) {
        if (data && Array.isArray(data.games)) {
          const seenKeys = new Set();
          savedGames = data.games.filter(g => {
            if (!g || typeof g.pgn !== "string" || !g.pgn.trim()) return false;
            const key = getSavedGameKey(g) || normalizePgnKey(g.pgn);
            if (seenKeys.has(key)) return false;
            seenKeys.add(key);
            return true;
          });
          persistGames();
        }
      }

      function getSummaryForHome() {
        if (state.moves.length > 0) {
          return {
            title: `${state.headers.White || "Białe"} – ${state.headers.Black || "Czarne"}`,
            opening: state.detectedOpening ? `${state.detectedOpening.line.eco} ${state.detectedOpening.line.name}` : `${state.moves.length} półruchów`,
            accText: state.accuracy.white !== null ? `B: ${state.accuracy.white.toFixed(0)}% / C: ${state.accuracy.black.toFixed(0)}%` : ""
          };
        }
        if (savedGames.length > 0) {
          const last = savedGames[0];
          return {
            title: `${last.white} – ${last.black}`,
            opening: last.openingName ? `${last.openingEco} ${last.openingName}` : `${last.movesCount || 0} półruchów`,
            accText: last.eloUser != null ? `~${last.eloUser} Elo` : ""
          };
        }
        return null;
      }

      function ensureAnalyzeButtonsMounted() {
        const runBtn = el("an-btnRunEngine");
        if (runBtn && !el("an-btnAutoAnalyze")) {
          const autoBtn = document.createElement("button");
          autoBtn.type = "button";
          autoBtn.id = "an-btnAutoAnalyze";
          autoBtn.className = "btn btn-toggle-blue";
          autoBtn.title = "Automatycznie analizuj i klasyfikuj każdy wykonany ruch";
          autoBtn.addEventListener("click", toggleAutoAnalyze);
          runBtn.insertAdjacentElement("afterend", autoBtn);
        }

        const varBox = el("an-drillVariantBox");
        if (varBox && !el("an-drillEngineBar")) {
          const bar = document.createElement("div");
          bar.id = "an-drillEngineBar";
          bar.className = "drill-engine-bar";
          bar.innerHTML = `
            <button type="button" class="btn btn-engine" id="an-drillBtnAnalyze" style="min-height:28px; font-size:11.5px;">🔍 Analizuj pozycję</button>
            <button type="button" class="btn btn-toggle-blue" id="an-drillBtnAuto" style="min-height:28px; font-size:11.5px;">⚡ Auto: OFF</button>
            <span id="an-drillEngineStatus" class="drill-engine-status"></span>
          `;
          varBox.insertAdjacentElement("beforebegin", bar);
          el("an-drillBtnAnalyze").addEventListener("click", runLiveEngine);
          el("an-drillBtnAuto").addEventListener("click", toggleAutoAnalyze);
        }
        updateAutoAnalyzeButtons();
      }

      function updateAutoAnalyzeButtons() {
        ["an-btnAutoAnalyze", "an-drillBtnAuto"].forEach(id => {
          const btn = el(id);
          if (!btn) return;
          btn.classList.toggle("active", state.autoAnalyze);
          btn.setAttribute("aria-pressed", String(state.autoAnalyze));
          btn.textContent = state.autoAnalyze ? "⚡ Auto: ON" : "⚡ Auto: OFF";
        });
      }

      function toggleAutoAnalyze() {
        state.autoAnalyze = !state.autoAnalyze;
        try { localStorage.setItem("chess_hub_auto_analyze_v1", state.autoAnalyze ? "1" : "0"); } catch (_) {}
        updateAutoAnalyzeButtons();
        if (state.autoAnalyze) maybeAutoAnalyze();
      }

      function maybeAutoAnalyze() {
        if (!state.autoAnalyze) return;
        if (state.drill.active) {
          const item = state.drill.items[state.drill.index];
          if (!item || item.status === "pending" || !item.solvedMove || state.drill.viewingGameMove) return;
          runLiveEngine();
          return;
        }
        if (state.variant && state.variant.step > 0) {
          runLiveEngine();
        }
      }

      function init() {
        bindEvents();
        ensureAnalyzeButtonsMounted();
        renderAll();
      }

return {
        init,
        openImportModal,
        stopAutoplay,
        handleKeydown,
        getSummaryForHome,
        getPgnMovesKey,
        getSavedGameStatus,
        loadSavedGame,
        deleteSavedGame,
        getStatsData,
        exportState,
        importState
      };
    })();
