/**
 * Pure DOM/SVG Chart & Chessboard Renderer.
 * Uses document.createElementNS + textContent + replaceChildren exclusively (ZERO innerHTML).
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
  root.JEES_CHARTS = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (chess) {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';

  // Okabe-Ito-inspired colorblind-friendly palette
  const CODEC_PALETTE = [
    { color: '#22d3ee', shape: 'circle' },
    { color: '#f59e0b', shape: 'square' },
    { color: '#a78bfa', shape: 'diamond' },
    { color: '#10b981', shape: 'triangle' },
    { color: '#fb7185', shape: 'circle' },
    { color: '#60a5fa', shape: 'square' },
    { color: '#facc15', shape: 'diamond' },
    { color: '#e879f9', shape: 'triangle' }
  ];

  function el(tag, attrs, text) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== null && v !== undefined) node.setAttribute(k, String(v));
      }
    }
    if (text !== undefined && text !== null) {
      node.textContent = String(text);
    }
    return node;
  }

  function htmlEl(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function fmtNum(v, d) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return 'n/a';
    return v.toFixed(d === undefined ? 2 : d);
  }

  function codecStyleMap(rows) {
    const map = new Map();
    const codecs = [];
    for (const r of rows) {
      const name = String(r.codec || 'unknown');
      if (!map.has(name)) {
        map.set(name, CODEC_PALETTE[codecs.length % CODEC_PALETTE.length]);
        codecs.push(name);
      }
    }
    return map;
  }

  function drawMarker(shape, cx, cy, r, fill, stroke, strokeWidth) {
    if (shape === 'square') {
      return el('rect', {
        x: cx - r, y: cy - r, width: r * 2, height: r * 2, rx: 1.5,
        fill, stroke, 'stroke-width': strokeWidth
      });
    }
    if (shape === 'diamond') {
      const d = r * 1.28;
      return el('polygon', {
        points: `${cx},${cy - d} ${cx + d},${cy} ${cx},${cy + d} ${cx - d},${cy}`,
        fill, stroke, 'stroke-width': strokeWidth
      });
    }
    if (shape === 'triangle') {
      const h = r * 1.28;
      return el('polygon', {
        points: `${cx},${cy - h} ${cx + h},${cy + h * 0.85} ${cx - h},${cy + h * 0.85}`,
        fill, stroke, 'stroke-width': strokeWidth
      });
    }
    return el('circle', {
      cx, cy, r, fill, stroke, 'stroke-width': strokeWidth
    });
  }

  function niceTicks(min, max, count) {
    if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
    if (min === max) return [min];
    const span = max - min;
    const step0 = span / Math.max(count, 2);
    const mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const err = step0 / mag;
    let step = mag;
    if (err >= 5) step = 5 * mag;
    else if (err >= 2) step = 2 * mag;
    const start = Math.ceil(min / step) * step;
    const ticks = [];
    for (let v = start; v <= max + step * 1e-6; v += step) {
      ticks.push(Number(v.toPrecision(10)));
    }
    return ticks;
  }

  function logTicks(min, max) {
    if (min <= 0 || max <= 0) return [];
    const eMin = Math.floor(Math.log10(min));
    const eMax = Math.ceil(Math.log10(max));
    const ticks = [];
    for (let e = eMin; e <= eMax; e++) {
      for (const m of [1, 2, 5]) {
        const val = m * Math.pow(10, e);
        if (val >= min * 0.99 && val <= max * 1.01) ticks.push(val);
      }
    }
    return ticks;
  }

  function formatTick(v) {
    if (Math.abs(v) >= 1000) return v.toFixed(0);
    if (Math.abs(v) >= 10) return Number(v.toFixed(1)).toString();
    return Number(v.toFixed(2)).toString();
  }

  /**
   * Render interactive SVG Pareto scatter plot with tooltips, legend, gridlines, and frontier staircase.
   */
  function renderParetoScatter(container, opts) {
    const rows = opts.rows || [];
    const frontier = opts.frontier || [];
    const frontierSet = opts.frontierSet || new Set(frontier);
    const xKey = opts.xKey || 'c_mbps';
    const yKey = opts.yKey || 'ratio';
    const xLabel = opts.xLabel || 'Throughput (MB/s)';
    const yLabel = opts.yLabel || 'Compression Ratio (bytes / c_bytes)';
    const title = opts.title || 'Pareto Frontier';
    const logX = Boolean(opts.logX);

    container.replaceChildren();

    const valid = rows.filter((r) =>
      typeof r[xKey] === 'number' && Number.isFinite(r[xKey]) &&
      typeof r[yKey] === 'number' && Number.isFinite(r[yKey]) &&
      (!logX || r[xKey] > 0)
    );

    if (valid.length === 0) {
      container.appendChild(htmlEl('div', 'empty-state', 'No valid numeric points to plot.'));
      return;
    }

    const W = 560;
    const H = 310;
    const P = { l: 60, r: 22, t: 32, b: 48 };
    const innerW = W - P.l - P.r;
    const innerH = H - P.t - P.b;

    let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
    for (const r of valid) {
      const xv = r[xKey];
      const yv = r[yKey];
      if (xv < xMin) xMin = xv;
      if (xv > xMax) xMax = xv;
      if (yv < yMin) yMin = yv;
      if (yv > yMax) yMax = yv;
    }

    const xPad = logX ? 0 : (xMax - xMin || xMax || 1) * 0.1;
    const yPad = (yMax - yMin || yMax || 1) * 0.12;
    const domXMin = logX ? xMin * 0.78 : Math.max(0, xMin - xPad);
    const domXMax = logX ? xMax * 1.28 : xMax + xPad;
    const domYMin = Math.max(0, yMin - yPad);
    const domYMax = yMax + yPad;

    const mapX = (x) => {
      if (logX) {
        const lx = Math.log10(x);
        const l0 = Math.log10(domXMin);
        const l1 = Math.log10(domXMax);
        return P.l + ((lx - l0) / (l1 - l0 || 1)) * innerW;
      }
      return P.l + ((x - domXMin) / (domXMax - domXMin || 1)) * innerW;
    };
    const mapY = (y) => P.t + innerH - ((y - domYMin) / (domYMax - domYMin || 1)) * innerH;

    const wrap = htmlEl('div', 'chart-wrap');
    const svg = el('svg', {
      viewBox: `0 0 ${W} ${H}`,
      class: 'jees-svg-chart',
      role: 'img',
      'aria-label': `${title}: ${valid.length} points, ${frontier.length} Pareto-optimal.`
    });

    // Title
    svg.appendChild(el('text', {
      x: P.l, y: 18, class: 'chart-title'
    }, title));
    svg.appendChild(el('text', {
      x: W - P.r, y: 18, 'text-anchor': 'end', class: 'chart-subtitle'
    }, `${frontier.length} Pareto-optimal / ${valid.length} pts`));

    // Gridlines + ticks
    const yTicks = niceTicks(domYMin, domYMax, 5);
    for (const yt of yTicks) {
      const py = mapY(yt);
      svg.appendChild(el('line', { x1: P.l, y1: py, x2: W - P.r, y2: py, class: 'chart-grid' }));
      svg.appendChild(el('text', { x: P.l - 8, y: py + 4, 'text-anchor': 'end', class: 'chart-tick' }, formatTick(yt)));
    }

    const xTicks = logX ? logTicks(domXMin, domXMax) : niceTicks(domXMin, domXMax, 5);
    for (const xt of xTicks) {
      const px = mapX(xt);
      if (px < P.l - 1 || px > W - P.r + 1) continue;
      svg.appendChild(el('line', { x1: px, y1: P.t, x2: px, y2: H - P.b, class: 'chart-grid' }));
      svg.appendChild(el('text', { x: px, y: H - P.b + 16, 'text-anchor': 'middle', class: 'chart-tick' }, formatTick(xt)));
    }

    // Axes
    svg.appendChild(el('line', { x1: P.l, y1: P.t, x2: P.l, y2: H - P.b, class: 'chart-axis' }));
    svg.appendChild(el('line', { x1: P.l, y1: H - P.b, x2: W - P.r, y2: H - P.b, class: 'chart-axis' }));

    // Axis labels
    svg.appendChild(el('text', {
      x: P.l + innerW / 2, y: H - 10, 'text-anchor': 'middle', class: 'chart-axis-label'
    }, logX ? `${xLabel} [log₁₀]` : xLabel));
    svg.appendChild(el('text', {
      x: 15, y: P.t + innerH / 2, 'text-anchor': 'middle',
      transform: `rotate(-90 15 ${P.t + innerH / 2})`, class: 'chart-axis-label'
    }, yLabel));

    // Frontier staircase polyline (ascending x, descending y)
    const fSorted = frontier
      .filter((r) => typeof r[xKey] === 'number' && typeof r[yKey] === 'number' && (!logX || r[xKey] > 0))
      .slice()
      .sort((a, b) => (a[xKey] - b[xKey]) || (b[yKey] - a[yKey]));

    if (fSorted.length >= 2) {
      const pts = [];
      for (let i = 0; i < fSorted.length; i++) {
        const px = mapX(fSorted[i][xKey]);
        const py = mapY(fSorted[i][yKey]);
        if (i > 0) {
          // Step horizontal to next x at previous y, then down to next y
          const prevY = mapY(fSorted[i - 1][yKey]);
          pts.push(`${px.toFixed(1)},${prevY.toFixed(1)}`);
        }
        pts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
      }
      svg.appendChild(el('polyline', {
        points: pts.join(' '),
        class: 'pareto-line'
      }));
    }

    const styleMap = codecStyleMap(valid);
    const tooltip = htmlEl('div', 'chart-tooltip hidden');
    tooltip.setAttribute('role', 'status');

    function showTooltip(evt, r, isOpt) {
      const lines = [];
      const titleLine = r.file ? `${r.codec}_L${r.level ?? '?'} · ${r.file}` : `${r.key || r.codec}`;
      lines.push(titleLine + (isOpt ? ' ★ PARETO' : ''));
      lines.push(`Ratio: ${fmtNum(r[yKey], 3)}×`);
      lines.push(`Speed: ${fmtNum(r[xKey], 2)} MB/s`);
      if (r.bytes != null && r.c_bytes != null) {
        lines.push(`Size: ${r.bytes.toLocaleString()} → ${r.c_bytes.toLocaleString()} B`);
      } else if (r.count != null) {
        lines.push(`Files: ${r.count} | Space saved: ${fmtNum(r.space_saving_pct, 1)}%`);
      }
      if (r._ratio_mismatch) {
        lines.push(`⚠ Ratio drift vs exact: ${r._ratio_delta >= 0 ? '+' : ''}${fmtNum(r._ratio_delta, 4)}`);
      }

      tooltip.replaceChildren();
      lines.forEach((txt, i) => {
        tooltip.appendChild(htmlEl('div', i === 0 ? 'tt-head' : 'tt-line', txt));
      });
      tooltip.classList.remove('hidden');

      const rect = wrap.getBoundingClientRect();
      const targetRect = evt.currentTarget.getBoundingClientRect();
      const left = Math.min(
        Math.max(8, targetRect.left - rect.left + 12),
        Math.max(8, rect.width - 210)
      );
      const top = Math.max(8, targetRect.top - rect.top - 78);
      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${top}px`;
    }

    function hideTooltip() {
      tooltip.classList.add('hidden');
    }

    // Draw dominated points first, then Pareto-optimal points on top
    const ordered = valid.slice().sort((a, b) => Number(frontierSet.has(a)) - Number(frontierSet.has(b)));
    for (const r of ordered) {
      const cx = mapX(r[xKey]);
      const cy = mapY(r[yKey]);
      const st = styleMap.get(String(r.codec || 'unknown'));
      const isOpt = frontierSet.has(r);

      const g = el('g', {
        class: isOpt ? 'scatter-pt pareto-pt' : 'scatter-pt',
        tabindex: '0',
        role: 'button',
        'aria-label': `${r.codec || ''} level ${r.level ?? ''}: ratio ${fmtNum(r[yKey], 3)}, throughput ${fmtNum(r[xKey], 2)} MB/s${isOpt ? ', Pareto optimal' : ''}`
      });

      if (isOpt) {
        g.appendChild(el('circle', {
          cx, cy, r: 9.5, fill: st.color, 'fill-opacity': '0.18',
          stroke: '#10b981', 'stroke-width': '1.4', 'stroke-dasharray': '2.5 2'
        }));
      }

      const marker = drawMarker(
        st.shape, cx, cy, isOpt ? 5.2 : 4.1,
        st.color, isOpt ? '#f8fafc' : '#0b0f17', isOpt ? 1.5 : 1
      );
      g.appendChild(marker);

      if (isOpt) {
        g.appendChild(el('text', {
          x: cx, y: cy - 12, 'text-anchor': 'middle', class: 'pt-label'
        }, `${r.codec} L${r.level ?? ''}`));
      }

      g.addEventListener('mouseenter', (e) => showTooltip(e, r, isOpt));
      g.addEventListener('focus', (e) => showTooltip(e, r, isOpt));
      g.addEventListener('mouseleave', hideTooltip);
      g.addEventListener('blur', hideTooltip);

      svg.appendChild(g);
    }

    wrap.appendChild(svg);
    wrap.appendChild(tooltip);

    // Accessible legend
    const legend = htmlEl('div', 'chart-legend');
    for (const [codec, st] of styleMap.entries()) {
      const item = htmlEl('span', 'legend-item');
      const sw = htmlEl('span', 'legend-swatch');
      sw.style.backgroundColor = st.color;
      item.appendChild(sw);
      item.appendChild(document.createTextNode(codec));
      legend.appendChild(item);
    }
    const pItem = htmlEl('span', 'legend-item');
    pItem.appendChild(htmlEl('span', 'legend-pareto-line'));
    pItem.appendChild(document.createTextNode('Pareto Frontier'));
    legend.appendChild(pItem);

    container.appendChild(wrap);
    container.appendChild(legend);
  }

  /**
   * Horizontal KV-cache dtype memory comparison bar chart with budget line.
   */
  function renderKvBarChart(container, rows, budgetGiB) {
    container.replaceChildren();
    if (!rows || rows.length === 0) return;

    const W = 560;
    const H = 220;
    const P = { l: 96, r: 74, t: 28, b: 36 };
    const innerW = W - P.l - P.r;
    const innerH = H - P.t - P.b;

    const maxRow = Math.max(...rows.map((r) => r.allocatedGiB), 0.0001);
    const maxVal = Math.max(maxRow, Number(budgetGiB) > 0 && Number(budgetGiB) <= maxRow * 1.4 ? Number(budgetGiB) : 0) * 1.1;

    const svg = el('svg', {
      viewBox: `0 0 ${W} ${H}`,
      class: 'jees-svg-chart',
      role: 'img',
      'aria-label': 'KV-cache memory footprint comparison across precision dtypes'
    });

    svg.appendChild(el('text', { x: P.l, y: 18, class: 'chart-title' }, 'Allocated KV-Cache Footprint by Dtype (GiB)'));

    const ticks = niceTicks(0, maxVal, 4);
    for (const t of ticks) {
      const x = P.l + (t / maxVal) * innerW;
      svg.appendChild(el('line', { x1: x, y1: P.t, x2: x, y2: H - P.b, class: 'chart-grid' }));
      svg.appendChild(el('text', { x, y: H - P.b + 15, 'text-anchor': 'middle', class: 'chart-tick' }, formatTick(t)));
    }

    const rowH = innerH / rows.length;
    rows.forEach((r, idx) => {
      const y = P.t + idx * rowH + rowH * 0.2;
      const bh = rowH * 0.6;
      const effW = (r.effectiveGiB / maxVal) * innerW;
      const wasteW = ((r.allocatedGiB - r.effectiveGiB) / maxVal) * innerW;

      svg.appendChild(el('text', {
        x: P.l - 8, y: y + bh / 2 + 4, 'text-anchor': 'end', class: 'chart-label-strong'
      }, r.label));

      svg.appendChild(el('rect', {
        x: P.l, y, width: Math.max(effW, 1.5), height: bh, rx: 4, fill: r.color, 'fill-opacity': 0.88
      }));
      if (wasteW > 0.5) {
        svg.appendChild(el('rect', {
          x: P.l + effW, y, width: wasteW, height: bh, rx: 2,
          fill: '#f59e0b', 'fill-opacity': 0.55
        }));
      }

      const txt = r.allocatedGiB >= 0.1 ? `${r.allocatedGiB.toFixed(2)} GiB` : `${r.allocatedMiB.toFixed(1)} MiB`;
      svg.appendChild(el('text', {
        x: P.l + effW + wasteW + 6, y: y + bh / 2 + 4, class: 'chart-tick'
      }, txt));
    });

    if (Number(budgetGiB) > 0 && Number(budgetGiB) <= maxVal) {
      const bx = P.l + (Number(budgetGiB) / maxVal) * innerW;
      svg.appendChild(el('line', {
        x1: bx, y1: P.t - 2, x2: bx, y2: H - P.b,
        stroke: '#f59e0b', 'stroke-width': 1.8, 'stroke-dasharray': '5 3'
      }));
      svg.appendChild(el('text', {
        x: bx, y: H - 6, 'text-anchor': 'middle', fill: '#f59e0b', class: 'chart-tick'
      }, `Budget ${budgetGiB} GiB`));
    }

    container.appendChild(svg);
  }

  /**
   * Log-X context-length scaling line chart (FP32, FP16/BF16, FP8/INT8, INT4).
   */
  function renderKvScalingChart(container, curve, budgetGiB) {
    container.replaceChildren();
    if (!curve || curve.length < 2) return;

    const W = 560;
    const H = 250;
    const P = { l: 58, r: 78, t: 30, b: 44 };
    const innerW = W - P.l - P.r;
    const innerH = H - P.t - P.b;

    const series = [
      { key: 'FP32', label: 'FP32', color: '#f43f5e' },
      { key: 'FP16', label: 'FP16/BF16', color: '#38bdf8' },
      { key: 'FP8', label: 'FP8/INT8', color: '#10b981' },
      { key: 'INT4', label: 'INT4', color: '#a78bfa' }
    ];

    const lMin = Math.log2(curve[0].seqLen);
    const lMax = Math.log2(curve[curve.length - 1].seqLen);
    let yMax = 0;
    for (const pt of curve) {
      for (const s of series) {
        if (pt[s.key] > yMax) yMax = pt[s.key];
      }
    }
    yMax = Math.max(yMax, 0.0001) * 1.08;

    const mapX = (seq) => P.l + ((Math.log2(seq) - lMin) / (lMax - lMin || 1)) * innerW;
    const mapY = (gib) => P.t + innerH - (gib / yMax) * innerH;

    const svg = el('svg', {
      viewBox: `0 0 ${W} ${H}`,
      class: 'jees-svg-chart',
      role: 'img',
      'aria-label': 'KV-cache context length scaling from 512 to 131k tokens'
    });

    svg.appendChild(el('text', { x: P.l, y: 18, class: 'chart-title' }, 'Context-Length Scaling (GiB vs Sequence Tokens)'));

    const yTicks = niceTicks(0, yMax, 4);
    for (const yt of yTicks) {
      const py = mapY(yt);
      svg.appendChild(el('line', { x1: P.l, y1: py, x2: W - P.r, y2: py, class: 'chart-grid' }));
      svg.appendChild(el('text', { x: P.l - 7, y: py + 4, 'text-anchor': 'end', class: 'chart-tick' }, formatTick(yt)));
    }

    for (const pt of curve) {
      const px = mapX(pt.seqLen);
      svg.appendChild(el('line', { x1: px, y1: P.t, x2: px, y2: H - P.b, class: 'chart-grid' }));
      const lbl = pt.seqLen >= 1024 ? `${pt.seqLen / 1024}k` : String(pt.seqLen);
      svg.appendChild(el('text', { x: px, y: H - P.b + 15, 'text-anchor': 'middle', class: 'chart-tick' }, lbl));
    }

    svg.appendChild(el('line', { x1: P.l, y1: P.t, x2: P.l, y2: H - P.b, class: 'chart-axis' }));
    svg.appendChild(el('line', { x1: P.l, y1: H - P.b, x2: W - P.r, y2: H - P.b, class: 'chart-axis' }));
    svg.appendChild(el('text', { x: P.l + innerW / 2, y: H - 8, 'text-anchor': 'middle', class: 'chart-axis-label' }, 'Sequence Length (tokens, log₂ scale)'));

    if (Number(budgetGiB) > 0 && Number(budgetGiB) <= yMax) {
      const by = mapY(Number(budgetGiB));
      svg.appendChild(el('line', {
        x1: P.l, y1: by, x2: W - P.r, y2: by,
        stroke: '#f59e0b', 'stroke-width': 1.5, 'stroke-dasharray': '5 3'
      }));
      svg.appendChild(el('text', {
        x: P.l + 6, y: by - 4, fill: '#f59e0b', class: 'chart-tick'
      }, `Budget ${budgetGiB} GiB`));
    }

    for (const s of series) {
      const pts = curve.map((pt) => `${mapX(pt.seqLen).toFixed(1)},${mapY(pt[s.key]).toFixed(1)}`).join(' ');
      svg.appendChild(el('polyline', {
        points: pts, fill: 'none', stroke: s.color, 'stroke-width': 2.2
      }));
      const last = curve[curve.length - 1];
      svg.appendChild(el('circle', {
        cx: mapX(last.seqLen), cy: mapY(last[s.key]), r: 3.4, fill: s.color
      }));
      svg.appendChild(el('text', {
        x: W - P.r + 6, y: mapY(last[s.key]) + 4, fill: s.color, class: 'chart-tick-bold'
      }, s.label));
    }

    container.appendChild(svg);
  }

  /**
   * Crisp semicircular SVG gauge (0..1 normalized).
   */
  function renderSvgGauge(container, opts) {
    container.replaceChildren();
    const norm = Math.max(0, Math.min(1, Number(opts.norm) || 0));
    const displayValue = opts.displayValue !== undefined ? opts.displayValue : norm.toFixed(3);
    const label = opts.label || 'Metric';
    const sublabel = opts.sublabel || '';
    const color = opts.color || '#22d3ee';

    const W = 190, H = 124, cx = 95, cy = 96, R = 68;
    const svg = el('svg', {
      viewBox: `0 0 ${W} ${H}`,
      class: 'jees-gauge-svg',
      role: 'img',
      'aria-label': `${label}: ${displayValue}`
    });

    // Background arc (π to 2π)
    svg.appendChild(el('path', {
      d: `M ${cx - R} ${cy} A ${R} ${R} 0 0 1 ${cx + R} ${cy}`,
      fill: 'none', class: 'gauge-track', 'stroke-width': 12, 'stroke-linecap': 'round'
    }));

    if (norm > 0.001) {
      const ang = Math.PI + norm * Math.PI;
      const ex = cx + R * Math.cos(ang);
      const ey = cy + R * Math.sin(ang);
      svg.appendChild(el('path', {
        d: `M ${cx - R} ${cy} A ${R} ${R} 0 0 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`,
        fill: 'none', stroke: color, 'stroke-width': 12, 'stroke-linecap': 'round'
      }));
    }

    const nAng = Math.PI + norm * Math.PI;
    svg.appendChild(el('line', {
      x1: cx, y1: cy,
      x2: (cx + (R - 14) * Math.cos(nAng)).toFixed(2),
      y2: (cy + (R - 14) * Math.sin(nAng)).toFixed(2),
      class: 'gauge-needle', 'stroke-width': 2.2, 'stroke-linecap': 'round'
    }));
    svg.appendChild(el('circle', { cx, cy, r: 4, fill: color }));
    svg.appendChild(el('text', { x: cx, y: cy - 18, 'text-anchor': 'middle', class: 'gauge-val' }, displayValue));
    svg.appendChild(el('text', { x: cx, y: H - 8, 'text-anchor': 'middle', class: 'gauge-label' }, label));
    if (sublabel) {
      svg.appendChild(el('text', { x: cx, y: 14, 'text-anchor': 'middle', class: 'gauge-sub' }, sublabel));
    }

    container.appendChild(svg);
  }

  /**
   * Clickable Material Balance sparkline across the FEN sequence.
   */
  function renderMaterialSparkline(container, evals, activeIdx, onSelect) {
    container.replaceChildren();
    if (!evals || evals.length === 0) return;

    const W = 560, H = 128;
    const P = { l: 42, r: 18, t: 22, b: 26 };
    const innerW = W - P.l - P.r;
    const innerH = H - P.t - P.b;

    const absMax = Math.max(2, ...evals.map((v) => Math.abs(v)));
    const mapX = (i) => evals.length === 1 ? P.l + innerW / 2 : P.l + (i / (evals.length - 1)) * innerW;
    const mapY = (v) => P.t + innerH / 2 - (v / absMax) * (innerH / 2) * 0.88;

    const svg = el('svg', {
      viewBox: `0 0 ${W} ${H}`,
      class: 'jees-svg-chart',
      role: 'img',
      'aria-label': `Material balance trajectory across ${evals.length} positions`
    });

    svg.appendChild(el('text', { x: P.l, y: 14, class: 'chart-title' }, 'Material Balance Trajectory (White − Black)'));

    const y0 = mapY(0);
    svg.appendChild(el('line', { x1: P.l, y1: y0, x2: W - P.r, y2: y0, stroke: '#64748b', 'stroke-dasharray': '4 3', 'stroke-width': 1 }));
    svg.appendChild(el('text', { x: P.l - 6, y: y0 + 4, 'text-anchor': 'end', class: 'chart-tick' }, '0'));
    svg.appendChild(el('text', { x: P.l - 6, y: mapY(absMax) + 4, 'text-anchor': 'end', class: 'chart-tick' }, `+${absMax.toFixed(0)}`));
    svg.appendChild(el('text', { x: P.l - 6, y: mapY(-absMax) + 4, 'text-anchor': 'end', class: 'chart-tick' }, `-${absMax.toFixed(0)}`));

    if (evals.length >= 2) {
      const pts = evals.map((v, i) => `${mapX(i).toFixed(1)},${mapY(v).toFixed(1)}`).join(' ');
      svg.appendChild(el('polyline', {
        points: pts, fill: 'none', stroke: '#22d3ee', 'stroke-width': 2.2
      }));
    }

    evals.forEach((v, i) => {
      const cx = mapX(i);
      const cy = mapY(v);
      const active = i === activeIdx;
      const g = el('g', {
        class: 'spark-pt', tabindex: '0', role: 'button',
        'aria-label': `Jump to ply ${i}, material ${v >= 0 ? '+' : ''}${v.toFixed(2)}`
      });
      g.appendChild(el('circle', {
        cx, cy, r: active ? 6 : 3.8,
        fill: active ? '#f59e0b' : '#22d3ee',
        stroke: '#0b0f17', 'stroke-width': 1.5
      }));
      if (active) {
        g.appendChild(el('text', { x: cx, y: cy - 9, 'text-anchor': 'middle', class: 'pt-label' }, `${v >= 0 ? '+' : ''}${v.toFixed(2)}`));
      }
      if (typeof onSelect === 'function') {
        g.addEventListener('click', () => onSelect(i));
        g.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(i);
          }
        });
      }
      svg.appendChild(g);
    });

    svg.appendChild(el('text', { x: P.l + innerW / 2, y: H - 6, 'text-anchor': 'middle', class: 'chart-tick' }, 'Click any node to inspect that position'));
    container.appendChild(svg);
  }

  /**
   * Inline SVG chessboard with coordinates, diff highlights, attack heatmaps,
   * and optional Qchess split-move superposition overlays & arrows.
   */
  function renderChessBoard(container, state, opts) {
    container.replaceChildren();
    if (!state) {
      container.appendChild(htmlEl('div', 'empty-state', 'No valid FEN loaded.'));
      return;
    }
    const o = opts || {};
    const changedSet = o.changedSet || new Set();
    const heatmapMode = o.heatmapMode || 'none'; // 'none' | 'white' | 'black' | 'net'
    const attackMaps = heatmapMode !== 'none' ? chess.computeAttackMaps(state.board) : null;
    const superposition = o.superposition || null;
    const label = o.label || `Chessboard ${state.turn === 'w' ? 'White' : 'Black'} to move`;

    const SQ = 42;
    const PAD = 20;
    const SIZE = SQ * 8 + PAD * 2;
    const svg = el('svg', {
      viewBox: `0 0 ${SIZE} ${SIZE}`,
      class: 'jees-board-svg',
      role: 'img',
      'aria-label': label
    });

    // Outer frame
    svg.appendChild(el('rect', {
      x: PAD - 2, y: PAD - 2, width: SQ * 8 + 4, height: SQ * 8 + 4, rx: 4,
      fill: '#0f172a', stroke: '#334155', 'stroke-width': 1.5
    }));

    // Coordinates
    for (let i = 0; i < 8; i++) {
      svg.appendChild(el('text', {
        x: PAD + i * SQ + SQ / 2, y: SIZE - 4, 'text-anchor': 'middle', class: 'board-coord'
      }, chess.FILES[i]));
      svg.appendChild(el('text', {
        x: 9, y: PAD + i * SQ + SQ / 2 + 4, 'text-anchor': 'middle', class: 'board-coord'
      }, String(8 - i)));
    }

    // Squares + Heatmap + Diff + Pieces
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const x = PAD + c * SQ;
        const y = PAD + r * SQ;
        const sqAlg = chess.sqToAlgebraic(r, c);
        const light = (r + c) % 2 === 0;

        svg.appendChild(el('rect', {
          x, y, width: SQ, height: SQ,
          class: light ? 'sq-light' : 'sq-dark'
        }));

        // Attack heatmap overlay
        if (attackMaps) {
          let val = 0;
          let color = '#22d3ee';
          if (heatmapMode === 'white') {
            val = attackMaps.white[r][c];
            color = '#22d3ee';
          } else if (heatmapMode === 'black') {
            val = attackMaps.black[r][c];
            color = '#f43f5e';
          } else if (heatmapMode === 'net') {
            val = attackMaps.net[r][c];
            color = val > 0 ? '#10b981' : '#f43f5e';
          }
          if (val !== 0) {
            const alpha = Math.min(0.68, 0.14 + Math.abs(val) * 0.14);
            svg.appendChild(el('rect', {
              x, y, width: SQ, height: SQ, fill: color, 'fill-opacity': alpha.toFixed(2)
            }));
            svg.appendChild(el('text', {
              x: x + SQ - 3, y: y + 10, 'text-anchor': 'end', class: 'heat-badge'
            }, val > 0 && heatmapMode === 'net' ? `+${val}` : String(val)));
          }
        }

        // Diff highlight ring
        if (changedSet.has(sqAlg)) {
          svg.appendChild(el('rect', {
            x: x + 1.5, y: y + 1.5, width: SQ - 3, height: SQ - 3,
            fill: '#f59e0b', 'fill-opacity': '0.28',
            stroke: '#f59e0b', 'stroke-width': 2.2
          }));
        }

        // Superposition occupancy probability rendering
        if (superposition) {
          const dist = superposition.squareDistributions[r][c];
          const entries = Object.entries(dist)
            .filter(([k]) => k !== 'empty')
            .sort((a, b) => b[1] - a[1]);
          const isTarget = superposition.movedTargets.has(sqAlg);

          if (entries.length > 0) {
            const [topPiece, topProb] = entries[0];
            if (isTarget) {
              svg.appendChild(el('rect', {
                x: x + 1, y: y + 1, width: SQ - 2, height: SQ - 2,
                fill: '#a78bfa', 'fill-opacity': (0.18 + topProb * 0.42).toFixed(2),
                stroke: '#a78bfa', 'stroke-width': 1.8
              }));
            }
            const glyph = chess.PIECE_GLYPHS[topPiece] || '';
            const isW = chess.isWhitePiece(topPiece);
            svg.appendChild(el('text', {
              x: x + SQ / 2, y: y + SQ / 2 + 10,
              'text-anchor': 'middle',
              class: isW ? 'piece-glyph piece-white' : 'piece-glyph piece-black',
              'fill-opacity': Math.max(0.32, topProb).toFixed(2)
            }, glyph));

            if (topProb < 0.999) {
              svg.appendChild(el('text', {
                x: x + SQ / 2, y: y + 10.5, 'text-anchor': 'middle', class: 'q-prob-badge'
              }, `${(topProb * 100).toFixed(0)}%`));
            }
          }
        } else {
          // Classical piece rendering
          const p = state.board[r][c];
          if (p) {
            const isW = chess.isWhitePiece(p);
            svg.appendChild(el('text', {
              x: x + SQ / 2, y: y + SQ / 2 + 10,
              'text-anchor': 'middle',
              class: isW ? 'piece-glyph piece-white' : 'piece-glyph piece-black'
            }, chess.PIECE_GLYPHS[p]));
          }
        }
      }
    }

    // Superposition split-move arrows
    if (superposition && superposition.branches.length > 0) {
      const defs = el('defs');
      const marker = el('marker', {
        id: 'qArrowHead', markerWidth: '6', markerHeight: '6',
        refX: '5', refY: '3', orient: 'auto'
      });
      marker.appendChild(el('path', { d: 'M0,0 L6,3 L0,6 Z', fill: '#22d3ee' }));
      defs.appendChild(marker);
      svg.appendChild(defs);

      for (const b of superposition.branches) {
        const fromSq = chess.algebraicToSq(b.from);
        const toSq = chess.algebraicToSq(b.to);
        if (!fromSq || !toSq) continue;
        svg.appendChild(el('line', {
          x1: PAD + fromSq.c * SQ + SQ / 2,
          y1: PAD + fromSq.r * SQ + SQ / 2,
          x2: PAD + toSq.c * SQ + SQ / 2,
          y2: PAD + toSq.r * SQ + SQ / 2,
          stroke: '#22d3ee',
          'stroke-width': (1.4 + b.probability * 3.8).toFixed(2),
          'stroke-opacity': (0.35 + b.probability * 0.55).toFixed(2),
          'marker-end': 'url(#qArrowHead)'
        }));
      }
    }

    container.appendChild(svg);
  }

  /**
   * Argand-plane complex phasor addition diagram for SU(2) transposition interference.
   */
  function renderPhasorDiagram(container, result) {
    container.replaceChildren();
    if (!result || !result.converges) return;

    const SIZE = 230, cx = 115, cy = 118, R = 82;
    const svg = el('svg', {
      viewBox: `0 0 ${SIZE} ${SIZE}`,
      class: 'jees-phasor-svg',
      role: 'img',
      'aria-label': `Complex amplitude phasor diagram for symmetric output port |out_+⟩, probability ${(result.probPlus * 100).toFixed(1)}%`
    });

    svg.appendChild(el('text', { x: cx, y: 16, 'text-anchor': 'middle', class: 'chart-title' }, 'Argand Plane: |out_+⟩ Amplitude'));
    svg.appendChild(el('circle', { cx, cy, r: R, fill: 'none', stroke: '#334155', 'stroke-width': 1.2, 'stroke-dasharray': '3 3' }));
    svg.appendChild(el('line', { x1: cx - R - 10, y1: cy, x2: cx + R + 10, y2: cy, class: 'chart-axis' }));
    svg.appendChild(el('line', { x1: cx, y1: cy - R - 10, x2: cx, y2: cy + R + 10, class: 'chart-axis' }));
    svg.appendChild(el('text', { x: cx + R + 13, y: cy + 4, class: 'chart-tick' }, 'Re'));
    svg.appendChild(el('text', { x: cx + 4, y: cy - R - 4, class: 'chart-tick' }, 'Im'));

    const [a0, a1] = result.outputComponents.plus;
    const sum = result.outPlus;

    const x0 = cx + a0.re * R;
    const y0 = cy - a0.im * R;
    const xs = cx + sum.re * R;
    const ys = cy - sum.im * R;

    // Path A vector from origin
    svg.appendChild(el('line', {
      x1: cx, y1: cy, x2: x0, y2: y0, stroke: '#22d3ee', 'stroke-width': 2.6, 'stroke-linecap': 'round'
    }));
    svg.appendChild(el('circle', { cx: x0, cy: y0, r: 3.5, fill: '#22d3ee' }));

    // Path B vector tip-to-tail
    svg.appendChild(el('line', {
      x1: x0, y1: y0, x2: xs, y2: ys, stroke: '#a78bfa', 'stroke-width': 2.6, 'stroke-linecap': 'round'
    }));
    svg.appendChild(el('circle', { cx: xs, cy: ys, r: 3.5, fill: '#a78bfa' }));

    // Resultant vector
    svg.appendChild(el('line', {
      x1: cx, y1: cy, x2: xs, y2: ys, stroke: '#f59e0b', 'stroke-width': 2.4, 'stroke-dasharray': '4 3', 'stroke-linecap': 'round'
    }));

    svg.appendChild(el('text', { x: cx, y: SIZE - 8, 'text-anchor': 'middle', class: 'chart-tick' }, `|out_+⟩² = ${(result.probPlus * 100).toFixed(1)}% · Σp = ${result.totalProbability.toFixed(6)}`));
    container.appendChild(svg);
  }

  return {
    renderParetoScatter,
    renderKvBarChart,
    renderKvScalingChart,
    renderSvgGauge,
    renderMaterialSparkline,
    renderChessBoard,
    renderPhasorDiagram
  };
});
