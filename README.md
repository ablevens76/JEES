<div align="center">
  <img src="./docs/assets/banner.svg" alt="JEES Qchess — Multi-Modal Experiment Playground" width="100%"/>
</div>

<div align="center">

[![CI](https://img.shields.io/badge/CI-Node%2024%20%7C%20node%3Atest-10b981?style=flat-square)](./.github/workflows/ci.yml)
[![Zero Build](https://img.shields.io/badge/Build-Zero--Build%20HTML%2FCSS%2FJS-22d3ee?style=flat-square)](./jees_playground/index.html)
[![Offline](https://img.shields.io/badge/Mode-100%25%20Offline%20%7C%20Zero%20API%20Keys-a78bfa?style=flat-square)](#quickstart)
[![License: MIT](https://img.shields.io/badge/License-MIT-f59e0b?style=flat-square)](./LICENSE)

</div>

**JEES Qchess** is a zero-build, zero-dependency, **100% offline** browser workbench combining four rigorous engineering and scientific sandboxes in a single instant-open app — working directly from `file://` double-click or any static server with **zero paid API keys, zero CDNs, and zero network requests**.

---

## What's Inside (4 Interactive Labs)

| Lab | What It Computes | Key Engineering & Math |
|---|---|---|
| **1. Compression Pareto Lab** | RFC-4180 CSV benchmark parser, data integrity audit, interactive SVG scatter plots & safe export | Exact $O(n \log n)$ 2D skyline (ratio vs compress & decompress speed), byte-weighted ratio $\frac{\sum \text{bytes}}{\sum c\_\text{bytes}}$ vs unweighted mean, log₁₀ X-axis, OWASP CSV formula-injection neutralization, `__proto__` header defense |
| **2. KV-Cache Footprint Analyzer** | Exact Transformer KV-cache VRAM calculator + `kv_summary.json` benchmark comparator | $2 \cdot L \cdot H_{kv} \cdot d_{\text{head}} \cdot S \cdot B \cdot b_{\text{dtype}}$ across FP32 / FP16 / BF16 / FP8-INT8 / INT4, optional FP16 scale+zero-point metadata ($4\text{ B}/\text{group}$), PagedAttention block padding waste, max-tokens-for-budget solver, MHA/GQA/MQA reduction factor |
| **3. Chess Diff & Material Lab** | Side-by-side FEN board diff comparator, attack heatmaps & material-trajectory stability gauges | Strict FEN validator, full legal move generator verified via **Perft** (Start $d_2 = 400$, Kiwipete $d_2 = 2{,}039$), castling/en passant/promotion support, single-ply legality transition auditor, W/B/Net attack heatmaps, clickable material sparkline |
| **4. Qchess Superposition Probe** | Pedagogical split-move superposition & SU(2) transposition interference sandbox | Normalized amplitudes $|\psi\rangle = \sum \alpha_k |B_k\rangle$ with $\sum|\alpha_k|^2 \equiv 1$, square-occupancy marginals, Shannon measurement entropy $H = -\sum p_k \log_2 p_k$, seeded Mulberry32 Monte Carlo sampling, exact unitary $U(\theta,\phi) \in SU(2)$ transposition path interference + Argand phasor diagram |

---

## Architecture

```mermaid
flowchart LR
    subgraph Entry["Zero-Build Browser Entry (file:// or HTTP)"]
        Root["index.html<br/>(Instant Launcher)"] --> Play["jees_playground/index.html<br/>(CSP-locked, 4 Tabs)"]
    end

    subgraph Core["Universal UMD Modules (Browser + Node.js)"]
        Samples["samples.js<br/>Embedded Fixtures & Presets"]
        Csv["csv-pareto.js<br/>RFC-4180 + Pareto Skyline"]
        Kv["kv-cache.js<br/>KV Sizing + JSON Comparator"]
        Chess["chess-core.js<br/>FEN + Legal Moves + Diff"]
        Qchess["qchess.js<br/>Born Rule + SU(2) Interference"]
        Charts["svg-charts.js<br/>Pure DOM/SVG Renderer"]
    end

    subgraph UI["Controller & Tests"]
        App["app.js<br/>Tabs, DnD, Export, Shortcuts"]
        Tests["tests/*.test.js<br/>Node 24 node --test Suite"]
    end

    Play --> Samples & Csv & Kv & Chess & Qchess & Charts & App
    App --> Csv & Kv & Chess & Qchess & Charts & Samples
    Qchess --> Chess
    Charts --> Chess
    Tests --> Csv & Kv & Chess & Qchess & Samples
```

> **Why classic UMD `<script>` tags instead of ES modules?**  
> Chromium, Edge, and Firefox block `<script type="module">` under `file://` due to CORS. Using classic UMD scripts guarantees JEES opens immediately on double-click while staying 100% testable via `require()` in `node --test`.

---

## Quickstart

### Option A — Instant Open (Zero Install)
Double-click [`index.html`](./index.html) or [`jees_playground/index.html`](./jees_playground/index.html) in any modern browser. All sample datasets are embedded locally so every button works offline immediately.

### Option B — Local Static Server (Optional)
```powershell
npx --yes serve .
```

### Run Automated Verification (Node.js ≥ 20, CI uses Node 24)
```powershell
npm run check   # Syntax check all 7 JS modules
npm run lint    # Syntax check + static security, CSP & sample-parity tests
npm test        # Full unit test suite (math, Perft, Pareto, KV, SU(2), security)
```

Keyboard shortcuts inside the playground: `1`–`4` switch labs, `←`/`→` step chess positions, `T` toggles Dark/Light theme.

---

## Scientific Honesty & Exact Math Notes

1. **Compression Ratio Integrity & Simpson's Paradox**
   - Unweighted averages of per-file ratios distort true storage savings when files vary in size; Lab 1 surfaces **byte-weighted ratio** ($\sum \text{bytes} / \sum c\_\text{bytes}$) alongside the unweighted mean.
   - Row 7 of the original synthetic `jees_playground/sample/results.csv` reports `ratio = 5.265` while `204800 / 38912 = 5.2632` ($\Delta = +0.0018 > 0.001$). Our integrity auditor flags this transparently without altering the original fixture.
   - Throughput in `results.csv` is rounded/synthetic (`MB/s` vs `MiB/s`); summary recomputed throughput is explicitly labeled `MiB/s (2²⁰)`.

2. **KV-Cache Sizing vs Real Serving Overhead**
   - Base formula: $\text{bytes} = 2 \cdot L \cdot H_{kv} \cdot d_{\text{head}} \cdot S \cdot B \cdot b_{\text{dtype}}$.
   - Quantized INT4/FP8 KV caches optionally add asymmetric FP16 scale + zero-point metadata (`4 B / groupSize`, e.g., $+6.25\%$ above raw $0.5\text{ B}$ at group size `128`). Real kernels also allocate workspace buffers, activations, and model weights.
   - On `sample/kv_summary.json`, aggregate throughput (`9600 tok / 12.0 s = 800 tok/s`) exceeds reported `tps_mean = 150 tok/s` by $5.33\times$, flagged automatically as consistent with batched concurrency.

3. **Chess Material Trajectory ≠ Stockfish Evaluation**
   - The original JEES gauges (`Tension`, `Coherence`, `Collapse`, plus phase mapping $\theta = [\text{Tension}_{norm}, \text{Coherence}, \text{Collapse}] \cdot \pi$) operate strictly on **material balance deltas** $\Delta M_i = M_i - M_{i-1}$, *not* engine positional centipawns.
   - The original `sample/fens.txt` contains synthetic jumps (e.g., skipping Black's reply on line 2 and dropping White's `f1` bishop on line 5). Our Transition Auditor catches them live; clean legal presets (`Italian Game`, `Scholar's Mate`, `En Passant & Promotion`, `Kiwipete`) are built in.

4. **Qchess: Pedagogy, Not Pseudoscience**
   - Classical chess is classical. Qchess models **single-ply split moves** as orthogonal states $|\psi\rangle = \sum \alpha_k |B_k\rangle$ with exact Born-rule normalization ($\sum |\alpha_k|^2 = 1$).
   - Interference is **only** evaluated when two distinct legal move orders (transpositions) reach the exact same canonical board state $|B^*\rangle$. Evolving via
     $$U(\theta, \phi) = \begin{pmatrix}\cos\theta & -e^{i\phi}\sin\theta \\ e^{-i\phi}\sin\theta & \cos\theta\end{pmatrix} \in SU(2)$$
     guarantees $U^\dagger U = I$ and exact probability conservation $P_+ + P_- \equiv 1$ to IEEE-754 double precision (`< 1e-14` error).

---

## Hidden High-Leverage Uses

- **Codec Selection Gate in CI:** Drop your real compression benchmark CSV to spot dominated codecs, catch corrupted `verify_ok=false` runs, verify reported ratios match `bytes/c_bytes`, and export an OWASP-safe Pareto JSON artifact.
- **LLM Hardware Budgeting Before Provisioning GPUs:** Plug in custom `L / H_kv / d_head / batch` dimensions plus PagedAttention `blockSize` to find the exact max context length fitting in 16 GB, 24 GB, or 80 GB VRAM under FP16 vs FP8 vs INT4.
- **PGN/FEN Dataset QA:** Paste generated FEN sequences from synthetic RL pipelines to immediately flag impossible jumps, disappearing pieces, duplicate castling flags, or illegal board states.
- **Classroom / Workshop Quantum-Walk Visuals:** Use Qchess's Argand phasor diagram and transposition auto-finder to visually demonstrate why orthogonal states cannot interfere while converging paths exhibit exact constructive/destructive fringes.

---

## Security & Quality Posture

- Strict Content-Security-Policy (`script-src 'self'`, no inline scripts/handlers in `jees_playground/index.html`).
- **Zero** `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function`, or `fetch()` calls anywhere in playground JS (enforced automatically by `tests/security-static.test.js`).
- OWASP CSV formula-injection neutralization (including whitespace-padded formula prefixes) on export.
- Prototype-pollution defense (`__proto__`, `constructor`, `prototype` header renaming) and 10 MiB / 100k-row CSV safety caps.

---

## Upgrade Audit & History

See [`docs/UPGRADE_AUDIT.md`](./docs/UPGRADE_AUDIT.md) for the complete forensic comparison of the original 8-file repository vs the hardened v2.0 workbench (Round 1 → Critique 1 → Round 2).

---

## Credits & License

- **Author:** Aaron Blevens ([`ablevens76`](https://github.com/ablevens76))
- **Upgraded with:** Google Antigravity
- **License:** [MIT](./LICENSE)
