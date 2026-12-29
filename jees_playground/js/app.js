/**
 * JEES Qchess Multi-Modal Playground — UI Controller.
 * Strictly offline and file:// ready with zero unsafe HTML sinks and zero network requests.
 */
(function () {
  'use strict';

  const SAMPLES = window.JEES_SAMPLES;
  const CSV = window.JEES_CSV;
  const KV = window.JEES_KV;
  const CHESS = window.JEES_CHESS;
  const QCHESS = window.JEES_QCHESS;
  const CHARTS = window.JEES_CHARTS;

  const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
  const $ = (sel) => document.querySelector(sel);

  function h(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }

  let toastTimer = null;
  function showToast(msg, isError) {
    const toast = $('#statusToast');
    toast.textContent = msg;
    toast.classList.toggle('toast-error', Boolean(isError));
    toast.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.add('hidden'), 3800);
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function bindDropZone(zoneEl, inputEl, onText, expectedLabel) {
    function handleFile(file) {
      if (!file) return;
      if (file.size > MAX_UPLOAD_BYTES) {
        showToast(`${expectedLabel} exceeds 10 MiB limit.`, true);
        return;
      }
      file.text()
        .then((txt) => onText(txt, file.name))
        .catch((err) => showToast(`Failed to read file: ${err.message}`, true));
    }

    inputEl.addEventListener('change', (e) => {
      handleFile(e.target.files && e.target.files[0]);
      inputEl.value = '';
    });

    zoneEl.addEventListener('dragover', (e) => {
      e.preventDefault();
      zoneEl.classList.add('dragover');
    });
    zoneEl.addEventListener('dragleave', () => zoneEl.classList.remove('dragover'));
    zoneEl.addEventListener('drop', (e) => {
      e.preventDefault();
      zoneEl.classList.remove('dragover');
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      handleFile(file);
    });
    zoneEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        inputEl.click();
      }
    });
  }

  function renderKpis(container, items) {
    container.replaceChildren();
    for (const item of items) {
      const tile = h('div', 'kpi-tile');
      tile.appendChild(h('div', 'kpi-label', item.label));
      tile.appendChild(h('div', 'kpi-value', item.value));
      if (item.sub) tile.appendChild(h('div', 'kpi-sub', item.sub));
      container.appendChild(tile);
    }
  }

  function fmtNum(v, d) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return 'n/a';
    return v.toFixed(d === undefined ? 2 : d);
  }

  // ===================== THEME & TABS =====================
  const themeToggle = $('#themeToggle');
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    themeToggle.textContent = theme === 'dark' ? '☀ Light' : '☾ Dark';
    try {
      localStorage.setItem('jees_theme', theme);
    } catch (_) {
      // ignore storage restrictions on file:// or private mode
    }
  }

  let initialTheme = 'dark';
  try {
    const saved = localStorage.getItem('jees_theme');
    if (saved === 'light' || saved === 'dark') {
      initialTheme = saved;
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
      initialTheme = 'light';
    }
  } catch (_) {
    initialTheme = 'dark';
  }
  applyTheme(initialTheme);

  themeToggle.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  });

  const tabButtons = Array.from(document.querySelectorAll('.tab'));
  const panels = {
    compression: $('#panel-compression'),
    kv: $('#panel-kv'),
    chess: $('#panel-chess'),
    qchess: $('#panel-qchess')
  };
  let activeTab = 'compression';

  function switchTab(tabId) {
    if (!panels[tabId]) return;
    activeTab = tabId;
    for (const btn of tabButtons) {
      const match = btn.dataset.tab === tabId;
      btn.classList.toggle('active', match);
      btn.setAttribute('aria-selected', match ? 'true' : 'false');
    }
    for (const [id, panel] of Object.entries(panels)) {
      const match = id === tabId;
      panel.classList.toggle('active', match);
      panel.classList.toggle('hidden', !match);
    }
  }

  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.addEventListener('keydown', (e) => {
    const tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === '1') switchTab('compression');
    else if (e.key === '2') switchTab('kv');
    else if (e.key === '3') switchTab('chess');
    else if (e.key === '4') switchTab('qchess');
    else if (e.key === 't' || e.key === 'T') themeToggle.click();
    else if (activeTab === 'chess' && e.key === 'ArrowLeft') $('#btnPrevPos').click();
    else if (activeTab === 'chess' && e.key === 'ArrowRight') $('#btnNextPos').click();
  });

  // ===================== LAB 1: COMPRESSION PARETO =====================
  const csvState = {
    raw: '',
    parsed: null,
    sortCol: 'ratio',
    sortDir: 'desc',
    codecFilter: 'all'
  };

  function loadCsvText(text, sourceLabel) {
    try {
      const parsed = CSV.parseCompressionCSV(text);
      csvState.raw = text;
      csvState.parsed = parsed;
      csvState.codecFilter = 'all';
      $('#csvTextarea').value = text;

      const codecs = Array.from(new Set(parsed.rows.map((r) => String(r.codec || 'unknown')))).sort();
      const filterSel = $('#csvCodecFilter');
      filterSel.replaceChildren(h('option', '', 'All codecs'));
      filterSel.options[0].value = 'all';
      for (const c of codecs) {
        const opt = h('option', '', c);
        opt.value = c;
        filterSel.appendChild(opt);
      }

      renderCsvLab();
      if (sourceLabel) showToast(`Loaded ${sourceLabel} (${parsed.rows.length} rows).`);
    } catch (err) {
      showToast(`CSV parse error: ${err.message}`, true);
    }
  }

  function renderCsvLab() {
    if (!csvState.parsed) return;
    const { header, rows, warnings, audit } = csvState.parsed;
    const logX = $('#csvLogScale').checked;
    const aggMode = $('#csvAggregateMode').checked;
    const showUnverified = $('#csvShowUnverified').checked;
    const codecFilter = csvState.codecFilter;

    // Audit Banner
    const banner = $('#csvAuditBanner');
    if (warnings.length > 0) {
      banner.className = 'audit-banner';
      banner.textContent = warnings.map((w) => `• ${w}`).join('\n');
    } else {
      banner.className = 'audit-banner audit-ok';
      banner.textContent = `✓ Integrity Audit passed: all ${audit.verifiedRows} rows verified with exact ratio consistency (<0.05% drift).`;
    }

    const verifiedRows = rows.filter((r) =>
      r.verify_ok === true && (codecFilter === 'all' || String(r.codec) === codecFilter)
    );
    const summaries = CSV.summarizeByCodec(
      codecFilter === 'all' ? rows : rows.filter((r) => String(r.codec) === codecFilter),
      false
    );

    const chartPoints = aggMode
      ? summaries.map((s) => ({
        ...s,
        ratio: s.weighted_ratio,
        c_mbps: s.weighted_c_mbps,
        d_mbps: s.weighted_d_mbps
      }))
      : verifiedRows;

    const pComp = CSV.computeParetoFrontier(chartPoints, 'c_mbps', 'ratio');
    const pDecomp = CSV.computeParetoFrontier(chartPoints, 'd_mbps', 'ratio');

    const bestRatio = verifiedRows.reduce((m, r) => (r.ratio !== null && r.ratio > m ? r.ratio : m), 0);
    const bestComp = verifiedRows.reduce((m, r) => (r.c_mbps !== null && r.c_mbps > m ? r.c_mbps : m), 0);
    const bestDecomp = verifiedRows.reduce((m, r) => (r.d_mbps !== null && r.d_mbps > m ? r.d_mbps : m), 0);

    renderKpis($('#csvKpis'), [
      { label: 'Verified Rows', value: `${audit.verifiedRows} / ${audit.totalRows}`, sub: audit.failedRows ? `${audit.failedRows} failed verify` : 'All verified' },
      { label: 'Max Ratio', value: bestRatio ? `${bestRatio.toFixed(3)}×` : 'n/a', sub: bestRatio ? `${((1 - 1 / bestRatio) * 100).toFixed(1)}% saved` : '' },
      { label: 'Peak Comp Speed', value: bestComp ? `${bestComp.toFixed(1)} MB/s` : 'n/a', sub: `${pComp.frontier.length} Pareto-optimal` },
      { label: 'Peak Decomp Speed', value: bestDecomp ? `${bestDecomp.toFixed(1)} MB/s` : 'n/a', sub: `${pDecomp.frontier.length} Pareto-optimal` }
    ]);

    CHARTS.renderParetoScatter($('#chartRatioComp'), {
      rows: chartPoints,
      frontier: pComp.frontier,
      frontierSet: pComp.frontierSet,
      xKey: 'c_mbps',
      yKey: 'ratio',
      xLabel: 'Compression Throughput (MB/s)',
      yLabel: 'Ratio (bytes / c_bytes)',
      title: aggMode ? 'Grouped Pareto: Ratio vs Comp MB/s' : 'Ratio vs Compression Throughput',
      logX
    });

    CHARTS.renderParetoScatter($('#chartRatioDecomp'), {
      rows: chartPoints,
      frontier: pDecomp.frontier,
      frontierSet: pDecomp.frontierSet,
      xKey: 'd_mbps',
      yKey: 'ratio',
      xLabel: 'Decompression Throughput (MB/s)',
      yLabel: 'Ratio (bytes / c_bytes)',
      title: aggMode ? 'Grouped Pareto: Ratio vs Decomp MB/s' : 'Ratio vs Decompression Throughput',
      logX
    });

    // Summary Table
    const sumWrap = $('#csvSummaryTable');
    const sumTbl = h('table');
    const sumHead = h('thead');
    const sumTr = h('tr');
    ['Codec+Level', 'Files', 'Weighted Ratio', 'Mean Ratio', 'Space Saved', 'Weighted Comp MiB/s', 'Weighted Decomp MiB/s', 'Total Bytes → c_bytes'].forEach((col) => {
      sumTr.appendChild(h('th', '', col));
    });
    sumHead.appendChild(sumTr);
    sumTbl.appendChild(sumHead);
    const sumBody = h('tbody');
    for (const s of summaries) {
      const tr = h('tr');
      tr.appendChild(h('td', 'mono', s.key));
      tr.appendChild(h('td', '', s.count));
      tr.appendChild(h('td', 'mono', fmtNum(s.weighted_ratio, 3)));
      tr.appendChild(h('td', 'mono muted', fmtNum(s.ratio, 3)));
      tr.appendChild(h('td', '', s.space_saving_pct !== null ? `${s.space_saving_pct.toFixed(1)}%` : 'n/a'));
      tr.appendChild(h('td', 'mono', fmtNum(s.weighted_c_mbps, 2)));
      tr.appendChild(h('td', 'mono', fmtNum(s.weighted_d_mbps, 2)));
      tr.appendChild(h('td', 'mono', s.total_bytes !== null ? `${s.total_bytes.toLocaleString()} → ${s.total_c_bytes.toLocaleString()}` : 'n/a'));
      sumBody.appendChild(tr);
    }
    sumTbl.appendChild(sumBody);
    sumWrap.replaceChildren(sumTbl);

    // Detail Table (sortable)
    const tableRows = rows.filter((r) => {
      if (!showUnverified && r.verify_ok !== true) return false;
      if (codecFilter !== 'all' && String(r.codec) !== codecFilter) return false;
      return true;
    }).slice();

    const pRowComp = CSV.computeParetoFrontier(verifiedRows, 'c_mbps', 'ratio').frontierSet;
    const pRowDecomp = CSV.computeParetoFrontier(verifiedRows, 'd_mbps', 'ratio').frontierSet;

    const sc = csvState.sortCol;
    const dir = csvState.sortDir === 'asc' ? 1 : -1;
    tableRows.sort((a, b) => {
      const av = a[sc];
      const bv = b[sc];
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
      return String(av).localeCompare(String(bv)) * dir;
    });

    const cols = [...header, 'pareto_status'];
    const detTbl = h('table');
    const detHead = h('thead');
    const detTr = h('tr');
    for (const c of cols) {
      const th = h('th', c === 'pareto_status' ? '' : 'sortable');
      const arrow = csvState.sortCol === c ? (csvState.sortDir === 'asc' ? ' ▲' : ' ▼') : '';
      th.textContent = (c === 'pareto_status' ? 'Status' : c) + arrow;
      if (c !== 'pareto_status') {
        th.addEventListener('click', () => {
          if (csvState.sortCol === c) {
            csvState.sortDir = csvState.sortDir === 'asc' ? 'desc' : 'asc';
          } else {
            csvState.sortCol = c;
            csvState.sortDir = 'desc';
          }
          renderCsvLab();
        });
      }
      detTr.appendChild(th);
    }
    detHead.appendChild(detTr);
    detTbl.appendChild(detHead);

    const detBody = h('tbody');
    for (const r of tableRows) {
      const isOptC = pRowComp.has(r);
      const isOptD = pRowDecomp.has(r);
      const tr = h('tr', r.verify_ok === false ? 'failed-row' : ((isOptC || isOptD) ? 'pareto-row' : ''));
      for (const c of header) {
        const val = r[c];
        const td = h('td', typeof val === 'number' ? 'mono' : '');
        if (val === null || val === undefined) td.textContent = '—';
        else if (c === 'ratio') {
          td.textContent = val.toFixed(3);
          if (r._ratio_mismatch) {
            const warn = h('span', 'badge badge-warn', ' ≠');
            warn.title = `Exact bytes/c_bytes = ${r.computed_ratio.toFixed(4)}`;
            td.appendChild(warn);
          }
        } else if (c === 'bytes' || c === 'c_bytes') {
          td.textContent = val.toLocaleString();
        } else {
          td.textContent = String(val);
        }
        tr.appendChild(td);
      }
      const stTd = h('td');
      if (r.verify_ok === false) stTd.appendChild(h('span', 'badge badge-err', 'VERIFY FAIL'));
      else if (isOptC && isOptD) stTd.appendChild(h('span', 'badge badge-pareto', '★ C+D OPT'));
      else if (isOptC) stTd.appendChild(h('span', 'badge badge-ok', '★ C OPT'));
      else if (isOptD) stTd.appendChild(h('span', 'badge badge-ok', '★ D OPT'));
      else stTd.appendChild(h('span', 'muted small', 'dominated'));
      tr.appendChild(stTd);
      detBody.appendChild(tr);
    }
    detTbl.appendChild(detBody);
    $('#csvDetailTable').replaceChildren(detTbl);
  }

  $('#btnLoadSampleCsv').addEventListener('click', () => loadCsvText(SAMPLES.RESULTS_CSV, 'sample/results.csv'));
  $('#btnLoadParetoDemo').addEventListener('click', () => loadCsvText(SAMPLES.PARETO_DEMO_CSV, 'Multi-Codec Demo'));
  $('#btnToggleCsvEdit').addEventListener('click', () => $('#csvEditorWrap').classList.toggle('hidden'));
  $('#btnParseCsvText').addEventListener('click', () => loadCsvText($('#csvTextarea').value, 'custom CSV'));
  $('#csvLogScale').addEventListener('change', renderCsvLab);
  $('#csvAggregateMode').addEventListener('change', renderCsvLab);
  $('#csvShowUnverified').addEventListener('change', renderCsvLab);
  $('#csvCodecFilter').addEventListener('change', (e) => {
    csvState.codecFilter = e.target.value;
    renderCsvLab();
  });

  $('#btnExportCsv').addEventListener('click', () => {
    if (!csvState.parsed) return;
    const out = CSV.serializeCSV(csvState.parsed.header, csvState.parsed.rows);
    downloadFile('jees_compression_export.csv', out, 'text/csv;charset=utf-8');
    showToast('Exported OWASP-sanitized CSV.');
  });
  $('#btnExportCsvJson').addEventListener('click', () => {
    if (!csvState.parsed) return;
    const verified = csvState.parsed.rows.filter((r) => r.verify_ok === true);
    const payload = {
      audit: csvState.parsed.audit,
      warnings: csvState.parsed.warnings,
      codec_summary: CSV.summarizeByCodec(csvState.parsed.rows, false),
      pareto_compress: CSV.computeParetoFrontier(verified, 'c_mbps', 'ratio').frontier,
      pareto_decompress: CSV.computeParetoFrontier(verified, 'd_mbps', 'ratio').frontier
    };
    downloadFile('jees_compression_pareto.json', JSON.stringify(payload, null, 2), 'application/json');
    showToast('Exported Pareto analysis JSON.');
  });

  bindDropZone($('#csvDropZone'), $('#csvFile'), (txt, name) => loadCsvText(txt, name), 'CSV');

  // ===================== LAB 2: KV-CACHE ANALYZER =====================
  let currentKvAnalysis = null;
  let currentKvSummary = null;
  let activeKvPresetId = 'llama31_8b';

  function initKvPresets() {
    const row = $('#kvPresetButtons');
    row.replaceChildren();
    for (const p of SAMPLES.KV_MODEL_PRESETS) {
      const btn = h('button', 'preset-btn' + (p.id === activeKvPresetId ? ' active' : ''), p.name);
      btn.type = 'button';
      btn.title = p.notes;
      btn.addEventListener('click', () => {
        activeKvPresetId = p.id;
        $('#kvLayers').value = p.layers;
        $('#kvQHeads').value = p.qHeads;
        $('#kvKvHeads').value = p.kvHeads;
        $('#kvHeadDim').value = p.headDim;
        $('#kvSeqLen').value = p.defaultSeqLen;
        row.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        recomputeKvCalc();
      });
      row.appendChild(btn);
    }
  }

  function recomputeKvCalc() {
    const errBox = $('#kvErrorBanner');
    try {
      const cfg = {
        layers: Number($('#kvLayers').value),
        qHeads: Number($('#kvQHeads').value),
        kvHeads: Number($('#kvKvHeads').value),
        headDim: Number($('#kvHeadDim').value),
        seqLen: Number($('#kvSeqLen').value),
        batch: Number($('#kvBatch').value),
        includeQuantOverhead: $('#kvQuantOverhead').checked,
        quantGroupSize: Number($('#kvGroupSize').value),
        blockSize: Number($('#kvBlockSize').value)
      };
      const budgetGiB = Number($('#kvBudget').value);
      const analysis = KV.analyzeKvConfig(cfg);
      currentKvAnalysis = analysis;
      errBox.classList.add('hidden');

      const fp16 = analysis.rows.find((r) => r.dtype === 'FP16');
      const int4 = analysis.rows.find((r) => r.dtype === 'INT4');
      const maxTokFp16 = budgetGiB > 0 ? KV.maxTokensForBudget(cfg, 'FP16', budgetGiB) : null;
      const maxTokInt4 = budgetGiB > 0 ? KV.maxTokensForBudget(cfg, 'INT4', budgetGiB) : null;

      renderKpis($('#kvKpis'), [
        { label: 'Attention Type', value: analysis.attentionType, sub: `${analysis.gqaReductionFactor.toFixed(1)}× smaller than MHA` },
        { label: 'FP16 / BF16 KV', value: fp16.allocatedGiB >= 0.1 ? `${fp16.allocatedGiB.toFixed(2)} GiB` : `${fp16.allocatedMiB.toFixed(1)} MiB`, sub: `${(fp16.bytesPerTokenEffective / 1024).toFixed(1)} KiB / token` },
        { label: 'INT4 KV Cache', value: int4.allocatedGiB >= 0.1 ? `${int4.allocatedGiB.toFixed(2)} GiB` : `${int4.allocatedMiB.toFixed(1)} MiB`, sub: `${int4.effectiveBytesPerElem.toFixed(3)} B/elem eff.` },
        { label: `Max Seq @ ${budgetGiB} GiB`, value: maxTokFp16 ? `${maxTokFp16.toLocaleString()} tok` : 'n/a', sub: maxTokInt4 ? `INT4: ${maxTokInt4.toLocaleString()} tok` : '' }
      ]);

      CHARTS.renderKvBarChart($('#chartKvBars'), analysis.rows, budgetGiB);
      CHARTS.renderKvScalingChart($('#chartKvScaling'), KV.buildScalingCurve(cfg), budgetGiB);

      const tbl = h('table');
      const thead = h('thead');
      const htr = h('tr');
      ['Dtype', 'Nominal B/elem', 'Effective B/elem', 'Bytes / Token', 'Exact Bytes', 'Allocated GiB', 'Allocated GB (SI)', 'Pad Waste', 'Max Tokens @ Budget'].forEach((c) => htr.appendChild(h('th', '', c)));
      thead.appendChild(htr);
      tbl.appendChild(thead);

      const tbody = h('tbody');
      for (const r of analysis.rows) {
        const tr = h('tr');
        const maxT = budgetGiB > 0 ? KV.maxTokensForBudget(cfg, r.dtype, budgetGiB) : null;
        tr.appendChild(h('td', 'mono', r.label));
        tr.appendChild(h('td', 'mono', r.nominalBytesPerElem.toFixed(2)));
        tr.appendChild(h('td', 'mono', r.effectiveBytesPerElem.toFixed(4)));
        tr.appendChild(h('td', 'mono', r.bytesPerTokenEffective.toLocaleString()));
        tr.appendChild(h('td', 'mono', Math.round(r.effectiveBytes).toLocaleString()));
        tr.appendChild(h('td', 'mono', r.allocatedGiB.toFixed(4)));
        tr.appendChild(h('td', 'mono muted', r.allocatedGB.toFixed(4)));
        tr.appendChild(h('td', 'mono', r.paddingWasteBytes > 0 ? `${(r.paddingWasteBytes / (1024 * 1024)).toFixed(1)} MiB` : '0'));
        tr.appendChild(h('td', 'mono', maxT !== null ? maxT.toLocaleString() : 'n/a'));
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      $('#kvCalcTable').replaceChildren(tbl);
    } catch (err) {
      errBox.textContent = `Invalid configuration: ${err.message}`;
      errBox.classList.remove('hidden');
    }
  }

  function renderKvSummaryObj(obj, sourceName) {
    try {
      const cmp = KV.compareKvSummary(obj);
      currentKvSummary = { source: sourceName || 'uploaded', raw: obj, comparison: cmp };

      const notesEl = $('#kvSummaryNotes');
      if (cmp.notes.length > 0) {
        notesEl.className = 'audit-banner';
        notesEl.textContent = cmp.notes.map((n) => `• ${n}`).join('\n');
      } else {
        notesEl.className = 'audit-banner audit-ok';
        notesEl.textContent = `Loaded ${sourceName || 'kv_summary.json'} cleanly.`;
      }

      const tbl = h('table');
      const thead = h('thead');
      const htr = h('tr');
      ['Metric', 'Baseline', 'KV-Optimized', 'Δ% / Abs', 'Unit'].forEach((c) => htr.appendChild(h('th', '', c)));
      thead.appendChild(htr);
      tbl.appendChild(thead);

      const tbody = h('tbody');
      for (const m of cmp.metrics) {
        const tr = h('tr');
        tr.appendChild(h('td', '', m.label));
        tr.appendChild(h('td', 'mono', fmtNum(m.baseline, 2)));
        tr.appendChild(h('td', 'mono', fmtNum(m.kv, 2)));
        const deltaTd = h('td', 'mono');
        if (m.deltaPct !== null) {
          const good = m.higherIsBetter ? m.deltaPct > 0 : m.deltaPct < 0;
          const bad = m.higherIsBetter ? m.deltaPct < 0 : m.deltaPct > 0;
          deltaTd.className = 'mono ' + (good ? 'delta-good' : (bad ? 'delta-bad' : ''));
          deltaTd.textContent = `${m.deltaPct >= 0 ? '+' : ''}${m.deltaPct.toFixed(2)}%`;
          if (m.deltaAbs !== undefined && m.deltaAbs !== null) {
            deltaTd.textContent += ` (${m.deltaAbs >= 0 ? '+' : ''}${m.deltaAbs.toFixed(3)})`;
          }
        } else {
          deltaTd.textContent = 'n/a';
        }
        tr.appendChild(deltaTd);
        tr.appendChild(h('td', 'muted', m.unit));
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      $('#kvSummaryTable').replaceChildren(tbl);
      if (sourceName) showToast(`Loaded ${sourceName}.`);
    } catch (err) {
      showToast(`Invalid KV JSON: ${err.message}`, true);
    }
  }

  ['#kvLayers', '#kvQHeads', '#kvKvHeads', '#kvHeadDim', '#kvSeqLen', '#kvBatch', '#kvBudget', '#kvBlockSize', '#kvQuantOverhead', '#kvGroupSize']
    .forEach((sel) => {
      $(sel).addEventListener('input', () => {
        if (['#kvLayers', '#kvQHeads', '#kvKvHeads', '#kvHeadDim', '#kvSeqLen'].includes(sel)) {
          $('#kvPresetButtons').querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
        }
        recomputeKvCalc();
      });
      $(sel).addEventListener('change', recomputeKvCalc);
    });

  $('#btnLoadSampleKv').addEventListener('click', () => renderKvSummaryObj(SAMPLES.KV_SUMMARY_JSON, 'sample/kv_summary.json'));
  $('#btnExportKvCalc').addEventListener('click', () => {
    if (!currentKvAnalysis) return;
    downloadFile('jees_kv_footprint.json', JSON.stringify(currentKvAnalysis, null, 2), 'application/json');
    showToast('Exported KV-cache calculation JSON.');
  });
  $('#btnExportKvCompare').addEventListener('click', () => {
    if (!currentKvSummary) return;
    downloadFile('jees_kv_comparison.json', JSON.stringify(currentKvSummary, null, 2), 'application/json');
    showToast('Exported KV summary comparison JSON.');
  });

  bindDropZone($('#kvDropZone'), $('#kvJsonFile'), (txt, name) => {
    try {
      renderKvSummaryObj(JSON.parse(txt), name);
    } catch (err) {
      showToast(`JSON parse error: ${err.message}`, true);
    }
  }, 'JSON');

  // ===================== LAB 3: CHESS DIFF & MATERIAL =====================
  const chessState = {
    parsed: [],
    errors: [],
    posA: 0,
    posB: 1,
    playTimer: null
  };

  function initChessPresets() {
    const sel = $('#chessPresetSelect');
    sel.replaceChildren();
    for (const p of Object.values(SAMPLES.CHESS_PRESETS)) {
      const opt = h('option', '', p.label);
      opt.value = p.id;
      sel.appendChild(opt);
    }
    sel.value = 'original';
  }

  function stopChessPlay() {
    if (chessState.playTimer) {
      clearInterval(chessState.playTimer);
      chessState.playTimer = null;
      $('#btnPlayPos').textContent = '▶ Play';
    }
  }

  function parseFenTextarea(resetIndices) {
    const lines = $('#fenInput').value.split(/\r?\n/);
    const parsed = [];
    const errors = [];

    lines.forEach((raw, idx) => {
      const trimmed = raw.trim();
      if (!trimmed) return;
      const res = CHESS.tryParseFEN(trimmed);
      if (res.ok) parsed.push(res.state);
      else errors.push(`Line ${idx + 1}: ${res.error}`);
    });

    chessState.parsed = parsed;
    chessState.errors = errors;

    if (resetIndices) {
      chessState.posA = 0;
      chessState.posB = parsed.length > 1 ? 1 : 0;
    } else {
      chessState.posA = Math.min(chessState.posA, Math.max(0, parsed.length - 1));
      chessState.posB = Math.min(chessState.posB, Math.max(0, parsed.length - 1));
    }

    syncPosSelectors();
    renderChessLab();
  }

  function syncPosSelectors() {
    const sA = $('#selectPosA');
    const sB = $('#selectPosB');
    sA.replaceChildren();
    sB.replaceChildren();
    chessState.parsed.forEach((st, i) => {
      const lbl = `#${i} (${st.turn === 'w' ? 'W' : 'B'} m${st.fullmove})`;
      const oA = h('option', '', lbl);
      oA.value = String(i);
      const oB = h('option', '', lbl);
      oB.value = String(i);
      sA.appendChild(oA);
      sB.appendChild(oB);
    });
    if (chessState.parsed.length > 0) {
      sA.value = String(chessState.posA);
      sB.value = String(chessState.posB);
    }
  }

  function renderChessLab() {
    const vBanner = $('#fenValidationBanner');
    if (chessState.errors.length > 0) {
      vBanner.className = 'audit-banner audit-error';
      vBanner.textContent = chessState.errors.join('\n');
    } else {
      vBanner.classList.add('hidden');
    }

    const list = chessState.parsed;
    const prevBtn = $('#btnPrevPos');
    const nextBtn = $('#btnNextPos');
    prevBtn.disabled = chessState.posB <= 0;
    nextBtn.disabled = chessState.posB >= list.length - 1;

    if (list.length === 0) {
      $('#boardA').replaceChildren(h('div', 'empty-state', 'Paste a valid FEN above.'));
      $('#boardB').replaceChildren(h('div', 'empty-state', 'Paste a valid FEN above.'));
      $('#chessDiffBanner').textContent = 'No valid positions loaded.';
      return;
    }

    const stA = list[chessState.posA] || list[0];
    const stB = list[chessState.posB] || list[0];
    const useStdB = $('#chessStdBishop').checked;
    const heat = $('#chessHeatmapMode').value;
    const diff = CHESS.diffBoards(stA, stB);
    const matA = CHESS.evaluateMaterial(stA, useStdB);
    const matB = CHESS.evaluateMaterial(stB, useStdB);
    const statusB = CHESS.analyzePositionStatus(stB);

    $('#metaA').textContent = `· Mat ${matA.balance >= 0 ? '+' : ''}${matA.balance.toFixed(2)}`;
    $('#metaB').textContent = `· Mat ${matB.balance >= 0 ? '+' : ''}${matB.balance.toFixed(2)}`;
    $('#fenTextA').textContent = stA.fen;
    $('#fenTextB').textContent = stB.fen;
    $('#chessPosStatus').textContent = `Ply ${chessState.posB}/${list.length - 1} · ${statusB.status} · ${statusB.legalMoveCount} legal moves`;

    CHARTS.renderChessBoard($('#boardA'), stA, { changedSet: diff.changedSet, heatmapMode: heat, label: `Position A: ${stA.fen}` });
    CHARTS.renderChessBoard($('#boardB'), stB, { changedSet: diff.changedSet, heatmapMode: heat, label: `Position B: ${stB.fen}` });

    const dBanner = $('#chessDiffBanner');
    const matDelta = matB.balance - matA.balance;
    if (diff.identical) {
      dBanner.className = 'audit-banner audit-ok';
      dBanner.textContent = 'Positions A and B are identical (no piece, turn, castling, or en passant differences).';
    } else if (diff.isSingleLegalStep) {
      dBanner.className = 'audit-banner audit-ok';
      dBanner.textContent = `✓ Legal single move transition: ${diff.matchedLegalMove.label} (${diff.matchedLegalMove.uci}) · ${diff.changes.length} square(s) changed · Material Δ = ${matDelta >= 0 ? '+' : ''}${matDelta.toFixed(2)}.`;
    } else {
      dBanner.className = 'audit-banner';
      dBanner.textContent = `⚠ Non-single-move transition (${diff.changes.length} square(s) changed, Material Δ = ${matDelta >= 0 ? '+' : ''}${matDelta.toFixed(2)}). This jump is not reachable by a single legal move from Position A (multi-ply gap or synthetic edit).`;
    }

    // Trajectory Gauges
    const threshold = parseFloat($('#chessThreshold').value);
    const traj = CHESS.computeTrajectoryMetrics(list, threshold, useStdB);
    CHARTS.renderSvgGauge($('#gaugeTension'), {
      norm: traj.tensionNorm,
      displayValue: traj.tension.toFixed(3),
      label: 'Tension (mean |ΔM|)',
      sublabel: `θ₀ = ${traj.theta[0].toFixed(2)} rad`,
      color: '#22d3ee'
    });
    CHARTS.renderSvgGauge($('#gaugeCoherence'), {
      norm: traj.coherence,
      displayValue: traj.coherence.toFixed(3),
      label: 'Coherence 1/(1+s²)',
      sublabel: `θ₁ = ${traj.theta[1].toFixed(2)} rad`,
      color: '#10b981'
    });
    CHARTS.renderSvgGauge($('#gaugeCollapse'), {
      norm: traj.collapse,
      displayValue: `${(traj.collapse * 100).toFixed(0)}%`,
      label: `Collapse (|ΔM| ≥ ${threshold.toFixed(2)})`,
      sublabel: `θ₂ = ${traj.theta[2].toFixed(2)} rad`,
      color: '#f59e0b'
    });

    CHARTS.renderMaterialSparkline($('#materialSparkline'), traj.evals, chessState.posB, (idx) => {
      chessState.posA = idx > 0 ? idx - 1 : 0;
      chessState.posB = idx;
      syncPosSelectors();
      renderChessLab();
    });

    // Square-by-square diff table
    const tbl = h('table');
    const thead = h('thead');
    const htr = h('tr');
    ['Square', 'Position A', 'Position B', 'Change Type'].forEach((c) => htr.appendChild(h('th', '', c)));
    thead.appendChild(htr);
    tbl.appendChild(thead);
    const tbody = h('tbody');
    if (diff.changes.length === 0) {
      const tr = h('tr');
      const td = h('td', 'muted', 'No square differences between Position A and Position B.');
      td.colSpan = 4;
      tr.appendChild(td);
      tbody.appendChild(tr);
    } else {
      for (const ch of diff.changes) {
        const tr = h('tr');
        tr.appendChild(h('td', 'mono', ch.square));
        tr.appendChild(h('td', '', ch.from ? `${CHESS.PIECE_GLYPHS[ch.from]} ${CHESS.PIECE_NAMES[ch.from]}` : '— empty'));
        tr.appendChild(h('td', '', ch.to ? `${CHESS.PIECE_GLYPHS[ch.to]} ${CHESS.PIECE_NAMES[ch.to]}` : '— empty'));
        const badgeCls = ch.kind === 'added' ? 'badge-ok' : (ch.kind === 'removed' ? 'badge-err' : 'badge-warn');
        const td = h('td');
        td.appendChild(h('span', `badge ${badgeCls}`, ch.kind));
        tr.appendChild(td);
        tbody.appendChild(tr);
      }
    }
    tbl.appendChild(tbody);
    $('#chessDiffDetails').replaceChildren(tbl);
  }

  function loadSelectedChessPreset() {
    stopChessPlay();
    const id = $('#chessPresetSelect').value;
    const preset = SAMPLES.CHESS_PRESETS[id];
    if (!preset) return;
    $('#fenInput').value = preset.fens;
    parseFenTextarea(true);
    showToast(`Loaded "${preset.label}".`);
  }
  $('#btnLoadChessPreset').addEventListener('click', loadSelectedChessPreset);
  $('#chessPresetSelect').addEventListener('change', loadSelectedChessPreset);

  $('#fenInput').addEventListener('input', () => { stopChessPlay(); parseFenTextarea(false); });
  $('#chessStdBishop').addEventListener('change', renderChessLab);
  $('#chessHeatmapMode').addEventListener('change', renderChessLab);
  $('#chessThreshold').addEventListener('input', (e) => {
    $('#chessThresholdVal').textContent = Number(e.target.value).toFixed(2);
    renderChessLab();
  });
  $('#selectPosA').addEventListener('change', (e) => {
    chessState.posA = Number(e.target.value);
    renderChessLab();
  });
  $('#selectPosB').addEventListener('change', (e) => {
    chessState.posB = Number(e.target.value);
    renderChessLab();
  });
  $('#btnPrevPos').addEventListener('click', () => {
    if (chessState.posB > 0) {
      chessState.posB -= 1;
      chessState.posA = chessState.posB > 0 ? chessState.posB - 1 : 0;
      syncPosSelectors();
      renderChessLab();
    }
  });
  $('#btnNextPos').addEventListener('click', () => {
    if (chessState.posB < chessState.parsed.length - 1) {
      chessState.posA = chessState.posB;
      chessState.posB += 1;
      syncPosSelectors();
      renderChessLab();
    }
  });
  $('#btnPlayPos').addEventListener('click', () => {
    if (chessState.playTimer) {
      stopChessPlay();
      return;
    }
    if (chessState.parsed.length < 2) return;
    $('#btnPlayPos').textContent = '⏸ Pause';
    chessState.playTimer = setInterval(() => {
      if (chessState.posB < chessState.parsed.length - 1) {
        chessState.posA = chessState.posB;
        chessState.posB += 1;
      } else {
        chessState.posA = 0;
        chessState.posB = 1;
      }
      syncPosSelectors();
      renderChessLab();
    }, 1200);
  });

  $('#btnSendToQchess').addEventListener('click', () => {
    const st = chessState.parsed[chessState.posB];
    if (!st) return;
    loadQchessFen(st.fen);
    switchTab('qchess');
    showToast('Loaded Position B into Qchess Probe.');
  });

  // ===================== LAB 4: QCHESS PROBE =====================
  const qState = {
    fen: SAMPLES.QCHESS_PRESETS[0].fen,
    branches: [], // [{ uci, weight, phaseDeg }]
    lastSuperposition: null
  };

  function initQchessPresets() {
    const sel = $('#qchessPresetSelect');
    sel.replaceChildren();
    for (const p of SAMPLES.QCHESS_PRESETS) {
      const opt = h('option', '', p.label);
      opt.value = p.id;
      sel.appendChild(opt);
    }
  }

  function loadQchessFen(fen, preferredMoves, interferencePair) {
    const res = CHESS.tryParseFEN(fen);
    if (!res.ok) {
      showToast(`Invalid FEN for Qchess: ${res.error}`, true);
      return;
    }
    qState.fen = res.state.fen;
    const legal = CHESS.generateLegalMoves(res.state);
    const moveSel = $('#qchessAddMove');
    moveSel.replaceChildren();
    for (const m of legal) {
      const opt = h('option', '', `${m.label} (${m.uci})`);
      opt.value = m.uci;
      moveSel.appendChild(opt);
    }

    const picked = [];
    if (Array.isArray(preferredMoves)) {
      for (const u of preferredMoves) {
        if (legal.some((m) => m.uci === u)) picked.push({ uci: u, weight: 1, phaseDeg: 0 });
      }
    }
    if (picked.length === 0) {
      legal.slice(0, Math.min(4, legal.length)).forEach((m) => picked.push({ uci: m.uci, weight: 1, phaseDeg: 0 }));
    }
    qState.branches = picked;

    if (interferencePair) {
      $('#intPathA').value = interferencePair.pathA.join(' ');
      $('#intPathB').value = interferencePair.pathB.join(' ');
    }
    $('#qchessMeasurementBox').classList.add('hidden');
    $('#qchessSampleTable').replaceChildren();
    renderQchess();
    renderInterference();
  }

  function renderQchess() {
    $('#qchessFenReadout').textContent = qState.fen;
    if (qState.branches.length === 0) {
      $('#qchessBoard').replaceChildren(h('div', 'empty-state', 'Add at least one legal move to build a superposition.'));
      $('#qchessBranches').replaceChildren();
      return;
    }

    let sup;
    try {
      sup = QCHESS.buildSplitSuperposition(qState.fen, qState.branches);
      qState.lastSuperposition = sup;
    } catch (err) {
      showToast(err.message, true);
      return;
    }

    CHARTS.renderChessBoard($('#qchessBoard'), sup.baseState, {
      superposition: sup,
      label: `Qchess superposition over ${sup.branches.length} legal moves`
    });

    renderKpis($('#qchessKpis'), [
      { label: 'Σ |α_k|² Norm', value: sup.totalProbability.toFixed(6), sub: `error: ${sup.normError.toExponential(1)}` },
      { label: 'Entropy H', value: `${sup.entropyBits.toFixed(3)} b`, sub: `max: ${sup.maxEntropyBits.toFixed(3)} b` },
      { label: 'Effective States', value: sup.effectiveBranches.toFixed(2), sub: `IPR⁻¹: ${sup.participationRatio.toFixed(2)}` },
      { label: 'Active Branches', value: String(sup.branches.length), sub: `${CHESS.generateLegalMoves(sup.baseState).length} legal total` }
    ]);

    const listEl = $('#qchessBranches');
    listEl.replaceChildren();
    sup.branches.forEach((b, idx) => {
      const row = h('div', 'branch-row');
      row.appendChild(h('span', 'branch-label', b.label));

      const wSlider = document.createElement('input');
      wSlider.type = 'range';
      wSlider.min = '0';
      wSlider.max = '10';
      wSlider.step = '0.5';
      wSlider.value = String(qState.branches[idx].weight);
      wSlider.setAttribute('aria-label', `Weight for ${b.label}`);
      wSlider.addEventListener('input', () => {
        qState.branches[idx].weight = Number(wSlider.value);
        renderQchess();
      });
      row.appendChild(wSlider);
      row.appendChild(h('span', 'branch-prob', `${(b.probability * 100).toFixed(1)}%`));

      const pSlider = document.createElement('input');
      pSlider.type = 'range';
      pSlider.min = '0';
      pSlider.max = '360';
      pSlider.step = '15';
      pSlider.value = String(qState.branches[idx].phaseDeg);
      pSlider.setAttribute('aria-label', `Phase angle for ${b.label}`);
      pSlider.addEventListener('input', () => {
        qState.branches[idx].phaseDeg = Number(pSlider.value);
        renderQchess();
      });
      row.appendChild(pSlider);
      row.appendChild(h('span', 'mono muted', `φ=${b.phaseDeg}°`));

      const rmBtn = h('button', 'btn-ghost', '✕');
      rmBtn.type = 'button';
      rmBtn.title = `Remove ${b.label}`;
      rmBtn.disabled = qState.branches.length <= 1;
      rmBtn.addEventListener('click', () => {
        qState.branches.splice(idx, 1);
        renderQchess();
      });
      row.appendChild(rmBtn);
      listEl.appendChild(row);
    });
  }

  function renderInterference() {
    const pathA = $('#intPathA').value.trim().split(/\s+/).filter(Boolean);
    const pathB = $('#intPathB').value.trim().split(/\s+/).filter(Boolean);
    const phaseDeg = Number($('#intPhase').value);
    const mixAngleDeg = Number($('#intMix').value);

    $('#intPhaseVal').textContent = `${phaseDeg}°`;
    $('#intMixVal').textContent = `${mixAngleDeg}°`;

    const res = QCHESS.simulateTranspositionInterference(qState.fen, pathA, pathB, { mixAngleDeg, phaseDeg });
    const banner = $('#intStatusBanner');
    const readout = $('#intReadout');
    readout.replaceChildren();

    if (!res.valid) {
      banner.className = 'audit-banner audit-error';
      banner.textContent = `Invalid move path: ${res.error}`;
      $('#intPhasor').replaceChildren(h('div', 'empty-state', 'Fix move sequence above.'));
      return;
    }

    if (!res.converges) {
      banner.className = 'audit-banner';
      banner.textContent = `No interference: ${res.error}`;
      $('#intPhasor').replaceChildren(h('div', 'empty-state', 'Orthogonal terminal boards (no transposition).'));
      return;
    }

    banner.className = 'audit-banner audit-ok';
    banner.textContent = `✓ True transposition detected! Both histories converge on canonical state "${res.canonicalKey}" · Unitarity error ‖U†U − I‖∞ = ${res.unitarityErr.toExponential(1)} · Conservation ΣP = ${res.totalProbability.toFixed(12)}.`;

    CHARTS.renderPhasorDiagram($('#intPhasor'), res);

    const lines = [
      ['Symmetric Port |out_+⟩²', `${(res.probPlus * 100).toFixed(2)}%`],
      ['Antisymmetric Port |out_−⟩²', `${(res.probMinus * 100).toFixed(2)}%`],
      ['Classical Incoherent |out_+⟩', `${(res.classicalPlus * 100).toFixed(2)}%`],
      ['Quantum Interference Δ', `${res.interferenceDelta >= 0 ? '+' : ''}${(res.interferenceDelta * 100).toFixed(2)}%`],
      ['Total Probability ΣP', res.totalProbability.toFixed(12)],
      ['Canonical Target FEN', res.targetFen]
    ];
    const tbl = h('table');
    const tbody = h('tbody');
    for (const [k, v] of lines) {
      const tr = h('tr');
      tr.appendChild(h('td', '', k));
      tr.appendChild(h('td', 'mono', v));
      tbody.appendChild(tr);
    }
    tbl.appendChild(tbody);
    readout.appendChild(h('h3', '', 'Exact SU(2) Output Distribution'));
    readout.appendChild(tbl);
  }

  function loadSelectedQchessPreset() {
    const id = $('#qchessPresetSelect').value;
    const p = SAMPLES.QCHESS_PRESETS.find((x) => x.id === id);
    if (p) loadQchessFen(p.fen, p.defaultMoves, p.interference);
  }
  $('#btnLoadQchessPreset').addEventListener('click', loadSelectedQchessPreset);
  $('#qchessPresetSelect').addEventListener('change', loadSelectedQchessPreset);

  function autoSplit(n) {
    const legal = CHESS.generateLegalMoves(qState.fen);
    qState.branches = legal.slice(0, Math.min(n, legal.length)).map((m) => ({ uci: m.uci, weight: 1, phaseDeg: 0 }));
    renderQchess();
  }
  $('#btnAutoSplit2').addEventListener('click', () => autoSplit(2));
  $('#btnAutoSplit4').addEventListener('click', () => autoSplit(4));

  $('#btnAddQMove').addEventListener('click', () => {
    const uci = $('#qchessAddMove').value;
    if (!uci) return;
    if (qState.branches.some((b) => b.uci === uci)) {
      showToast(`${uci} is already in the superposition.`);
      return;
    }
    if (qState.branches.length >= 6) {
      showToast('Limit of 6 simultaneous display branches reached.', true);
      return;
    }
    qState.branches.push({ uci, weight: 1, phaseDeg: 0 });
    renderQchess();
  });

  $('#btnMeasureOnce').addEventListener('click', () => {
    if (!qState.lastSuperposition) return;
    const seed = Number($('#qchessSeed').value) || Date.now();
    const rng = QCHESS.mulberry32(seed + Math.floor(Math.random() * 10000));
    const outcome = QCHESS.measureCollapse(qState.lastSuperposition, rng);
    const box = $('#qchessMeasurementBox');
    box.className = 'audit-banner audit-ok';
    box.textContent = `Projective measurement draw u = ${outcome.draw.toFixed(4)} → Collapsed to ${outcome.branch.label} (Born prob ${(outcome.branch.probability * 100).toFixed(1)}%).`;
  });

  $('#btnSample1000').addEventListener('click', () => {
    if (!qState.lastSuperposition) return;
    const seed = Number($('#qchessSeed').value) || 2037;
    const sample = QCHESS.sampleMeasurements(qState.lastSuperposition, 1000, seed);
    const box = $('#qchessMeasurementBox');
    box.className = 'audit-banner audit-ok';
    box.textContent = `Sampled ${sample.shots} deterministic shots (seed=${sample.seed}) · Total Variation Distance vs exact Born law = ${sample.totalVariationDistance.toFixed(4)}.`;

    const tbl = h('table');
    const thead = h('thead');
    const htr = h('tr');
    ['Branch', 'Count', 'Empirical', 'Exact Born', 'Abs Diff'].forEach((c) => htr.appendChild(h('th', '', c)));
    thead.appendChild(htr);
    tbl.appendChild(thead);
    const tbody = h('tbody');
    for (const r of sample.results) {
      const tr = h('tr');
      tr.appendChild(h('td', 'mono', r.label));
      tr.appendChild(h('td', 'mono', String(r.count)));
      tr.appendChild(h('td', 'mono', `${(r.empiricalProb * 100).toFixed(1)}%`));
      tr.appendChild(h('td', 'mono', `${(r.expectedProb * 100).toFixed(1)}%`));
      tr.appendChild(h('td', 'mono', `${(r.absDiff * 100).toFixed(2)}%`));
      tbody.appendChild(tr);
    }
    tbl.appendChild(tbody);
    $('#qchessSampleTable').replaceChildren(tbl);
  });

  ['#intPathA', '#intPathB', '#intPhase', '#intMix'].forEach((sel) => {
    $(sel).addEventListener('input', renderInterference);
  });

  $('#btnFindTransposition').addEventListener('click', () => {
    const found = QCHESS.findTranspositions(qState.fen, 4);
    if (found.length === 0) {
      showToast('No 3-ply move-order transposition found in bounded search for this FEN.', true);
      return;
    }
    $('#intPathA').value = found[0].pathA.join(' ');
    $('#intPathB').value = found[0].pathB.join(' ');
    renderInterference();
    showToast(`Found ${found.length} transposition pair(s)!`);
  });

  // ===================== BOOTSTRAP (100% instant offline) =====================
  loadCsvText(SAMPLES.PARETO_DEMO_CSV);
  initKvPresets();
  recomputeKvCalc();
  renderKvSummaryObj(SAMPLES.KV_SUMMARY_JSON);
  initChessPresets();
  $('#fenInput').value = SAMPLES.FENS_SAMPLE;
  parseFenTextarea(true);
  initQchessPresets();
  const p0 = SAMPLES.QCHESS_PRESETS[0];
  loadQchessFen(p0.fen, p0.defaultMoves, p0.interference);
})();
