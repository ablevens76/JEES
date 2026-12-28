/**
 * Safe RFC-4180 CSV parser, compression telemetry auditor,
 * exact 2D Pareto frontier calculator, and OWASP-safe CSV/JSON serializer.
 * Zero DOM dependencies — runs identically in browser and Node.js.
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.JEES_CSV = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const NUMERIC_FIELDS = new Set([
    'bytes', 'c_bytes', 'ratio', 'c_time_s', 'c_mbps',
    'd_time_s', 'd_mbps', 'level', 'threads'
  ]);

  const MAX_CSV_BYTES = 10 * 1024 * 1024; // 10 MiB safety guard against OOM in browser
  const MAX_CSV_ROWS = 100000;

  /**
   * Parse RFC-4180 CSV text into { header, rawRows, errors }.
   * Handles UTF-8 BOM, CRLF/CR/LF, quoted fields, escaped "" quotes,
   * embedded commas and newlines inside quoted cells, and blank trailing lines.
   */
  function parseRFC4180(input, options) {
    const opts = options || {};
    const maxRows = Number.isInteger(opts.maxRows) && opts.maxRows > 0 ? opts.maxRows : MAX_CSV_ROWS;

    if (typeof input !== 'string') {
      throw new TypeError('CSV input must be a string.');
    }
    if (input.length > MAX_CSV_BYTES) {
      throw new RangeError(`CSV exceeds maximum supported size of ${MAX_CSV_BYTES} characters.`);
    }

    // Strip leading UTF-8 BOM if present
    const text = input.charCodeAt(0) === 0xFEFF ? input.slice(1) : input;
    const records = [];
    const errors = [];

    let row = [];
    let field = '';
    let inQuotes = false;
    let fieldStartedQuoted = false;
    let i = 0;
    const len = text.length;

    while (i < len) {
      const ch = text[i];

      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 < len && text[i + 1] === '"') {
            field += '"';
            i += 2;
          } else {
            inQuotes = false;
            i += 1;
          }
        } else {
          field += ch;
          i += 1;
        }
        continue;
      }

      if (ch === '"') {
        if (field.length === 0 && !fieldStartedQuoted) {
          inQuotes = true;
          fieldStartedQuoted = true;
        } else {
          errors.push(`Unexpected quote character at index ${i} in row ${records.length + 1}.`);
          field += ch;
        }
        i += 1;
      } else if (ch === ',') {
        row.push(field);
        field = '';
        fieldStartedQuoted = false;
        i += 1;
      } else if (ch === '\r' || ch === '\n') {
        row.push(field);
        field = '';
        fieldStartedQuoted = false;
        if (ch === '\r' && i + 1 < len && text[i + 1] === '\n') {
          i += 2;
        } else {
          i += 1;
        }
        if (!(row.length === 1 && row[0].trim() === '')) {
          if (records.length >= maxRows + 1) {
            throw new RangeError(`CSV exceeds maximum supported row count (${maxRows}).`);
          }
          records.push(row);
        }
        row = [];
      } else {
        field += ch;
        i += 1;
      }
    }

    if (inQuotes) {
      errors.push('Unterminated quoted field at end of CSV input.');
    }

    // Flush final line
    if (field.length > 0 || row.length > 0 || fieldStartedQuoted) {
      row.push(field);
      if (!(row.length === 1 && row[0].trim() === '')) {
        if (records.length >= maxRows + 1) {
          throw new RangeError(`CSV exceeds maximum supported row count (${maxRows}).`);
        }
        records.push(row);
      }
    }

    if (records.length === 0) {
      return { header: [], rawRows: [], errors: errors.length ? errors : ['CSV input is empty.'] };
    }

    const header = records[0].map((h) => h.trim());
    const rawRows = records.slice(1);

    // Track column count mismatches
    rawRows.forEach((cells, idx) => {
      if (cells.length !== header.length) {
        errors.push(`Row ${idx + 2} has ${cells.length} column(s), expected ${header.length}.`);
      }
    });

    return { header, rawRows, errors };
  }

  /**
   * Parse strict finite number. Empty strings or whitespace return null (never 0!).
   */
  function parseOptionalNumber(val) {
    if (val === null || val === undefined) return null;
    const trimmed = String(val).trim();
    if (trimmed === '') return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }

  /**
   * Parse boolean verify_ok tokens strictly.
   */
  function parseVerifyFlag(val) {
    if (typeof val === 'boolean') return val;
    const s = String(val == null ? '' : val).trim().toLowerCase();
    if (s === 'true' || s === '1' || s === 'yes' || s === 'pass' || s === 'ok') return true;
    if (s === 'false' || s === '0' || s === 'no' || s === 'fail') return false;
    return null;
  }

  const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

  /**
   * Parse compression benchmark CSV into typed row objects plus audit warnings.
   */
  function parseCompressionCSV(input) {
    const { header: rawHeader, rawRows, errors } = parseRFC4180(input);
    const warnings = [...errors];
    const header = rawHeader.map((h, i) => {
      if (DANGEROUS_KEYS.has(h)) {
        warnings.push(`Header column "${h}" was renamed to "col_${i + 1}" to prevent prototype pollution.`);
        return `col_${i + 1}`;
      }
      return h;
    });

    if (header.length === 0) {
      return { header: [], rows: [], warnings, audit: { totalRows: 0, verifiedRows: 0, failedRows: 0, unknownVerifyRows: 0, ratioMismatchRows: 0, missingMetricRows: 0 } };
    }

    const rows = rawRows.map((cells, idx) => {
      const obj = { _rowNumber: idx + 2 };
      for (let c = 0; c < header.length; c++) {
        const key = header[c];
        const raw = c < cells.length ? cells[c].trim() : '';
        if (NUMERIC_FIELDS.has(key)) {
          const num = parseOptionalNumber(raw);
          obj[key] = num;
          if (raw !== '' && num === null) {
            warnings.push(`Row ${idx + 2}: invalid numeric value "${raw}" for column "${key}".`);
          }
        } else if (key === 'verify_ok') {
          obj[key] = parseVerifyFlag(raw);
        } else {
          obj[key] = raw;
        }
      }

      // If verify_ok column omitted entirely, keep null and flag clearly
      if (!header.includes('verify_ok')) {
        obj.verify_ok = null;
      }

      // Computed ratio integrity check: exact = bytes / c_bytes
      if (obj.bytes !== null && obj.bytes !== undefined && obj.bytes > 0 &&
          obj.c_bytes !== null && obj.c_bytes !== undefined && obj.c_bytes > 0) {
        obj.computed_ratio = obj.bytes / obj.c_bytes;
        if (obj.ratio !== null && obj.ratio !== undefined) {
          // Discrepancy > 0.001 exceeds standard 3-decimal rounding tolerance (±0.0005)
          obj._ratio_delta = obj.ratio - obj.computed_ratio;
          obj._ratio_mismatch = Math.abs(obj._ratio_delta) > 0.001;
        } else {
          obj.ratio = obj.computed_ratio;
          obj._ratio_mismatch = false;
          obj._ratio_delta = 0;
        }
      } else {
        obj.computed_ratio = null;
        obj._ratio_mismatch = false;
        obj._ratio_delta = null;
      }

      obj._codec_key = `${obj.codec || 'unknown'}_L${obj.level !== null && obj.level !== undefined ? obj.level : '?'}`;
      return obj;
    });

    let verifiedRows = 0;
    let failedRows = 0;
    let unknownVerifyRows = 0;
    let ratioMismatchRows = 0;
    let missingMetricRows = 0;

    for (const r of rows) {
      if (r.verify_ok === true) verifiedRows++;
      else if (r.verify_ok === false) failedRows++;
      else unknownVerifyRows++;
      if (r._ratio_mismatch) ratioMismatchRows++;
      if (r.ratio == null || r.c_mbps == null || r.d_mbps == null) missingMetricRows++;
    }

    if (failedRows > 0) {
      warnings.push(`${failedRows} row(s) failed verification (verify_ok=false) and are excluded from verified Pareto frontiers.`);
    }
    if (unknownVerifyRows > 0 && header.includes('verify_ok')) {
      warnings.push(`${unknownVerifyRows} row(s) have unrecognized verify_ok values.`);
    }
    if (ratioMismatchRows > 0) {
      warnings.push(`${ratioMismatchRows} row(s) report a ratio differing from exact bytes/c_bytes by >0.001 (beyond 3-decimal rounding).`);
    }

    return {
      header,
      rows,
      warnings,
      audit: {
        totalRows: rows.length,
        verifiedRows,
        failedRows,
        unknownVerifyRows,
        ratioMismatchRows,
        missingMetricRows
      }
    };
  }

  /**
   * Compute exact 2D Pareto frontier (non-dominated set) maximizing both xKey and yKey.
   *
   * Definition (weak dominance / tie retention):
   * A point q strictly dominates p iff:
   *   (x(q) >= x(p) && y(q) >= y(p)) && (x(q) > x(p) || y(q) > y(p)).
   * Ties with identical (x, y) are BOTH retained on the frontier.
   * Complexity: O(n log n) via sort + linear sweep.
   *
   * Returns { frontier, dominated, frontierIndices } with frontier sorted by x ascending (y descending).
   */
  function computeParetoFrontier(points, xKey, yKey) {
    const valid = [];
    for (let idx = 0; idx < points.length; idx++) {
      const p = points[idx];
      const x = p ? p[xKey] : null;
      const y = p ? p[yKey] : null;
      if (typeof x === 'number' && Number.isFinite(x) && typeof y === 'number' && Number.isFinite(y)) {
        valid.push({ point: p, idx, x, y });
      }
    }

    if (valid.length === 0) {
      return { frontier: [], dominated: [], frontierSet: new Set() };
    }

    // Sort by x descending, then y descending so ties at same x share max y
    valid.sort((a, b) => (b.x - a.x) || (b.y - a.y));

    const frontierEntries = [];
    const dominatedEntries = [];
    let bestY = -Infinity;
    let lastFrontierX = null;
    let lastFrontierY = null;

    for (const entry of valid) {
      const isTieWithLast =
        lastFrontierX !== null &&
        entry.x === lastFrontierX &&
        entry.y === lastFrontierY;

      if (entry.y > bestY || isTieWithLast) {
        frontierEntries.push(entry);
        if (entry.y > bestY) {
          bestY = entry.y;
          lastFrontierX = entry.x;
          lastFrontierY = entry.y;
        }
      } else {
        dominatedEntries.push(entry);
      }
    }

    // Return frontier sorted ascending by x (descending by y for neat staircase plotting)
    frontierEntries.sort((a, b) => (a.x - b.x) || (b.y - a.y));
    const frontierSet = new Set(frontierEntries.map((e) => e.point));

    return {
      frontier: frontierEntries.map((e) => e.point),
      dominated: dominatedEntries.map((e) => e.point),
      frontierSet
    };
  }

  /**
   * Safe arithmetic mean returning null on empty arrays.
   */
  function mean(values) {
    const valid = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
    if (valid.length === 0) return null;
    let sum = 0;
    for (let i = 0; i < valid.length; i++) sum += valid[i];
    return sum / valid.length;
  }

  /**
   * Group verified rows by codec + level and compute BOTH unweighted mean ratio
   * and true byte-weighted aggregate ratio (Σbytes / Σc_bytes) to prevent Simpson's paradox.
   */
  function summarizeByCodec(rows, includeUnverified) {
    const pool = includeUnverified ? rows : rows.filter((r) => r.verify_ok === true);
    const groups = new Map();

    for (const r of pool) {
      const key = `${r.codec || 'unknown'}_L${r.level !== null && r.level !== undefined ? r.level : '?'}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    }

    const summaries = [];
    for (const [key, arr] of groups.entries()) {
      let totalBytes = 0;
      let totalCBytes = 0;
      let hasBytePair = true;
      let totalCTime = 0;
      let totalDTime = 0;
      let hasTimePair = true;

      for (const r of arr) {
        if (r.bytes !== null && r.c_bytes !== null && r.c_bytes > 0) {
          totalBytes += r.bytes;
          totalCBytes += r.c_bytes;
        } else {
          hasBytePair = false;
        }
        if (r.c_time_s !== null && r.c_time_s > 0 && r.d_time_s !== null && r.d_time_s > 0) {
          totalCTime += r.c_time_s;
          totalDTime += r.d_time_s;
        } else {
          hasTimePair = false;
        }
      }

      const weightedRatio = hasBytePair && totalCBytes > 0 ? totalBytes / totalCBytes : mean(arr.map((x) => x.ratio));
      const weightedCMbps = hasBytePair && hasTimePair && totalCTime > 0
        ? (totalBytes / 1048576) / totalCTime
        : mean(arr.map((x) => x.c_mbps));
      const weightedDMbps = hasBytePair && hasTimePair && totalDTime > 0
        ? (totalBytes / 1048576) / totalDTime
        : mean(arr.map((x) => x.d_mbps));

      summaries.push({
        key,
        codec: arr[0].codec || 'unknown',
        level: arr[0].level,
        count: arr.length,
        total_bytes: hasBytePair ? totalBytes : null,
        total_c_bytes: hasBytePair ? totalCBytes : null,
        ratio: mean(arr.map((x) => x.ratio)),
        weighted_ratio: weightedRatio,
        c_mbps: mean(arr.map((x) => x.c_mbps)),
        weighted_c_mbps: weightedCMbps,
        d_mbps: mean(arr.map((x) => x.d_mbps)),
        weighted_d_mbps: weightedDMbps,
        space_saving_pct: weightedRatio && weightedRatio > 0 ? (1 - 1 / weightedRatio) * 100 : null,
        verify_ok: arr.every((x) => x.verify_ok === true)
      });
    }

    summaries.sort((a, b) => (b.weighted_ratio || 0) - (a.weighted_ratio || 0));
    return summaries;
  }

  /**
   * Neutralize spreadsheet formula injection (OWASP CSV Injection defense)
   * and quote cells according to RFC-4180.
   */
  function escapeCSVCell(val) {
    if (val === null || val === undefined) return '';
    let s = String(val);
    if (/^[=+\-@\t\r]|^[ \t]+[=+\-@]/.test(s)) {
      s = "'" + s;
    }
    if (/[",\r\n]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  /**
   * Serialize rows safely to RFC-4180 CSV with formula-injection neutralization.
   */
  function serializeCSV(header, rows) {
    const lines = [header.map(escapeCSVCell).join(',')];
    for (const r of rows) {
      lines.push(header.map((h) => escapeCSVCell(r[h])).join(','));
    }
    return lines.join('\r\n');
  }

  return {
    NUMERIC_FIELDS,
    parseRFC4180,
    parseOptionalNumber,
    parseVerifyFlag,
    parseCompressionCSV,
    computeParetoFrontier,
    mean,
    summarizeByCodec,
    escapeCSVCell,
    serializeCSV
  };
});
