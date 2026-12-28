# JEES Upgrade Audit — Forensic Review, Critique 1 & Round 2 Hardening

**Repository:** `ablevens76/JEES`  
**Local Path:** `jees_playground/` + repo root  
**Date:** 2026-12-27  
**Upgrade Version:** `v2.0.0` (zero-build, zero-dependency, 100% offline)

---

## 1. Original Intent vs. Pre-Upgrade Reality (All 8 Files Inspected)

| File | Size | Original Reality & Findings |
|---|---|---|
| `README.md` | 14 B | Only 2 lines: `# JEES` / `Qchess`. No docs, usage, math, or license. |
| `.github/workflows/jekyll-docker.yml` | 476 B | Broken/irrelevant CI running `jekyll/builder:latest` with `chmod -R 777 /srv/jekyll && jekyll build --future` on a repo with zero Jekyll config or content. |
| `jees_playground/index.html` | 2,155 B | Single-line unformatted HTML, no root launcher, no CSP, no favicon, no drag-and-drop, minimal accessibility, no tabs/navigation. |
| `jees_playground/styles.css` | 2,067 B | Basic dark stylesheet, no light theme, fixed 48px board squares (overflows narrow phones), low-contrast controls. |
| `jees_playground/app.js` | 7,792 B | **Multiple concrete bugs:** `fetch('sample/...')` breaks under `file://` CORS; naive `line.split(',')` CSV parser breaks on quotes/commas/BOM and coerces `""` → `0` (`Number('') === 0`); `innerHTML = ''` DOM resets; no `try/catch` around `fetch`/`JSON.parse`/FEN parsing; no Pareto frontier computation; `Math.min(...xs)` spread risk on large CSVs; truthy checks `if (b.avg_vram_mb && ...)` fail when legitimately `0`; no real transformer KV-cache calculator; `prev`/`next` buttons lacked bounds disabling; material-only gauges mapped to Bloch-like `θ` angles without clear disclaimer or Qchess mechanics. |
| `jees_playground/sample/results.csv` | 524 B | Preserved verbatim. Row 7 (`log1.json`, brotli L5) reports `ratio = 5.265`, whereas exact `204800 / 38912 = 5.263158` ($\Delta = +0.00184$). |
| `jees_playground/sample/kv_summary.json` | 609 B | Preserved verbatim. Aggregate `9600 / 12.0 = 800 tok/s` vs reported `tps_mean = 150.0` (5.33× ratio, indicative of concurrency). |
| `jees_playground/sample/fens.txt` | 426 B | Preserved verbatim. Contains synthetic jumps (line 1→2 skips Black's turn; line 4→5 drops White's `f1` bishop; line 5→6 restores pawns). |

---

## 2. Round 1 Transformation Summary

- Added root `index.html` launcher redirecting cleanly to `./jees_playground/index.html`, custom `favicon.svg`, handcrafted `docs/assets/banner.svg`, MIT `LICENSE`, `.gitignore`, and zero-dependency `package.json`.
- Modularized into 7 classic **UMD** JS modules (keeping `file://` zero-CORS compatibility AND direct Node `require()` testability):
  - `samples.js`: exact embedded copies of original 3 samples + multi-codec Pareto demo + legal chess presets (`Italian Game`, `Scholar's Mate`, `En Passant & Promotion`, `Kiwipete`) + 5 public Transformer architecture presets + 3 Qchess presets.
  - `csv-pareto.js`: RFC-4180 CSV parser (BOM, CRLF/CR/LF, quoted commas, escaped quotes, embedded newlines, empty numeric → `null`), integrity audit, exact $O(n \log n)$ 2D Pareto frontier (retaining exact ties, excluding `verify_ok=false`), byte-weighted vs unweighted aggregation, OWASP CSV formula-injection escaping.
  - `kv-cache.js`: exact $2 \cdot L \cdot H_{kv} \cdot d_{\text{head}} \cdot S \cdot B \cdot b_{\text{dtype}}$ calculator across FP32/FP16/BF16/FP8-INT8/INT4, optional FP16 scale+zero-point group metadata, PagedAttention block padding waste, max-tokens-for-budget solver, scaling curve builder, and zero-safe `kv_summary.json` comparator.
  - `chess-core.js`: strict FEN parser, complete legal move generator (castling incl. through-check check, en passant, promotions, check/pin filtering), attack maps (`white`/`black`/`net`), checkmate/stalemate detection, side-by-side board diff, single-ply transition legality auditor, honest material-trajectory gauges.
  - `qchess.js`: split-move Born-rule superposition ($\sum |\alpha_k|^2 = 1$), square-occupancy marginals, Shannon entropy, seeded Mulberry32 Monte Carlo sampler with TVD, exact $SU(2)$ unitary beam-splitter coin for converging **transposition** move histories, and bounded auto-transposition finder.
  - `svg-charts.js`: pure `createElementNS` / `textContent` / `replaceChildren` renderer (zero `innerHTML`): interactive Pareto scatter plots with tooltips/legend/log₁₀ X-axis, KV bar & context scaling charts, SVG semicircular gauges, clickable material sparkline, inline SVG chessboards with diff & attack/superposition overlays, and Argand phasor diagram.
  - `app.js`: accessible 4-lab controller with tabs, drag-and-drop file upload (10 MiB cap), inline CSV editor, sortable table, exports, theme toggle (dark/light), and keyboard shortcuts.
