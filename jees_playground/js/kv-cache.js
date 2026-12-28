/**
 * Exact Transformer KV-Cache Footprint Analyzer & Benchmark Summary Comparator.
 *
 * Exact KV-cache tensor element count:
 *   elems = 2 (K and V) * n_layers * n_kv_heads * head_dim * seq_len * batch
 *   bytes = elems * bytes_per_element
 *
 * Optional overheads modeled explicitly:
 *   1. Group quantization metadata (e.g., FP16 scale + zero point per group_size elems)
 *   2. PagedAttention block padding waste (seq_len rounded up to block_size tokens)
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.JEES_KV = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DTYPES = [
    { id: 'FP32', label: 'FP32', bytesPerElem: 4.0, color: '#f43f5e', quantizable: false },
    { id: 'FP16', label: 'FP16', bytesPerElem: 2.0, color: '#38bdf8', quantizable: false },
    { id: 'BF16', label: 'BF16', bytesPerElem: 2.0, color: '#60a5fa', quantizable: false },
    { id: 'FP8', label: 'FP8 / INT8', bytesPerElem: 1.0, color: '#10b981', quantizable: true },
    { id: 'INT4', label: 'INT4 (packed)', bytesPerElem: 0.5, color: '#a78bfa', quantizable: true }
  ];

  const GIB = 1024 ** 3;
  const MIB = 1024 ** 2;
  const GB_DEC = 1000 ** 3;

  /**
   * Validate model & inference parameters strictly.
   */
  function validateConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') {
      throw new TypeError('KV config must be an object.');
    }
    const layers = Number(cfg.layers);
    const kvHeads = Number(cfg.kvHeads);
    const headDim = Number(cfg.headDim);
    const seqLen = Number(cfg.seqLen);
    const batch = Number(cfg.batch);
    const qHeads = cfg.qHeads !== undefined && cfg.qHeads !== null ? Number(cfg.qHeads) : kvHeads;
    const quantGroupSize = cfg.quantGroupSize !== undefined ? Number(cfg.quantGroupSize) : 128;
    const includeQuantOverhead = Boolean(cfg.includeQuantOverhead);
    const blockSize = cfg.blockSize !== undefined && cfg.blockSize !== null ? Number(cfg.blockSize) : 0;

    if (!Number.isInteger(layers) || layers < 1 || layers > 512) {
      throw new RangeError('layers must be an integer between 1 and 512.');
    }
    if (!Number.isInteger(kvHeads) || kvHeads < 1 || kvHeads > 512) {
      throw new RangeError('kvHeads must be an integer between 1 and 512.');
    }
    if (!Number.isInteger(qHeads) || qHeads < kvHeads || qHeads > 1024) {
      throw new RangeError('qHeads must be an integer >= kvHeads and <= 1024.');
    }
    if (!Number.isInteger(headDim) || headDim < 1 || headDim > 2048) {
      throw new RangeError('headDim must be an integer between 1 and 2048.');
    }
    if (!Number.isInteger(seqLen) || seqLen < 1 || seqLen > 1048576) {
      throw new RangeError('seqLen must be an integer between 1 and 1,048,576.');
    }
    if (!Number.isInteger(batch) || batch < 1 || batch > 4096) {
      throw new RangeError('batch must be an integer between 1 and 4096.');
    }
    if (includeQuantOverhead && (!Number.isInteger(quantGroupSize) || quantGroupSize < 8 || quantGroupSize > 4096)) {
      throw new RangeError('quantGroupSize must be an integer between 8 and 4096.');
    }
    if (!Number.isInteger(blockSize) || blockSize < 0 || blockSize > 4096) {
      throw new RangeError('blockSize must be an integer between 0 and 4096.');
    }

    return {
      layers,
      qHeads,
      kvHeads,
      headDim,
      seqLen,
      batch,
      includeQuantOverhead,
      quantGroupSize,
      blockSize
    };
  }

  /**
   * Effective bytes per quantized element including optional FP16 scale + zero-point metadata.
   * For INT4 / FP8/INT8, symmetric scale-only is 2B/group, asymmetric scale+zero is 4B/group.
   * Here we conservatively model FP16 scale + FP16 zero-point = 4 bytes / groupSize.
   */
  function effectiveBytesPerElem(dtype, includeQuantOverhead, quantGroupSize) {
    if (!dtype.quantizable || !includeQuantOverhead) {
      return dtype.bytesPerElem;
    }
    const metaPerElem = 4.0 / quantGroupSize;
    return dtype.bytesPerElem + metaPerElem;
  }

  /**
   * Compute exact KV-cache memory bytes for a single dtype.
   * Core formula: 2 * layers * kvHeads * headDim * seqLen * batch * dtypeBytes
   */
  function computeKvBytes(config, dtype) {
    const c = validateConfig(config);
    const dt = typeof dtype === 'string'
      ? DTYPES.find((d) => d.id.toUpperCase() === dtype.toUpperCase())
      : dtype;
    if (!dt || !Number.isFinite(dt.bytesPerElem) || dt.bytesPerElem <= 0) {
      throw new RangeError(`Unknown or invalid dtype: ${String(dtype)}`);
    }

    const effBytes = effectiveBytesPerElem(dt, c.includeQuantOverhead, c.quantGroupSize);
    const rawElemsPerToken = 2 * c.layers * c.kvHeads * c.headDim;
    const rawElems = rawElemsPerToken * c.seqLen * c.batch;
    const rawBytes = rawElems * dt.bytesPerElem;
    const effectiveBytes = rawElems * effBytes;

    // PagedAttention block padding (each sequence padded up to next multiple of blockSize)
    const effectiveSeqLen = c.blockSize > 0
      ? Math.ceil(c.seqLen / c.blockSize) * c.blockSize
      : c.seqLen;
    const allocatedElems = rawElemsPerToken * effectiveSeqLen * c.batch;
    const allocatedBytes = allocatedElems * effBytes;
    const paddingWasteBytes = allocatedBytes - effectiveBytes;

    return {
      dtype: dt.id,
      label: dt.label,
      color: dt.color,
      nominalBytesPerElem: dt.bytesPerElem,
      effectiveBytesPerElem: effBytes,
      elementsPerToken: rawElemsPerToken,
      bytesPerTokenNominal: rawElemsPerToken * dt.bytesPerElem,
      bytesPerTokenEffective: rawElemsPerToken * effBytes,
      totalElements: rawElems,
      rawBytes,
      effectiveBytes,
      allocatedBytes,
      paddingWasteBytes,
      effectiveSeqLen,
      rawGiB: rawBytes / GIB,
      effectiveGiB: effectiveBytes / GIB,
      allocatedGiB: allocatedBytes / GIB,
      allocatedMiB: allocatedBytes / MIB,
      allocatedGB: allocatedBytes / GB_DEC
    };
  }

  /**
   * Compute full FP32/FP16/BF16/FP8/INT4 comparison table + MHA savings ratio.
   */
  function analyzeKvConfig(config) {
    const c = validateConfig(config);
    const rows = DTYPES.map((dt) => computeKvBytes(c, dt));
    const mhaBytesPerTokenFp16 = 2 * c.layers * c.qHeads * c.headDim * 2;
    const gqaReductionFactor = c.qHeads / c.kvHeads;
    const attentionType = c.kvHeads === c.qHeads ? 'MHA' : (c.kvHeads === 1 ? 'MQA' : 'GQA');

    return {
      config: c,
      attentionType,
      gqaReductionFactor,
      mhaBaselineFp16GiB: (mhaBytesPerTokenFp16 * c.seqLen * c.batch) / GIB,
      rows
    };
  }

  /**
   * Compute maximum sequence length (tokens per sequence) that fits inside a VRAM budget (GiB).
   */
  function maxTokensForBudget(config, dtypeId, budgetGiB) {
    const c = validateConfig(config);
    const budget = Number(budgetGiB);
    if (!Number.isFinite(budget) || budget <= 0) {
      throw new RangeError('budgetGiB must be a positive finite number.');
    }
    const dt = DTYPES.find((d) => d.id.toUpperCase() === String(dtypeId).toUpperCase());
    if (!dt) {
      throw new RangeError(`Unknown dtype: ${String(dtypeId)}`);
    }
    const effBytes = effectiveBytesPerElem(dt, c.includeQuantOverhead, c.quantGroupSize);
    const bytesPerSeqToken = 2 * c.layers * c.kvHeads * c.headDim * c.batch * effBytes;
    const rawMaxTokens = Math.floor((budget * GIB) / bytesPerSeqToken);
    if (c.blockSize > 0) {
      return Math.floor(rawMaxTokens / c.blockSize) * c.blockSize;
    }
    return rawMaxTokens;
  }

  /**
   * Generate scaling curve across sequence lengths for charting.
   */
  function buildScalingCurve(config, seqLengths) {
    const c = validateConfig(config);
    const lens = Array.isArray(seqLengths) && seqLengths.length > 0
      ? seqLengths
      : [512, 1024, 2048, 4096, 8192, 16384, 32768, 65536, 131072];
    return lens.map((seqLen) => {
      const entry = { seqLen };
      for (const dt of DTYPES) {
        if (dt.id === 'BF16') continue; // identical footprint to FP16
        entry[dt.id] = computeKvBytes({ ...c, seqLen }, dt).allocatedGiB;
      }
      return entry;
    });
  }

  /**
   * Safe numeric check allowing zero (fixes original truthy bug `if (b.avg_vram_mb && ...)`).
   */
  function isNum(v) {
    return typeof v === 'number' && Number.isFinite(v);
  }

  function pctChange(base, next) {
    if (!isNum(base) || !isNum(next) || base === 0) return null;
    return ((next - base) / base) * 100;
  }

  /**
   * Safely parse and compare a kv_summary.json payload.
   */
  function compareKvSummary(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      throw new TypeError('kv_summary JSON must be a plain object.');
    }
    const b = (obj.baseline && typeof obj.baseline === 'object') ? obj.baseline : {};
    const k = (obj.kv && typeof obj.kv === 'object') ? obj.kv : {};
    const ppl = (obj.perplexity && typeof obj.perplexity === 'object') ? obj.perplexity : {};

    const bAggTps = (isNum(b.total_completion_tokens) && isNum(b.elapsed_s) && b.elapsed_s > 0)
      ? b.total_completion_tokens / b.elapsed_s
      : null;
    const kAggTps = (isNum(k.total_completion_tokens) && isNum(k.elapsed_s) && k.elapsed_s > 0)
      ? k.total_completion_tokens / k.elapsed_s
      : null;

    const metrics = [
      {
        label: 'Mean TPS (reported)',
        unit: 'tok/s',
        baseline: isNum(b.tps_mean) ? b.tps_mean : null,
        kv: isNum(k.tps_mean) ? k.tps_mean : null,
        deltaPct: pctChange(b.tps_mean, k.tps_mean),
        higherIsBetter: true
      },
      {
        label: 'P95 TPS (reported)',
        unit: 'tok/s',
        baseline: isNum(b.tps_p95) ? b.tps_p95 : null,
        kv: isNum(k.tps_p95) ? k.tps_p95 : null,
        deltaPct: pctChange(b.tps_p95, k.tps_p95),
        higherIsBetter: true
      },
      {
        label: 'Aggregate Throughput (tokens/elapsed)',
        unit: 'tok/s',
        baseline: bAggTps,
        kv: kAggTps,
        deltaPct: pctChange(bAggTps, kAggTps),
        higherIsBetter: true
      },
      {
        label: 'Avg VRAM',
        unit: 'MB',
        baseline: isNum(b.avg_vram_mb) ? b.avg_vram_mb : null,
        kv: isNum(k.avg_vram_mb) ? k.avg_vram_mb : null,
        deltaPct: pctChange(b.avg_vram_mb, k.avg_vram_mb),
        higherIsBetter: false
      },
      {
        label: 'Peak VRAM',
        unit: 'MB',
        baseline: isNum(b.peak_vram_mb) ? b.peak_vram_mb : null,
        kv: isNum(k.peak_vram_mb) ? k.peak_vram_mb : null,
        deltaPct: pctChange(b.peak_vram_mb, k.peak_vram_mb),
        higherIsBetter: false
      },
      {
        label: 'Latency P50',
        unit: 's',
        baseline: isNum(b.lat_p50_s) ? b.lat_p50_s : null,
        kv: isNum(k.lat_p50_s) ? k.lat_p50_s : null,
        deltaPct: pctChange(b.lat_p50_s, k.lat_p50_s),
        higherIsBetter: false
      },
      {
        label: 'Latency P95',
        unit: 's',
        baseline: isNum(b.lat_p95_s) ? b.lat_p95_s : null,
        kv: isNum(k.lat_p95_s) ? k.lat_p95_s : null,
        deltaPct: pctChange(b.lat_p95_s, k.lat_p95_s),
        higherIsBetter: false
      },
      {
        label: 'Elapsed Wall Time',
        unit: 's',
        baseline: isNum(b.elapsed_s) ? b.elapsed_s : null,
        kv: isNum(k.elapsed_s) ? k.elapsed_s : null,
        deltaPct: pctChange(b.elapsed_s, k.elapsed_s),
        higherIsBetter: false
      },
      {
        label: 'Perplexity',
        unit: 'ppl',
        baseline: isNum(ppl.baseline_ppl) ? ppl.baseline_ppl : null,
        kv: isNum(ppl.kv_ppl) ? ppl.kv_ppl : null,
        deltaAbs: (isNum(ppl.baseline_ppl) && isNum(ppl.kv_ppl)) ? (ppl.kv_ppl - ppl.baseline_ppl) : null,
        deltaPct: pctChange(ppl.baseline_ppl, ppl.kv_ppl),
        higherIsBetter: false
      }
    ];

    const notes = [];
    if (bAggTps !== null && isNum(b.tps_mean) && b.tps_mean > 0) {
      const ratio = bAggTps / b.tps_mean;
      if (Math.abs(ratio - 1) > 0.1) {
        notes.push(
          `Baseline aggregate throughput (${bAggTps.toFixed(1)} tok/s) is ${ratio.toFixed(2)}× reported tps_mean (${b.tps_mean.toFixed(1)} tok/s) — consistent with batched concurrency.`
        );
      }
    }
    if (isNum(b.requests) && isNum(k.requests) && b.requests !== k.requests) {
      notes.push(`Request count differs between baseline (${b.requests}) and KV (${k.requests}).`);
    }
    if (isNum(ppl.baseline_ppl) && isNum(ppl.kv_ppl)) {
      const diff = ppl.kv_ppl - ppl.baseline_ppl;
      const pct = pctChange(ppl.baseline_ppl, ppl.kv_ppl);
      const pctText = pct !== null ? ` (${pct.toFixed(2)}%)` : '';
      notes.push(`Perplexity drift is ${diff >= 0 ? '+' : ''}${diff.toFixed(3)}${pctText}.`);
    }

    return {
      metrics,
      notes,
      metadata: {
        baselineRequests: isNum(b.requests) ? b.requests : null,
        kvRequests: isNum(k.requests) ? k.requests : null,
        baselineTokens: isNum(b.total_completion_tokens) ? b.total_completion_tokens : null,
        kvTokens: isNum(k.total_completion_tokens) ? k.total_completion_tokens : null
      }
    };
  }

  return {
    DTYPES,
    GIB,
    MIB,
    GB_DEC,
    validateConfig,
    effectiveBytesPerElem,
    computeKvBytes,
    analyzeKvConfig,
    maxTokensForBudget,
    buildScalingCurve,
    compareKvSummary
  };
});
