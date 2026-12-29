'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const CHESS = require('../jees_playground/js/chess-core.js');
const SAMPLES = require('../jees_playground/js/samples.js');

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const KIWIPETE_FEN = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';

describe('FEN parser & validator', () => {
  it('parses valid FENs and rejects malformed rank/file/turn/ep inputs', () => {
    const st = CHESS.parseFEN(START_FEN);
    assert.equal(st.turn, 'w');
    assert.equal(st.castling, 'KQkq');
    assert.equal(st.whiteKings, 1);
    assert.equal(st.blackKings, 1);

    assert.throws(() => CHESS.parseFEN('8/8/8/8/8/8/8 w - - 0 1'), /8 ranks/);
    assert.throws(() => CHESS.parseFEN('9/8/8/8/8/8/8/8 w - - 0 1'), /Invalid piece/);
    assert.throws(() => CHESS.parseFEN('8/8/8/8/8/8/8/PPPPPPP w - - 0 1'), /expands to 7/);
    assert.throws(() => CHESS.parseFEN('8/8/8/8/8/8/8/8 x - - 0 1'), /side to move/);
    assert.throws(() => CHESS.parseFEN('8/8/8/8/8/8/8/8 w KK - 0 1'), /castling/);
    assert.throws(() => CHESS.parseFEN('8/8/8/8/8/8/8/8 w - e4 0 1'), /en passant/);
  });
});

describe('Legal move generator (Perft proof)', () => {
  it('matches exact known perft values for Start Position (d1=20, d2=400)', () => {
    assert.equal(CHESS.perft(START_FEN, 1), 20);
    assert.equal(CHESS.perft(START_FEN, 2), 400);
  });

  it('matches exact known perft values for Kiwipete (d1=48, d2=2039)', () => {
    assert.equal(CHESS.perft(KIWIPETE_FEN, 1), 48);
    assert.equal(CHESS.perft(KIWIPETE_FEN, 2), 2039);
  });

  it('handles en passant, promotions, pins, and Scholar mate accurately', () => {
    const ep = CHESS.generateLegalMoves('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1');
    assert.ok(ep.some((m) => m.uci === 'e5d6' && m.isEnPassant));

    const promo = CHESS.generateLegalMoves('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
    assert.equal(promo.filter((m) => m.promotion).length, 4); // Q, R, B, N

    const mateFen = 'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4';
    const status = CHESS.analyzePositionStatus(mateFen);
    assert.equal(status.isCheckmate, true);
    assert.equal(status.legalMoveCount, 0);
  });

  it('prevents castling through check', () => {
    // Black rook on f8 attacks f1, so White cannot castle kingside
    const fen = '4kr2/8/8/8/8/8/8/R3K2R w KQ - 0 1';
    const moves = CHESS.generateLegalMoves(fen);
    assert.ok(!moves.some((m) => m.isCastleKingSide), 'Cannot castle through check on f1');
    assert.ok(moves.some((m) => m.isCastleQueenSide), 'Queenside castling remains legal');
  });
});

describe('Board diff, transition auditor, attack maps & trajectory metrics', () => {
  it('flags synthetic illegal jumps in original sample/fens.txt', () => {
    const lines = SAMPLES.FENS_SAMPLE.split('\n');
    const diff01 = CHESS.diffBoards(lines[0], lines[1]);
    assert.equal(diff01.isSingleLegalStep, false); // 1.e4 e5 skips a ply
    const diff34 = CHESS.diffBoards(lines[3], lines[4]);
    assert.equal(diff34.isSingleLegalStep, false); // missing f1 bishop!
    assert.ok(diff34.changedSet.has('f1'));
  });

  it('verifies every ply in the Italian Game and Scholar mate presets is 100% legal', () => {
    for (const key of ['italian', 'scholars', 'enPassantPromo']) {
      const fens = SAMPLES.CHESS_PRESETS[key].fens.split('\n');
      for (let i = 1; i < fens.length; i++) {
        const d = CHESS.diffBoards(fens[i - 1], fens[i]);
        assert.equal(d.isSingleLegalStep, true, `${key} transition ${i - 1}->${i} must be legal`);
      }
    }
  });

  it('computes attack maps and trajectory metrics accurately', () => {
    const st = CHESS.parseFEN(START_FEN);
    const maps = CHESS.computeAttackMaps(st.board);
    // e3 (r=5, c=4) is attacked by White pawns d2 and f2
    assert.equal(maps.white[5][4], 2);
    // d3 (r=5, c=3) is attacked by White pawns c2 and e2 (Qd1 is blocked by d2)
    assert.equal(maps.white[5][3], 2);

    const traj = CHESS.computeTrajectoryMetrics(SAMPLES.CHESS_PRESETS.enPassantPromo.fens.split('\n'), 1.5, true);
    // White starts with two pawns (a7, e5) vs Black d5 => +1, after e.p. => +2, after king move => +2, after a8=Q => +10
    assert.deepEqual(traj.evals, [1, 2, 2, 10]);
    assert.deepEqual(traj.diffs, [1, 0, 8]);
    assert.ok(Math.abs(traj.tension - 3.0) < 1e-9);
    assert.ok(Math.abs(traj.collapse - (1 / 3)) < 1e-9);
  });
});