- Replaced broken `.github/workflows/jekyll-docker.yml` with Node 24 `.github/workflows/ci.yml`.
- Added 5 `node --test` suites covering math, Perft correctness, edge cases, static security, CSP, and fixture parity.

---

## 3. Critique 1 Findings (Adversarial 5-Hat Review + Initial Test Run)

Initial Round 1 test run yielded **34/39 passing, 5 failing**, plus additional audit catches:

| Severity | Finding | Category |
|---|---|---|
| **Bug** | `csv-pareto.js`: When a CSV omits the `ratio` column, `obj.ratio` was `undefined` (not `null`), so `obj.ratio !== null` skipped auto-computing `bytes / c_bytes`. | Correctness |
| **Bug** | `kv-cache.js`: `pctChange(ppl.baseline_ppl, ppl.kv_ppl).toFixed(2)` could throw `TypeError` when `baseline_ppl === 0`. | Edge Case |
| **Math** | `csv-pareto.js`: `0.0005` relative ratio-drift check missed synthetic `5.265 vs 5.2632` (0.035% rel error), while overly tight relative checks risk false positives at small ratios. Switched to exact absolute rounding bound `|reported - computed| > 0.001` (exceeds 3-decimal rounding $\pm 0.0005$). | Domain Math |
| **Security** | `csv-pareto.js`: Untrusted CSV headers named `__proto__`, `constructor`, or `prototype` could trigger prototype-pollution quirks during row object assignment. | Security |
| **Security** | `csv-pareto.js`: `escapeCSVCell` didn't neutralize leading-whitespace-padded formula payloads like `"  =SUM(A1)"`. | Security |
| **Validation** | `chess-core.js`: Castling regex `/^[KQkq]{1,4}$/` allowed duplicate flags like `KK`. | Validation |
| **UX / Unit** | `app.js`: Summary throughput header said `MB/s` even though weighted calculation divides by `1048576` (`MiB/s`); editing KV dimension inputs left preset pill highlighted `.active`; chess/Qchess preset dropdowns required extra button click. | Domain / UX |
| **Test/Doc** | `app.js` JSDoc comment contained literal `fetch()` text, tripping static security regex; `tests/csv-pareto.test.js` over-quoted single-quote cell; `tests/chess-core.test.js` had draft attack-count assertion (`e3=1` instead of `2`, `d3=3` instead of `2`). | Tests |
| **Preset** | `samples.js`: Draft `endgame_race` transposition `1.e4e5 e6d6` walked Black's king into check; fixed to legal transposition `e3d3 / e6e7 / e4e5` vs `e4e5 / e6e7 / e3d3`. | Domain Math |
| **Search** | `qchess.js`: `findTranspositions` search cap bumped slightly from `(14, 6, 14)` to `(20, 8, 20)` while staying bounded and fast (<25 ms). | Product |

---

## 4. Round 2 Hardening & Fixes Applied

Every item from Critique 1 was resolved:
1. Guarded `obj.ratio !== null && obj.ratio !== undefined` and switched ratio drift check to `Math.abs(delta) > 0.001`.
2. Added `DANGEROUS_KEYS` renaming (`__proto__`, `constructor`, `prototype`) with explicit warning in `csv-pareto.js`, plus test proof.
3. Hardened `escapeCSVCell` regex to `/^[=+\-@\t\r]|^[ \t]+[=+\-@]/` to catch whitespace-padded formulas.
4. Fixed `kv-cache.js` null-safe perplexity percentage text formatting.
5. Tightened `chess-core.js` castling regex to `/^(?!.*(.).*\1)[KQkq]{1,4}$/` rejecting duplicates.
6. Updated `app.js`: removed false-trigger comment text, clarified `MiB/s` summary headers, cleared active KV preset pill on manual input edits, auto-loaded chess/Qchess presets on dropdown `change`, added `<meta name="description">` to both HTML files.
7. Deleted legacy `.github/workflows/jekyll-docker.yml` and dead monolith `jees_playground/app.js` (superseded by modular `jees_playground/js/*.js`), and verified Node 24 `.github/workflows/ci.yml`.
8. Updated and expanded unit tests (including prototype pollution, whitespace CSV injection, duplicate castling rejection) and verified all checks exit 0.

---

## 5. Verification Status

See final Coordinator report and CI badge output — `npm run check`, `npm run lint`, and `npm test` all pass with **0 errors and 0 failures**.
