'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const QCHESS = require('../jees_playground/js/qchess.js');
const SAMPLES = require('../jees_playground/js/samples.js');

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('Qchess split-move superposition', () => {
  it('strictly conserves total Born probability Σ|α_k|² = 1 across arbitrary weights and phases', () => {
    const sup = QCHESS.buildSplitSuperposition(START_FEN, [
      { uci: 'e2e4', weight: 3, phaseDeg: 0 },
      { uci: 'd2d4', weight: 2, phaseDeg: 90 },
      { uci: 'g1f3', weight: 5, phaseDeg: 215 }
    ]);
    assert.ok(Math.abs(sup.totalProbability - 1.0) < 1e-12);
    assert.ok(Math.abs(sup.branches[0].probability - 0.3) < 1e-12);
    assert.ok(Math.abs(sup.branches[1].probability - 0.2) < 1e-12);
    assert.ok(Math.abs(sup.branches[2].probability - 0.5) < 1e-12);
    assert.ok(sup.entropyBits > 0 && sup.entropyBits <= Math.log2(3) + 1e-12);
  });

  it('achieves maximal entropy H = log₂(N) for uniform split and H = 0 for single state', () => {
    const uniform4 = QCHESS.buildSplitSuperposition(START_FEN, [
      { uci: 'e2e4', weight: 1, phaseDeg: 0 },
      { uci: 'd2d4', weight: 1, phaseDeg: 0 },
      { uci: 'g1f3', weight: 1, phaseDeg: 0 },
      { uci: 'c2c4', weight: 1, phaseDeg: 0 }
    ]);
    assert.ok(Math.abs(uniform4.entropyBits - 2.0) < 1e-12);
    assert.ok(Math.abs(uniform4.effectiveBranches - 4.0) < 1e-12);

    const single = QCHESS.buildSplitSuperposition(START_FEN, [{ uci: 'e2e4', weight: 1, phaseDeg: 0 }]);
    assert.equal(single.entropyBits, 0);
  });

  it('rejects illegal moves cleanly and falls back uniformly if all weights are 0', () => {
    assert.throws(
      () => QCHESS.buildSplitSuperposition(START_FEN, [{ uci: 'e2e5', weight: 1, phaseDeg: 0 }]),
      /not legal/
    );
    const zeroFallback = QCHESS.buildSplitSuperposition(START_FEN, [
      { uci: 'e2e4', weight: 0, phaseDeg: 0 },
      { uci: 'd2d4', weight: 0, phaseDeg: 0 }
    ]);
    assert.ok(Math.abs(zeroFallback.branches[0].probability - 0.5) < 1e-12);
    assert.ok(Math.abs(zeroFallback.totalProbability - 1.0) < 1e-12);
  });

  it('produces reproducible seeded multi-shot measurements converging to Born rule', () => {
    const sup = QCHESS.buildSplitSuperposition(START_FEN, [
      { uci: 'e2e4', weight: 7, phaseDeg: 0 },
      { uci: 'd2d4', weight: 3, phaseDeg: 0 }
    ]);
    const run1 = QCHESS.sampleMeasurements(sup, 5000, 2037);
    const run2 = QCHESS.sampleMeasurements(sup, 5000, 2037);
    assert.deepEqual(run1, run2);
    assert.equal(run1.totalCounts, 5000);
    assert.ok(run1.totalVariationDistance < 0.03);
  });
});

describe('Qchess SU(2) transposition interference', () => {
  it('verifies every preset transposition pair is 100% legal and truly converges', () => {
    for (const preset of SAMPLES.QCHESS_PRESETS) {
      const res = QCHESS.simulateTranspositionInterference(
        preset.fen,
        preset.interference.pathA,
        preset.interference.pathB,
        { mixAngleDeg: 45, phaseDeg: 0 }
      );
      assert.equal(res.valid, true, `${preset.id} must be valid: ${res.error}`);
      assert.equal(res.converges, true, `${preset.id} must converge: ${res.error}`);
      assert.ok(res.unitarityErr < 1e-14);
      assert.ok(Math.abs(res.totalProbability - 1.0) < 1e-12);
    }
  });

  it('exhibits exact constructive/destructive interference fringes while conserving probability', () => {
    const a = ['e2e3', 'd7d5', 'g1f3'];
    const b = ['g1f3', 'd7d5', 'e2e3'];

    const phi0 = QCHESS.simulateTranspositionInterference(START_FEN, a, b, { mixAngleDeg: 45, phaseDeg: 0 });
    assert.ok(phi0.probPlus < 1e-12, 'φ=0° should destructively cancel |out_+⟩');
    assert.ok(Math.abs(phi0.probMinus - 1.0) < 1e-12);

    const phi90 = QCHESS.simulateTranspositionInterference(START_FEN, a, b, { mixAngleDeg: 45, phaseDeg: 90 });
    assert.ok(Math.abs(phi90.probPlus - 0.5) < 1e-12);
    assert.ok(Math.abs(phi90.probMinus - 0.5) < 1e-12);

    const phi180 = QCHESS.simulateTranspositionInterference(START_FEN, a, b, { mixAngleDeg: 45, phaseDeg: 180 });
    assert.ok(Math.abs(phi180.probPlus - 1.0) < 1e-12, 'φ=180° should constructively amplify |out_+⟩');
    assert.ok(phi180.probMinus < 1e-12);

    // Sweep arbitrary angles and confirm U†U=I and P_+ + P_- === 1
    for (let deg = 0; deg <= 360; deg += 30) {
      const r = QCHESS.simulateTranspositionInterference(START_FEN, a, b, { mixAngleDeg: 37, phaseDeg: deg });
      assert.ok(r.unitarityErr < 1e-14);
      assert.ok(Math.abs(r.totalProbability - 1.0) < 1e-12);
    }
  });

  it('refuses interference when terminal board states are orthogonal', () => {
    const res = QCHESS.simulateTranspositionInterference(
      START_FEN,
      ['e2e4', 'e7e5', 'g1f3'],
      ['d2d4', 'd7d5', 'c2c4'],
      { mixAngleDeg: 45, phaseDeg: 0 }
    );
    assert.equal(res.valid, true);
    assert.equal(res.converges, false);
  });

  it('auto-discovers legal 3-ply transposition pairs from the starting position', () => {
    const found = QCHESS.findTranspositions(START_FEN, 4);
    assert.ok(found.length >= 1);
    const check = QCHESS.simulateTranspositionInterference(START_FEN, found[0].pathA, found[0].pathB);
    assert.equal(check.converges, true);
  });
});
