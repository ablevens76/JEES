'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const KV = require('../jees_playground/js/kv-cache.js');
const SAMPLES = require('../jees_playground/js/samples.js');

describe('Transformer KV-cache exact memory math', () => {
  it('computes exact bytes for Llama-3.1 8B FP16 (2 * 32 * 8 * 128 * 8192 * 1 * 2)', () => {
    const cfg = { layers: 32, qHeads: 32, kvHeads: 8, headDim: 128, seqLen: 8192, batch: 1, includeQuantOverhead: false };
    const fp16 = KV.computeKvBytes(cfg, 'FP16');
    const bf16 = KV.computeKvBytes(cfg, 'BF16');
    const expected = 2 * 32 * 8 * 128 * 8192 * 1 * 2; // 1,073,741,824 bytes = exactly 1.0 GiB!
    assert.equal(fp16.rawBytes, expected);
    assert.equal(fp16.allocatedGiB, 1.0);
    assert.equal(bf16.rawBytes, expected);
  });

  it('computes exact bytes for GPT-2 Small MHA and Llama-3.1 70B GQA', () => {
    const gpt2 = KV.computeKvBytes({ layers: 12, qHeads: 12, kvHeads: 12, headDim: 64, seqLen: 1024, batch: 4 }, 'FP16');
    assert.equal(gpt2.rawBytes, 2 * 12 * 12 * 64 * 1024 * 4 * 2);

    const l70b = KV.analyzeKvConfig({ layers: 80, qHeads: 64, kvHeads: 8, headDim: 128, seqLen: 4096, batch: 2 });
    assert.equal(l70b.attentionType, 'GQA');
    assert.equal(l70b.gqaReductionFactor, 8);
    const fp16 = l70b.rows.find((r) => r.dtype === 'FP16');
    assert.equal(fp16.rawBytes, 2 * 80 * 8 * 128 * 4096 * 2 * 2); // 2.5 GiB exact
    assert.equal(fp16.allocatedGiB, 2.5);
  });

  it('models INT4 packing + FP16 scale/zero-point metadata accurately', () => {
    const baseCfg = { layers: 32, qHeads: 32, kvHeads: 8, headDim: 128, seqLen: 8192, batch: 1 };
    const rawInt4 = KV.computeKvBytes({ ...baseCfg, includeQuantOverhead: false }, 'INT4');
    assert.equal(rawInt4.allocatedGiB, 0.25); // 4x smaller than FP16 (1.0 GiB)

    const metaInt4 = KV.computeKvBytes({ ...baseCfg, includeQuantOverhead: true, quantGroupSize: 128 }, 'INT4');
    assert.equal(metaInt4.effectiveBytesPerElem, 0.5 + 4 / 128); // 0.53125 B/elem (+6.25%)
    assert.ok(metaInt4.effectiveGiB > rawInt4.effectiveGiB);
    assert.equal(metaInt4.effectiveGiB, 0.25 * (0.53125 / 0.5));
  });

  it('models PagedAttention block padding waste', () => {
    const cfg = { layers: 32, qHeads: 32, kvHeads: 8, headDim: 128, seqLen: 100, batch: 1, blockSize: 16 };
    const res = KV.computeKvBytes(cfg, 'FP16');
    assert.equal(res.effectiveSeqLen, 112); // ceil(100/16) * 16
    assert.equal(res.paddingWasteBytes, 2 * 32 * 8 * 128 * 12 * 1 * 2);
  });

  it('solves maxTokensForBudget accurately', () => {
    const cfg = { layers: 32, qHeads: 32, kvHeads: 8, headDim: 128, seqLen: 1024, batch: 1 };
    // 1 GiB holds 8192 tokens at FP16 for Llama-3.1 8B
    assert.equal(KV.maxTokensForBudget(cfg, 'FP16', 1), 8192);
    assert.equal(KV.maxTokensForBudget(cfg, 'FP8', 1), 16384);
    assert.equal(KV.maxTokensForBudget(cfg, 'INT4', 1), 32768);
  });

  it('validates invalid configs and throws clear RangeError', () => {
    assert.throws(() => KV.validateConfig({ layers: 0, kvHeads: 8, headDim: 128, seqLen: 1024, batch: 1 }), RangeError);
    assert.throws(() => KV.validateConfig({ layers: 32, qHeads: 4, kvHeads: 8, headDim: 128, seqLen: 1024, batch: 1 }), RangeError);
    assert.throws(() => KV.maxTokensForBudget({ layers: 32, kvHeads: 8, headDim: 128, seqLen: 1024, batch: 1 }, 'FP16', -5), RangeError);
  });
});

describe('kv_summary.json comparator', () => {
  it('computes deltas and concurrency note on sample/kv_summary.json', () => {
    const cmp = KV.compareKvSummary(SAMPLES.KV_SUMMARY_JSON);
    const vram = cmp.metrics.find((m) => m.label === 'Avg VRAM');
    assert.ok(Math.abs(vram.deltaPct - ((15200 - 18000) / 18000 * 100)) < 1e-9);
    const ppl = cmp.metrics.find((m) => m.label === 'Perplexity');
    assert.ok(Math.abs(ppl.deltaAbs - 0.1) < 1e-9);
    assert.ok(cmp.notes.some((n) => n.includes('concurrency')));
  });

  it('handles zero values safely without truthy-check bugs or null.toFixed crashes', () => {
    const cmp = KV.compareKvSummary({
      baseline: { avg_vram_mb: 0, tps_mean: 100 },
      kv: { avg_vram_mb: 50, tps_mean: 0 },
      perplexity: { baseline_ppl: 0, kv_ppl: 1.5 }
    });
    const vram = cmp.metrics.find((m) => m.label === 'Avg VRAM');
    assert.equal(vram.baseline, 0);
    assert.equal(vram.deltaPct, null); // division by 0 safely avoided
    const tps = cmp.metrics.find((m) => m.label === 'Mean TPS (reported)');
    assert.equal(tps.kv, 0);
    assert.equal(tps.deltaPct, -100);
  });
});
