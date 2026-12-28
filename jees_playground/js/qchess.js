/**
 * Qchess — Pedagogical Quantum-Superposition Chess Probe.
 *
 * Mathematically rigorous toy model (ZERO pseudoscience!):
 *   1. Single-Ply Split-Move Superposition:
 *      State vector |ψ⟩ = Σ α_k |B_k⟩ over distinct orthogonal legal child board states.
 *      Enforces exact Born-rule normalization Σ |α_k|² = 1, computes marginal square
 *      occupancy probabilities, measurement Shannon entropy H = -Σ p_k log₂ p_k,
 *      and performs seeded projective measurement collapse (Mulberry32 PRNG).
 *
 *   2. SU(2) Transposition Path Interference:
 *      Finds / verifies two distinct legal move sequences (paths A & B) that converge
 *      on the exact same canonical board state |B*⟩. Applies an exact 2×2 unitary
 *      coin matrix U(θ, φ) ∈ SU(2) with U†U = I, demonstrating exact constructive /
 *      destructive interference with probability identically conserved to machine precision.
 */
(function (root, factory) {
  'use strict';
  const chess = (typeof module === 'object' && module.exports)
    ? require('./chess-core.js')
    : root.JEES_CHESS;
  const api = factory(chess);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.JEES_QCHESS = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (chess) {
  'use strict';

  // ---- Minimal Complex Arithmetic ----
  function c(re, im) {
    return { re: Number(re) || 0, im: Number(im) || 0 };
  }
  function cAdd(a, b) {
    return { re: a.re + b.re, im: a.im + b.im };
  }
  function cSub(a, b) {
    return { re: a.re - b.re, im: a.im - b.im };
  }
  function cMul(a, b) {
    return { re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re };
  }
  function cConj(a) {
    return { re: a.re, im: -a.im };
  }
  function cMagSq(a) {
    return a.re * a.re + a.im * a.im;
  }
  function cMag(a) {
    return Math.sqrt(cMagSq(a));
  }
  function cExpI(phi) {
    return { re: Math.cos(phi), im: Math.sin(phi) };
  }

  /**
   * Deterministic Mulberry32 PRNG returning floats in [0, 1).
   */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * Shannon / classical-basis measurement entropy in bits: H = -Σ p_k log₂(p_k).
   */
  function shannonEntropy(probs) {
    let h = 0;
    for (let i = 0; i < probs.length; i++) {
      const p = probs[i];
      if (p > 1e-15) {
        h -= p * Math.log2(p);
      }
    }
    return h;
  }

  /**
   * Build a normalized split-move superposition over legal moves from `fen`.
   * selectedBranches: array of { uci, weight, phaseDeg }
   *   `weight` is non-negative target Born weight (auto-normalized so Σ |α_k|² = 1).
   *   `phaseDeg` attaches e^(i·φ) relative phase to each orthogonal branch amplitude.
   */
  function buildSplitSuperposition(fen, selectedBranches) {
    const baseState = chess.parseFEN(fen);
    const legalMoves = chess.generateLegalMoves(baseState);
    const moveMap = new Map(legalMoves.map((m) => [m.uci, m]));

    if (!Array.isArray(selectedBranches) || selectedBranches.length === 0) {
      throw new Error('Select at least one legal move to build a superposition.');
    }

    const seen = new Set();
    const raw = [];
    for (const item of selectedBranches) {
      if (!item || typeof item.uci !== 'string') continue;
      const uci = item.uci.trim().toLowerCase();
      if (seen.has(uci)) continue;
      const move = moveMap.get(uci);
      if (!move) {
        throw new Error(`Move "${uci}" is not legal in the current position.`);
      }
      const w = Number(item.weight);
      if (!Number.isFinite(w) || w < 0) {
        throw new Error(`Branch weight for "${uci}" must be a non-negative finite number.`);
      }
      const phaseDeg = Number.isFinite(Number(item.phaseDeg)) ? Number(item.phaseDeg) : 0;
      seen.add(uci);
      raw.push({ move, weight: w, phaseDeg });
    }

    if (raw.length === 0) {
      throw new Error('No valid legal moves were provided.');
    }

    let totalWeight = raw.reduce((s, x) => s + x.weight, 0);
    if (totalWeight <= 0) {
      // Uniform fallback if user sets every slider to 0
      raw.forEach((x) => { x.weight = 1; });
      totalWeight = raw.length;
    }

    const branches = raw.map((x) => {
      const prob = x.weight / totalWeight;
      const r = Math.sqrt(prob);
      const rad = (x.phaseDeg * Math.PI) / 180;
      const amp = { re: r * Math.cos(rad), im: r * Math.sin(rad) };
      return {
        uci: x.move.uci,
        label: x.move.label,
        from: x.move.from,
        to: x.move.to,
        piece: x.move.piece,
        phaseDeg: x.phaseDeg,
        amplitude: amp,
        probability: cMagSq(amp),
        fen: x.move.nextState.fen,
        board: x.move.nextState.board
      };
    });

    const totalProbability = branches.reduce((s, b) => s + b.probability, 0);
    const probs = branches.map((b) => b.probability);
    const entropyBits = shannonEntropy(probs);
    const maxEntropyBits = Math.log2(branches.length);

    // Effective number of states (inverse participation ratio / perplexity = 2^H)
    const effectiveBranches = Math.pow(2, entropyBits);
    const ipr = probs.reduce((s, p) => s + p * p, 0);
    const participationRatio = ipr > 0 ? 1 / ipr : 0;

    // Marginal square occupancy & piece distribution across the superposition
    // For each square (r, c), map pieceChar (or 'empty') -> summed Born probability
    const squareDistributions = Array.from({ length: 8 }, () =>
      Array.from({ length: 8 }, () => ({}))
    );
    const movedTargets = new Map(); // sqAlg -> total probability of arriving via a split move

    for (const b of branches) {
      movedTargets.set(b.to, (movedTargets.get(b.to) || 0) + b.probability);
      for (let r = 0; r < 8; r++) {
        for (let cIdx = 0; cIdx < 8; cIdx++) {
          const p = b.board[r][cIdx] || 'empty';
          const bucket = squareDistributions[r][cIdx];
          bucket[p] = (bucket[p] || 0) + b.probability;
        }
      }
    }

    return {
      baseState,
      branches,
      totalProbability,
      normError: Math.abs(totalProbability - 1),
      entropyBits,
      maxEntropyBits,
      normalizedEntropy: maxEntropyBits > 0 ? entropyBits / maxEntropyBits : 0,
      effectiveBranches,
      participationRatio,
      squareDistributions,
      movedTargets
    };
  }

  /**
   * Perform a single projective measurement collapse into one branch according to Born probabilities.
   */
  function measureCollapse(superposition, rngFn) {
    const rng = typeof rngFn === 'function' ? rngFn : Math.random;
    const u = rng();
    let cumulative = 0;
    for (let i = 0; i < superposition.branches.length; i++) {
      cumulative += superposition.branches[i].probability;
      if (u <= cumulative) {
        return { index: i, branch: superposition.branches[i], draw: u };
      }
    }
    const last = superposition.branches.length - 1;
    return { index: last, branch: superposition.branches[last], draw: u };
  }

  /**
   * Run deterministic multi-shot Monte Carlo measurement sampling and compute
   * empirical probabilities + Total Variation Distance vs exact Born distribution.
   */
  function sampleMeasurements(superposition, shots, seed) {
    const n = Math.min(Math.max(Math.floor(Number(shots) || 1000), 1), 100000);
    const rng = mulberry32(Number.isFinite(Number(seed)) ? Math.floor(Number(seed)) : 42);
    const counts = new Array(superposition.branches.length).fill(0);

    for (let s = 0; s < n; s++) {
      const m = measureCollapse(superposition, rng);
      counts[m.index]++;
    }

    let tvd = 0;
    const results = superposition.branches.map((b, i) => {
      const empirical = counts[i] / n;
      tvd += Math.abs(empirical - b.probability);
      return {
        uci: b.uci,
        label: b.label,
        count: counts[i],
        expectedProb: b.probability,
        empiricalProb: empirical,
        absDiff: Math.abs(empirical - b.probability)
      };
    });
    tvd *= 0.5;

    return {
      shots: n,
      seed: Math.floor(Number(seed) || 42),
      totalCounts: counts.reduce((a, b) => a + b, 0),
      totalVariationDistance: tvd,
      results
    };
  }

  /**
   * Execute a legal UCI move sequence from `startFen`, returning { ok, state, moves, error }.
   */
  function traceLegalPath(startFen, uciList) {
    let state;
    try {
      state = chess.parseFEN(startFen);
    } catch (err) {
      return { ok: false, error: err.message, state: null, moves: [] };
    }
    const moves = [];
    for (const rawUci of uciList) {
      const uci = String(rawUci || '').trim().toLowerCase();
      const legal = chess.generateLegalMoves(state);
      const found = legal.find((m) => m.uci === uci);
      if (!found) {
        return {
          ok: false,
          error: `Illegal move "${uci}" after [${moves.map((m) => m.uci).join(' ')}]`,
          state: null,
          moves
        };
      }
      moves.push(found);
      state = found.nextState;
    }
    return { ok: true, state, moves, error: null };
  }

  /**
   * Exact SU(2) 2×2 unitary beam-splitter coin:
   *   U(θ, φ) = [[ cos θ,       -e^(iφ) sin θ ],
   *              [ e^(-iφ) sin θ, cos θ       ]]
   * Satisfies U†U = I and det(U) = 1 identically for all real (θ, φ).
   */
  function buildSU2(thetaRad, phiRad) {
    const ct = Math.cos(thetaRad);
    const st = Math.sin(thetaRad);
    const ePlus = cExpI(phiRad);
    const eMinus = cExpI(-phiRad);
    return [
      [c(ct, 0), c(-ePlus.re * st, -ePlus.im * st)],
      [c(eMinus.re * st, eMinus.im * st), c(ct, 0)]
    ];
  }

  /**
   * Verify unitarity error max_ij |(U†U - I)_ij| (should be < 1e-14).
   */
  function unitarityError(U) {
    const u00 = cAdd(cMul(cConj(U[0][0]), U[0][0]), cMul(cConj(U[1][0]), U[1][0]));
    const u01 = cAdd(cMul(cConj(U[0][0]), U[0][1]), cMul(cConj(U[1][0]), U[1][1]));
    const u10 = cAdd(cMul(cConj(U[0][1]), U[0][0]), cMul(cConj(U[1][1]), U[1][0]));
    const u11 = cAdd(cMul(cConj(U[0][1]), U[0][1]), cMul(cConj(U[1][1]), U[1][1]));
    return Math.max(
      cMag(cSub(u00, c(1, 0))),
      cMag(u01),
      cMag(u10),
      cMag(cSub(u11, c(1, 0)))
    );
  }

  /**
   * Apply SU(2) path-interference gate to two legal chess move paths converging
   * on the exact same canonical board state (transposition).
   *
   * Incoming path superposition: |ψ_in⟩ = cos(α)|path A⟩ + sin(α)|path B⟩
   * At θ = π/4 (50/50 beam splitter) and α = π/4 (balanced input):
   *   φ = 0°   → |out_+⟩ = 0.000 (destructive), |out_-⟩ = 1.000 (constructive)
   *   φ = 90°  → |out_+⟩ = 0.500, |out_-⟩ = 0.500 (no net fringe)
   *   φ = 180° → |out_+⟩ = 1.000 (constructive), |out_-⟩ = 0.000 (destructive)
   */
  function simulateTranspositionInterference(startFen, pathAUci, pathBUci, options) {
    const opts = options || {};
    const mixAngleDeg = Number.isFinite(Number(opts.mixAngleDeg)) ? Number(opts.mixAngleDeg) : 45;
    const phaseDeg = Number.isFinite(Number(opts.phaseDeg)) ? Number(opts.phaseDeg) : 0;
    const inputBiasDeg = Number.isFinite(Number(opts.inputBiasDeg)) ? Number(opts.inputBiasDeg) : 45;

    const traceA = traceLegalPath(startFen, pathAUci);
    const traceB = traceLegalPath(startFen, pathBUci);

    if (!traceA.ok || !traceB.ok) {
      return {
        valid: false,
        converges: false,
        error: !traceA.ok ? `Path A: ${traceA.error}` : `Path B: ${traceB.error}`,
        traceA,
        traceB
      };
    }

    const keyA = chess.positionKey(traceA.state);
    const keyB = chess.positionKey(traceB.state);
    const converges = keyA === keyB;
    const distinctHistories = pathAUci.join(' ') !== pathBUci.join(' ');

    const theta = (mixAngleDeg * Math.PI) / 180;
    const phi = (phaseDeg * Math.PI) / 180;
    const alpha = (inputBiasDeg * Math.PI) / 180;

    const inA = c(Math.cos(alpha), 0);
    const inB = c(Math.sin(alpha), 0);

    if (!converges) {
      return {
        valid: true,
        converges: false,
        distinctHistories,
        error: 'Terminal board states differ (|B_A⟩ ≠ |B_B⟩). Orthogonal states cannot interfere!',
        keyA,
        keyB,
        traceA,
        traceB,
        probA: cMagSq(inA),
        probB: cMagSq(inB),
        totalProbability: cMagSq(inA) + cMagSq(inB),
        unitarityErr: 0
      };
    }

    const U = buildSU2(theta, phi);
    const uErr = unitarityError(U);

    // Output mode amplitudes (symmetric/antisymmetric port basis on |B*⟩)
    const term00 = cMul(U[0][0], inA);
    const term01 = cMul(U[0][1], inB);
    const outPlus = cAdd(term00, term01);

    const term10 = cMul(U[1][0], inA);
    const term11 = cMul(U[1][1], inB);
    const outMinus = cAdd(term10, term11);

    const probPlus = cMagSq(outPlus);
    const probMinus = cMagSq(outMinus);
    const totalProbability = probPlus + probMinus;

    // Classical (incoherent) probability without cross-interference term
    const classicalPlus = cMagSq(term00) + cMagSq(term01);
    const interferenceDelta = probPlus - classicalPlus;

    return {
      valid: true,
      converges: true,
      distinctHistories,
      canonicalKey: keyA,
      targetFen: traceA.state.fen,
      traceA,
      traceB,
      mixAngleDeg,
      phaseDeg,
      inputBiasDeg,
      matrix: U,
      unitarityErr: uErr,
      inputAmplitudes: { inA, inB },
      outputComponents: {
        plus: [term00, term01],
        minus: [term10, term11]
      },
      outPlus,
      outMinus,
      probPlus,
      probMinus,
      classicalPlus,
      interferenceDelta,
      totalProbability,
      normError: Math.abs(totalProbability - 1)
    };
  }

  /**
   * Automatically find valid 3-ply transposition pairs (W1, B1, W2) vs (W2, B1, W1)
   * from any legal chess position. Bounded search guarantees instant responsiveness!
   */
  function findTranspositions(startFen, maxResults) {
    const cap = Number.isInteger(maxResults) && maxResults > 0 ? maxResults : 8;
    const base = chess.parseFEN(startFen);
    const white1 = chess.generateLegalMoves(base).slice(0, 20);
    const byKey = new Map();
    const pairs = [];

    for (const m1 of white1) {
      const black1 = chess.generateLegalMoves(m1.nextState).slice(0, 8);
      for (const b1 of black1) {
        const white2 = chess.generateLegalMoves(b1.nextState).slice(0, 20);
        for (const m2 of white2) {
          if (m2.uci === m1.uci) continue;
          const k = chess.positionKey(m2.nextState);
          const seq = [m1.uci, b1.uci, m2.uci];
          if (byKey.has(k)) {
            const prev = byKey.get(k);
            if (prev[0] !== seq[0] && prev[1] === seq[1]) {
              pairs.push({
                pathA: prev,
                pathB: seq,
                targetFen: m2.nextState.fen,
                key: k
              });
              if (pairs.length >= cap) return pairs;
            }
          } else {
            byKey.set(k, seq);
          }
        }
      }
    }
    return pairs;
  }

  return {
    c, cAdd, cSub, cMul, cConj, cMagSq, cMag, cExpI,
    mulberry32,
    shannonEntropy,
    buildSplitSuperposition,
    measureCollapse,
    sampleMeasurements,
    traceLegalPath,
    buildSU2,
    unitarityError,
    simulateTranspositionInterference,
    findTranspositions
  };
});
