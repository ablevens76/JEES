'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const CSV = require('../jees_playground/js/csv-pareto.js');
const SAMPLES = require('../jees_playground/js/samples.js');

describe('RFC-4180 CSV parser', () => {
  it('handles UTF-8 BOM, CRLF, quoted commas, escaped quotes, and embedded newlines', () => {
    const input =
      '\uFEFFfile,codec,note,bytes,c_bytes,verify_ok\r\n' +
      '"alpha, v1.bin",zstd,"line1\n""quoted""",1000,250,True\r\n' +
      '\r\n' +
      'beta.txt,brotli,"plain, ok",2000,500,false\r\n';
    const res = CSV.parseCompressionCSV(input);
    assert.equal(res.rows.length, 2);
    assert.equal(res.rows[0].file, 'alpha, v1.bin');
    assert.equal(res.rows[0].note, 'line1\n"quoted"');
    assert.equal(res.rows[0].verify_ok, true);
    assert.equal(res.rows[0].ratio, 4.0);
    assert.equal(res.rows[1].verify_ok, false);
    assert.equal(res.audit.verifiedRows, 1);
    assert.equal(res.audit.failedRows, 1);
  });

  it('keeps empty numeric cells as null instead of coercing to 0', () => {
    const input = 'file,codec,level,bytes,c_bytes,ratio,c_mbps,d_mbps,verify_ok\na.bin,zstd,3,1000,200,,   ,,True\n';
    const res = CSV.parseCompressionCSV(input);
    assert.equal(res.rows[0].c_mbps, null);
    assert.equal(res.rows[0].d_mbps, null);
    assert.equal(res.rows[0].ratio, 5.0);
    assert.equal(res.audit.missingMetricRows, 1);
  });

  it('flags ratio drift in the original sample/results.csv row 7 (5.265 vs 5.2632)', () => {
    const res = CSV.parseCompressionCSV(SAMPLES.RESULTS_CSV);
    assert.equal(res.rows.length, 6);
    assert.equal(res.audit.verifiedRows, 6);
    const brotliLog = res.rows.find((r) => r.codec === 'brotli' && r.file === 'log1.json');
    assert.ok(brotliLog._ratio_mismatch, 'Expected ratio drift warning on synthetic brotli log1.json row');
    assert.equal(res.audit.ratioMismatchRows, 1);
  });

  it('reports unterminated quotes and column count mismatches cleanly', () => {
    const res = CSV.parseRFC4180('a,b\n1,"unterminated');
    assert.ok(res.errors.some((e) => e.includes('Unterminated')));
    const res2 = CSV.parseRFC4180('a,b,c\n1,2');
    assert.ok(res2.errors.some((e) => e.includes('column')));
  });

  it('handles empty CSV gracefully and rejects non-string input', () => {
    const empty = CSV.parseCompressionCSV('   \r\n  ');
    assert.equal(empty.rows.length, 0);
    assert.throws(() => CSV.parseRFC4180(null), TypeError);
  });

  it('neutralizes spreadsheet formula injection (OWASP CSV injection)', () => {
    assert.equal(CSV.escapeCSVCell("=cmd|' /C calc'!A0"), "'=cmd|' /C calc'!A0");
    assert.equal(CSV.escapeCSVCell('  =SUM(A1)'), "'  =SUM(A1)");
    assert.equal(CSV.escapeCSVCell('+1+1'), "'+1+1");
    assert.equal(CSV.escapeCSVCell('-10'), "'-10");
    assert.equal(CSV.escapeCSVCell('@SUM(A1)'), "'@SUM(A1)");
    assert.equal(CSV.escapeCSVCell('normal'), 'normal');
    assert.equal(CSV.escapeCSVCell('a,"b"'), '"a,""b"""');
  });

  it('renames dangerous prototype-pollution headers (__proto__, constructor, prototype)', () => {
    const res = CSV.parseCompressionCSV('__proto__,constructor,prototype,bytes,c_bytes,verify_ok\npolluted,x,y,100,50,True');
    assert.equal(({}).polluted, undefined);
    assert.ok(!res.header.includes('__proto__'));
    assert.ok(res.warnings.some((w) => w.includes('prototype pollution')));
  });
});

describe('2D Pareto frontier & byte-weighted aggregation', () => {
  it('computes exact non-dominated set maximizing both x and y, retaining exact ties', () => {
    const pts = [
      { id: 'A', x: 10, y: 5 },
      { id: 'B', x: 20, y: 4 },
      { id: 'C', x: 20, y: 4 }, // tie with B — must be retained
      { id: 'D', x: 15, y: 3 }, // dominated by B
      { id: 'E', x: 5, y: 5 },  // dominated by A (same y, lower x)
      { id: 'F', x: 50, y: 2 },
      { id: 'G', x: 30, y: 1 }, // dominated by F
      { id: 'H', x: null, y: 99 } // ignored
    ];
    const { frontier, dominated } = CSV.computeParetoFrontier(pts, 'x', 'y');
    const fIds = frontier.map((p) => p.id).sort();
    const dIds = dominated.map((p) => p.id).sort();
    assert.deepEqual(fIds, ['A', 'B', 'C', 'F']);
    assert.deepEqual(dIds, ['D', 'E', 'G']);
  });

  it('returns empty frontier on empty or invalid input', () => {
    const res = CSV.computeParetoFrontier([], 'c_mbps', 'ratio');
    assert.equal(res.frontier.length, 0);
    assert.equal(res.dominated.length, 0);
  });

  it('matches multi-codec demo frontier accurately and excludes verify_ok=False', () => {
    const parsed = CSV.parseCompressionCSV(SAMPLES.PARETO_DEMO_CSV);
    const verified = parsed.rows.filter((r) => r.verify_ok === true);
    assert.equal(parsed.audit.failedRows, 1);

    const compP = CSV.computeParetoFrontier(verified, 'c_mbps', 'ratio');
    const compNames = compP.frontier.map((r) => `${r.codec}_L${r.level}`);
    assert.ok(compNames.includes('xz_L6'));
    assert.ok(compNames.includes('zstd_L19'));
    assert.ok(compNames.includes('lz4_L1'));
    assert.ok(!compNames.includes('gzip_L6'), 'gzip L6 is dominated by zstd/brotli');
    assert.ok(!compNames.includes('badcodec_L2'), 'failed verify row must be excluded');
  });

  it('distinguishes byte-weighted aggregate ratio from unweighted mean (Simpson paradox check)', () => {
    const rows = [
      { codec: 'zstd', level: 3, bytes: 1000, c_bytes: 500, ratio: 2.0, c_time_s: 1, d_time_s: 1, c_mbps: 1, d_mbps: 1, verify_ok: true },
      { codec: 'zstd', level: 3, bytes: 100000, c_bytes: 10000, ratio: 10.0, c_time_s: 1, d_time_s: 1, c_mbps: 1, d_mbps: 1, verify_ok: true }
    ];
    const [sum] = CSV.summarizeByCodec(rows, false);
    assert.equal(sum.ratio, 6.0); // unweighted mean = (2 + 10) / 2
    assert.ok(Math.abs(sum.weighted_ratio - (101000 / 10500)) < 1e-9); // ~9.619x true aggregate ratio
  });
});
