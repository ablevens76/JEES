/**
 * JEES Embedded Sample Datasets & Presets
 * Loaded directly from JS constants so the playground works 100% offline,
 * including straight from file:// without CORS fetch errors.
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.JEES_SAMPLES = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Exact copy of jees_playground/sample/results.csv
  const RESULTS_CSV = [
    'file,bytes,sha256,codec,level,threads,c_bytes,ratio,c_time_s,c_mbps,d_time_s,d_mbps,verify_ok',
    'img1.png,24576,deadbeef,zstd,3,0,8192,3.000,0.010,2.3,0.006,3.9,True',
    'txt1.txt,102400,deadbeee,zstd,3,0,20480,5.000,0.030,3.1,0.012,8.1,True',
    'log1.json,204800,deadbeed,zstd,3,0,40960,5.000,0.050,3.9,0.020,9.8,True',
    'img1.png,24576,deadbeef,brotli,5,0,7680,3.200,0.020,1.1,0.008,2.9,True',
    'txt1.txt,102400,deadbeee,brotli,5,0,18432,5.556,0.040,2.3,0.014,7.0,True',
    'log1.json,204800,deadbeed,brotli,5,0,38912,5.265,0.060,3.3,0.022,9.1,True'
  ].join('\n');

  // Expanded illustrative multi-codec Pareto demo (clearly marked synthetic)
  const PARETO_DEMO_CSV = [
    'file,bytes,sha256,codec,level,threads,c_bytes,ratio,c_time_s,c_mbps,d_time_s,d_mbps,verify_ok',
    'corpus.bin,1048576,a1b2c3d4,lz4,1,1,466033,2.250,0.0014,714.3,0.0004,2500.0,True',
    'corpus.bin,1048576,a1b2c3d4,lz4,9,1,395689,2.650,0.0185,54.1,0.0004,2500.0,True',
    'corpus.bin,1048576,a1b2c3d4,zstd,1,1,338250,3.100,0.0029,344.8,0.0009,1111.1,True',
    'corpus.bin,1048576,a1b2c3d4,zstd,3,1,291271,3.600,0.0052,192.3,0.0009,1111.1,True',
    'corpus.bin,1048576,a1b2c3d4,zstd,9,1,255750,4.100,0.0240,41.7,0.0010,1000.0,True',
    'corpus.bin,1048576,a1b2c3d4,zstd,19,1,223101,4.700,0.1650,6.1,0.0011,909.1,True',
    'corpus.bin,1048576,a1b2c3d4,gzip,6,1,317750,3.300,0.0280,35.7,0.0038,263.2,True',
    'corpus.bin,1048576,a1b2c3d4,brotli,5,1,268866,3.900,0.0210,47.6,0.0031,322.6,True',
    'corpus.bin,1048576,a1b2c3d4,brotli,11,1,209715,5.000,0.8200,1.2,0.0029,344.8,True',
    'corpus.bin,1048576,a1b2c3d4,xz,6,1,197845,5.300,0.5400,1.9,0.0145,69.0,True',
    'corpus.bin,1048576,a1b2c3d4,badcodec,2,1,150000,6.991,0.0100,100.0,0.0050,200.0,False'
  ].join('\n');

  // Exact copy of jees_playground/sample/kv_summary.json
  const KV_SUMMARY_JSON = {
    baseline: {
      endpoint: 'baseline',
      requests: 60,
      elapsed_s: 12.0,
      tps_mean: 150.0,
      tps_p95: 210.0,
      lat_p50_s: 0.38,
      lat_p95_s: 0.8,
      avg_vram_mb: 18000.0,
      peak_vram_mb: 19500.0,
      total_completion_tokens: 9600
    },
    kv: {
      endpoint: 'kv',
      requests: 60,
      elapsed_s: 10.0,
      tps_mean: 190.0,
      tps_p95: 250.0,
      lat_p50_s: 0.32,
      lat_p95_s: 0.65,
      avg_vram_mb: 15200.0,
      peak_vram_mb: 17000.0,
      total_completion_tokens: 9600
    },
    perplexity: {
      baseline_ppl: 18.5,
      kv_ppl: 18.6
    }
  };

  // Exact copy of jees_playground/sample/fens.txt
  const FENS_SAMPLE = [
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
    'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2',
    'rnbqkbnr/pppp1ppp/8/8/4p3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3',
    'rnbqkbnr/pppp1ppp/8/8/4p3/5N2/PPPP1PPP/RNBQK2R w KQkq - 1 3',
    'rnbqkbnr/ppp2ppp/3p4/4p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4',
    'rnbqkbnr/ppp2ppp/3p4/4P3/8/5N2/PPPP1PPP/RNBQK2R b KQkq - 0 4'
  ].join('\n');

  const CHESS_PRESETS = {
    original: {
      id: 'original',
      label: 'Original Sample (fens.txt — includes synthetic jumps)',
      description: 'Exact sample bundled with the original repo; the Transition Auditor flags illegal jumps and the missing f1 bishop.',
      fens: FENS_SAMPLE
    },
    italian: {
      id: 'italian',
      label: 'Italian Game (legal 10-ply + castling)',
      description: 'Clean legal sequence: 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.c3 Nf6 5.O-O O-O',
      fens: [
        'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1',
        'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2',
        'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2',
        'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
        'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3',
        'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
        'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/2P2N2/PP1P1PPP/RNBQK2R b KQkq - 0 4',
        'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2P2N2/PP1P1PPP/RNBQK2R w KQkq - 1 5',
        'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2P2N2/PP1P1PPP/RNBQ1RK1 b kq - 2 5',
        'r1bq1rk1/pppp1ppp/2n2n2/2b1p3/2B1P3/2P2N2/PP1P1PPP/RNBQ1RK1 w - - 3 6'
      ].join('\n')
    },
    scholars: {
      id: 'scholars',
      label: "Scholar's Mate (legal 7-ply checkmate)",
      description: '1.e4 e5 2.Bc4 Nc6 3.Qh5 Nf6?? 4.Qxf7# — triggers material collapse and mate detection.',
      fens: [
        'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
        'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1',
        'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2',
        'rnbqkbnr/pppp1ppp/8/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR b KQkq - 1 2',
        'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 2 3',
        'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3',
        'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
        'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4'
      ].join('\n')
    },
    enPassantPromo: {
      id: 'enPassantPromo',
      label: 'En Passant & Promotion Showcase',
      description: 'Legal en passant capture followed by pawn promotion to queen (material swing +8).',
      fens: [
        '4k3/P7/8/3pP3/8/8/8/4K3 w - d6 0 1',
        '4k3/P7/3P4/8/8/8/8/4K3 b - - 0 1',
        '3k4/P7/3P4/8/8/8/8/4K3 w - - 1 2',
        'Q2k4/8/3P4/8/8/8/8/4K3 b - - 0 2'
      ].join('\n')
    },
    kiwipete: {
      id: 'kiwipete',
      label: 'Kiwipete Stress Benchmark (48 legal moves)',
      description: 'Famous Peter McKenzie perft test position loaded with castling, pins, captures, and tactics.',
      fens: [
        'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
        'r3k2r/p1ppqpb1/bn2Pnp1/4N3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R b KQkq - 0 1'
      ].join('\n')
    }
  };

  // Public architecture dimensions for representative Transformer models
  const KV_MODEL_PRESETS = [
    {
      id: 'llama31_8b',
      name: 'Llama-3.1 8B (GQA 4:1)',
      layers: 32,
      qHeads: 32,
      kvHeads: 8,
      headDim: 128,
      defaultSeqLen: 8192,
      notes: '32 layers, 32 Q heads, 8 KV heads (4:1 GQA), head_dim=128 (hidden=4096).'
    },
    {
      id: 'llama31_70b',
      name: 'Llama-3.1 70B (GQA 8:1)',
      layers: 80,
      qHeads: 64,
      kvHeads: 8,
      headDim: 128,
      defaultSeqLen: 8192,
      notes: '80 layers, 64 Q heads, 8 KV heads (8:1 GQA), head_dim=128 (hidden=8192).'
    },
    {
      id: 'mistral_7b',
      name: 'Mistral 7B v0.1 (GQA 4:1)',
      layers: 32,
      qHeads: 32,
      kvHeads: 8,
      headDim: 128,
      defaultSeqLen: 8192,
      notes: 'Full KV shown; Mistral v0.1 optionally caps attention with a 4096-token sliding window.'
    },
    {
      id: 'gpt2_small',
      name: 'GPT-2 Small 124M (MHA 1:1)',
      layers: 12,
      qHeads: 12,
      kvHeads: 12,
      headDim: 64,
      defaultSeqLen: 1024,
      notes: 'Classic Multi-Head Attention: 12 layers, 12 Q/KV heads, head_dim=64 (hidden=768).'
    },
    {
      id: 'illustrative_mqa',
      name: 'Illustrative 7B MQA (32:1)',
      layers: 32,
      qHeads: 32,
      kvHeads: 1,
      headDim: 128,
      defaultSeqLen: 32768,
      notes: 'Multi-Query Attention example (single shared KV head) showing 32x reduction vs MHA.'
    }
  ];

  // Qchess preset positions with clean legal transposition interference pairs
  const QCHESS_PRESETS = [
    {
      id: 'transposition_start',
      label: 'Opening Transposition Interference (1.e3 / 1.Nf3)',
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      defaultMoves: ['e2e4', 'd2d4', 'g1f3', 'c2c4'],
      interference: {
        pathA: ['e2e3', 'd7d5', 'g1f3'],
        pathB: ['g1f3', 'd7d5', 'e2e3'],
        description: 'Both move orders reach the exact same orthogonal board state |B*⟩ — enabling genuine SU(2) path interference!'
      }
    },
    {
      id: 'knight_fork_split',
      label: 'Italian Mid-Opening Knight & Bishop Split',
      fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
      defaultMoves: ['e1g1', 'd2d3', 'c2c3', 'b1c3'],
      interference: {
        pathA: ['d2d3', 'd7d6', 'c2c3'],
        pathB: ['c2c3', 'd7d6', 'd2d3'],
        description: 'Quiet Italian move-order transposition converging on identical board & castling rights.'
      }
    },
    {
      id: 'endgame_race',
      label: 'King & Pawn Endgame Split',
      fen: '8/8/4k3/8/4P3/4K3/8/8 w - - 0 1',
      defaultMoves: ['e3d4', 'e3f4', 'e4e5'],
      interference: {
        pathA: ['e3d3', 'e6e7', 'e4e5'],
        pathB: ['e4e5', 'e6e7', 'e3d3'],
        description: 'Identical canonical board state (8/4k3/8/4P3/8/3K4/8/8 b - -) reached via two legal move orders.'
      }
    }
  ];

  return {
    RESULTS_CSV,
    PARETO_DEMO_CSV,
    KV_SUMMARY_JSON,
    FENS_SAMPLE,
    CHESS_PRESETS,
    KV_MODEL_PRESETS,
    QCHESS_PRESETS
  };
});
