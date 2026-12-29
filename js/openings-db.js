    // =========================================================================
    // 3. WSPÓLNA BAZA OTWARĆ ECO – 100% LICHESS (CC0 / DOMENA PUBLICZNA)
    // =========================================================================
    function slugifyOpening(text) {
      return String(text || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 72) || "line";
    }

    function inferLichessCategory(name, moves) {
      if (/\b(trap|mate)\b/i.test(name)) return "Pułapki";
      const m0 = moves[0] || "";
      const m1 = moves[1] || "";
      if (m0 === "e4" && m1 === "e5") return "1. e4 e5";
      if (m0 === "e4") return "1. e4 inne";
      if (m0 === "d4" && m1 === "d5") return "1. d4 d5";
      if (m0 === "d4") return "1. d4 indyjskie";
      return "Skrzydłowe";
    }

    function inferLichessSide(name, variantPart) {
      const full = name || "";
      const varPart = variantPart || "";
      if (/countergambit|counterattack|benko|budapest|englund|latvian|elephant gambit|stafford|albin|marshall|schliemann|blumenfeld|blackburne/i.test(full)) {
        return BLACK;
      }
      if (/\b(defense|defence)\b/i.test(varPart)) {
        return BLACK;
      }
      if (/\b(attack|gambit|system)\b/i.test(varPart)) {
        return WHITE;
      }
      if (/\b(defense|defence)\b/i.test(full)) {
        return BLACK;
      }
      return WHITE;
    }

    function inferLichessDiff(plyCount) {
      if (plyCount <= 6) return 1;
      if (plyCount <= 10) return 2;
      return 3;
    }

    function buildLichessRawOpenings() {
      const src = (typeof window !== "undefined" && Array.isArray(window.LICHESS_OPENINGS_DATA))
        ? window.LICHESS_OPENINGS_DATA
        : (typeof LICHESS_OPENINGS_DATA !== "undefined" && Array.isArray(LICHESS_OPENINGS_DATA) ? LICHESS_OPENINGS_DATA : []);

      if (!src.length) {
        if (typeof console !== "undefined" && console.warn) {
          console.warn("[OpeningBook] Brak danych window.LICHESS_OPENINGS_DATA — wygeneruj js/openings-lichess-data.js.");
        }
        return [];
      }

      const rootCounts = new Map();
      for (let i = 0; i < src.length; i++) {
        const name = String(src[i][1] || "");
        const colonIdx = name.indexOf(":");
        const root = (colonIdx >= 0 ? name.slice(0, colonIdx) : name).trim();
        rootCounts.set(root, (rootCounts.get(root) || 0) + 1);
      }

      const usedIds = new Set();
      const result = [];

      for (let i = 0; i < src.length; i++) {
        const entry = src[i];
        if (!Array.isArray(entry) || entry.length < 3) continue;
        const eco = String(entry[0] || "").trim() || "A00";
        const name = String(entry[1] || "").trim();
        const rawMoves = String(entry[2] || "")
          .replace(/\d+\.+/g, " ")
          .trim()
          .split(/\s+/)
          .filter(Boolean);

        if (!name || rawMoves.length < 2) continue;

        const colonIdx = name.indexOf(":");
        const rootName = (colonIdx >= 0 ? name.slice(0, colonIdx) : name).trim();
        const afterColon = colonIdx >= 0 ? name.slice(colonIdx + 1).trim() : "";

        let groupName = rootName;
        let variantName = afterColon || "Linia główna";

        if (afterColon && (rootCounts.get(rootName) || 0) > 24) {
          const commaIdx = afterColon.indexOf(",");
          if (commaIdx > 0) {
            groupName = `${rootName}: ${afterColon.slice(0, commaIdx).trim()}`;
            variantName = afterColon.slice(commaIdx + 1).trim() || "Linia główna";
          } else {
            groupName = `${rootName} (główne)`;
            variantName = afterColon;
          }
        }

        const baseId = `lic-${eco.toLowerCase()}-${slugifyOpening(name)}`;
        let id = baseId;
        let suffix = 2;
        while (usedIds.has(id)) {
          id = `${baseId}-${suffix++}`;
        }
        usedIds.add(id);

        const groupId = `lic-grp-${slugifyOpening(groupName)}`;
        const category = inferLichessCategory(name, rawMoves);
        const side = inferLichessSide(name, afterColon);
        const diff = inferLichessDiff(rawMoves.length);
        const fullMoves = Math.ceil(rawMoves.length / 2);

        result.push({
          id,
          groupId,
          groupName,
          category,
          eco,
          side,
          diff,
          variantName,
          name,
          desc: `Teoria ECO ${eco} z otwartej bazy Lichess (CC0) — ${rawMoves.length} półruchów (${fullMoves} ruchów).`,
          moves: rawMoves
        });
      }

      return result;
    }

    const OpeningBook = (() => {
      let allLines = [];
      let idToLine = new Map();
      let groupToLines = new Map();
      let hashToLines = new Map();
      let treeNodes = new Map();

      function compileLine(raw, prefixCache, rootPos) {
        const hashes = [rootPos.hash];
        const moveObjs = [];
        const sans = [];

        let pos = null;
        let key = "";
        let startIdx = 0;

        for (let i = 0; i < raw.moves.length; i++) {
          const nextKey = key ? `${key} ${raw.moves[i]}` : raw.moves[i];
          const cached = prefixCache.get(nextKey);
          if (!cached) break;
          key = nextKey;
          moveObjs.push(cached.mv);
          sans.push(cached.san);
          hashes.push(cached.hash);
          pos = cached.pos;
          startIdx = i + 1;
        }

        pos = pos ? pos.clone() : rootPos.clone();

        for (let i = startIdx; i < raw.moves.length; i++) {
          const rawTok = raw.moves[i];
          const mv = parseSanFlexible(pos, rawTok);
          if (!mv) break;
          const san = pos.moveToSan(mv);
          moveObjs.push(mv);
          sans.push(san);
          pos.makeMove(mv);
          hashes.push(pos.hash);

          key = key ? `${key} ${rawTok}` : rawTok;
          if (i < 12 && !prefixCache.has(key)) {
            prefixCache.set(key, { mv, san, hash: pos.hash, pos: pos.clone() });
          }
        }

        return {
          ...raw,
          moves: sans,
          moveObjs,
          hashes,
          length: sans.length
        };
      }

      function rebuild() {
        const rootPos = new Position();
        const prefixCache = new Map();

        allLines = [];
        idToLine = new Map();
        groupToLines = new Map();
        hashToLines = new Map();
        treeNodes = new Map();

        const lichessRaw = buildLichessRawOpenings();
        for (const raw of lichessRaw) {
          const compiled = compileLine(raw, prefixCache, rootPos);
          if (compiled.length < 2) continue;
          allLines.push(compiled);
        }

        for (const line of allLines) {
          idToLine.set(line.id, line);

          if (line.groupId) {
            if (!groupToLines.has(line.groupId)) groupToLines.set(line.groupId, []);
            groupToLines.get(line.groupId).push(line);
          }

          for (let ply = 1; ply <= line.length; ply++) {
            const h = line.hashes[ply];
            if (!hashToLines.has(h)) hashToLines.set(h, []);
            hashToLines.get(h).push({ line, ply });
          }

          for (let ply = 0; ply < line.length; ply++) {
            const parentHash = line.hashes[ply];
            const san = line.moves[ply];
            const mv = line.moveObjs[ply];
            if (!treeNodes.has(parentHash)) treeNodes.set(parentHash, new Map());
            const childMap = treeNodes.get(parentHash);
            if (!childMap.has(san)) {
              childMap.set(san, { san, move: mv, lines: [] });
            }
            childMap.get(san).lines.push(line);
          }
        }

        for (const list of groupToLines.values()) {
          list.sort((a, b) =>
            (a.diff || 1) - (b.diff || 1) ||
            a.length - b.length ||
            a.name.localeCompare(b.name)
          );
        }

        for (const entries of hashToLines.values()) {
          entries.sort((a, b) => {
            if (b.ply !== a.ply) return b.ply - a.ply;
            const aExact = a.ply === a.line.length ? 1 : 0;
            const bExact = b.ply === b.line.length ? 1 : 0;
            if (bExact !== aExact) return bExact - aExact;
            return a.line.length - b.line.length;
          });
        }
      }

      function getAll() { return allLines; }
      function getById(id) { return idToLine.get(id) || null; }
      function getGroupVariants(groupId) {
        if (!groupId) return [];
        return (groupToLines.get(groupId) || []).slice();
      }
      function isBookHash(hash) { return hashToLines.has(hash); }

      function getMatchesAtHash(hash) {
        const entries = hashToLines.get(hash) || [];
        const seen = new Set();
        const result = [];
        for (const e of entries) {
          if (!seen.has(e.line.id)) {
            seen.add(e.line.id);
            result.push(e.line);
          }
        }
        return result;
      }

      function getContinuations(hash) {
        const childMap = treeNodes.get(hash);
        if (!childMap) return [];
        return Array.from(childMap.values()).sort((a, b) => b.lines.length - a.lines.length);
      }

      function detectFromPositions(positions, upToPly = null) {
        if (!positions || positions.length < 2) return null;
        const limit = Math.min(positions.length - 1, upToPly === null ? positions.length - 1 : upToPly);
        for (let ply = limit; ply >= 2; ply--) {
          const entries = hashToLines.get(positions[ply].hash);
          if (entries && entries.length > 0) {
            return { line: entries[0].line, matchedPly: ply, allMatches: entries.map(e => e.line) };
          }
        }
        return null;
      }

      rebuild();
      return { rebuild, getAll, getById, getGroupVariants, isBookHash, getMatchesAtHash, getContinuations, detectFromPositions };
    })();
