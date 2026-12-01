// Shared data helpers, renderers and SVG charts. Models come from loom-data.js (generated from summaries/).

const LOOM = (() => {
  const BASELINES = { rocm: 'llama.cpp ROCm', vulkan: 'llama.cpp Vulkan', best: 'llama.cpp best of both' };
  const resolveBaseline = value => Object.hasOwn(BASELINES, value) ? value : 'rocm';
  let BASELINE = resolveBaseline(new URLSearchParams(location.search).get('baseline'));
  const baselineParam = () => { if (window.LOOM_PARAMS) window.LOOM_PARAMS.baseline = BASELINE === 'rocm' ? null : BASELINE; };
  baselineParam();
  // --- GPU: the site shows one GPU's results and instructions at a time (?gpu=, see data-source.js) ---
  // LOOM_DATA.gpus lists the GPUs with results (build_data.py, from gpus.json); the first is the default.
  const DATA = window.LOOM_DATA || { models: [] };
  const GPUS = DATA.gpus && DATA.gpus.length ? DATA.gpus
    : [{ id: 'strix-halo', name: 'AMD Ryzen AI Max+ 395 (Strix Halo)', short: 'Strix Halo', spec: 'gfx1151, 128 GB unified memory', preset_suffix: '' }];
  const GPU_ALIASES = { 'radeon-rx9070xt': 'gfx1201-16gb' };   // retired ids old links may carry
  const asked = GPU_ALIASES[window.LOOM_GPU_ASKED] || window.LOOM_GPU_ASKED;
  let GPU = GPUS.find(g => g.id === asked) || GPUS[0];
  const gpuOf = id => GPUS.find(g => g.id === id) || { id, name: id, short: id, preset_suffix: null };
  const setParam = () => { if (window.LOOM_PARAMS) window.LOOM_PARAMS.gpu = GPU === GPUS[0] ? null : GPU.id; };
  setParam();
  // an aliased ?gpu= is rewritten to the final id in place
  if (window.LOOM_GPU_ASKED && asked !== window.LOOM_GPU_ASKED && GPU.id === asked) history.replaceState(null, '', location.href.replace(/([?&]gpu=)[^&#]*/, '$1' + asked));
  const link = (href, set) => window.LOOM_LINK ? window.LOOM_LINK(href, set) : href;
  const gpuLink = (g, href = location.href) => link(href, { gpu: g.id === GPUS[0].id ? null : g.id });

  // Every GPU's view of a summary: the primary GPU's results are at the top level, the others under "devices"
  // (with a state instead of results when they have none). A loom-card/2 summary is Strix Halo only.
  function views(s) {
    const out = { [s.primary_device || 'strix-halo']: { state: null, performance: s.performance, gates: s.gates,
      remeasure: s.remeasure || null, memory_bytes: s.serve.memory_bytes, context_tokens: s.serve.context_tokens } };
    for (const [g, d] of Object.entries(s.devices || {})) out[g] = d;
    return out;
  }
  // The summary as seen on `gpu`, or null when the card has no results there. A GPU without its own memory budget
  // or context runs the primary GPU's (the card records them only where they differ).
  // A GPU that shares another's performance section (none today) shows
  // that GPU's table, marked `sharedWith`; it has its own preset, memory budget and context.
  function onGpu(s, gpu) {
    const all = views(s), d = all[gpu.id];
    if (!d) return null;
    const src = d.performance ? d : d.fits && d.shares_section_with ? all[d.shares_section_with] : null;
    if (!src || !src.performance) return null;
    return { ...s, gpuViews: all, performance: src.performance, gates: src.gates, remeasure: src.remeasure || null,
      sharedWith: d.performance ? null : d.shares_section_with,
      serve: { ...s.serve, memory_bytes: d.memory_bytes || s.serve.memory_bytes, context_tokens: d.context_tokens || s.serve.context_tokens } };
  }
  // The --preset a model is fetched with on `gpu`: model.json's first preset plus the GPU's suffix when the package
  // has that preset, else the first. Null when the package has one preset (loom-fetch needs no --preset then).
  function preset(m, gpu = GPU) {
    const ps = m.serve.presets || [];
    if (ps.length < 2) return null;
    const own = gpu.preset_suffix ? ps[0] + gpu.preset_suffix : null;
    return own && ps.includes(own) ? own : ps[0];
  }

  const METRICS = [
    { key: 'decode', group: 'decode', label: 'decode', detail: 'short prompt', short: 'dec', x: 'short' },
    { key: 'decode_2k', group: 'decode', label: 'decode', detail: '2k context', short: 'dec 2k', x: '2k' },
    { key: 'decode_32k', group: 'decode', label: 'decode', detail: '32k context', short: 'dec 32k', x: '32k' },
    { key: 'prefill_1k', group: 'prefill', label: 'prefill', detail: '1k document', short: 'pre 1k', x: '1k' },
    { key: 'prefill_2k', group: 'prefill', label: 'prefill', detail: '2k document', short: 'pre 2k', x: '2k' },
    { key: 'prefill_8k', group: 'prefill', label: 'prefill', detail: '8k document', short: 'pre 8k', x: '8k' },
    { key: 'prefill_16k', group: 'prefill', label: 'prefill', detail: '16k document', short: 'pre 16k', x: '16k' },
    { key: 'prefill_32k', group: 'prefill', label: 'prefill', detail: '32k document', short: 'pre 32k', x: '32k' },
    { key: 'streams4', group: 'streams', label: '4 streams', detail: 'aggregate decode', short: '4×dec', x: '4×' },
  ];
  const METRIC = Object.fromEntries(METRICS.map(m => [m.key, m]));
  const DECODE = METRICS.filter(m => m.group === 'decode');
  const PREFILL = METRICS.filter(m => m.group === 'prefill');

  const FEATURES = {
    tool_calling: ['tools', 'tool calling'],
    thinking: ['think', 'thinking'],
    reasoning_effort: ['effort', 'reasoning effort'],
    image_input: ['image', 'image input'],
    audio: ['audio', 'audio'],
    speculative_decoding: ['spec', 'speculative decoding'],
    sampling: ['sample', 'per-request sampling'],
    concurrency: ['conc', 'concurrency'],
    context: ['ctx', 'full context'],
    max_output_tokens: ['maxout', 'max output tokens'],
    api: ['api', 'openai api'],
  };
  const FLAGS = [
    ['T', 'tool_calling', 'tool calling'],
    ['V', 'image_input', 'vision'],
    ['R', 'thinking', 'thinking'],
    ['S', 'speculative_decoding', 'speculative decoding'],
    ['P', 'sampling', 'per-request sampling'],
  ];

  const GATES = {
    kernel_tests: ['kern', 'generated kernels vs reference implementations'],
    golden: ['gold', 'llama.cpp reference on the same GGUF: greedy tokens, top-5 log-probs'],
    compare: ['cmp', 'greedy output vs the reference, token by token'],
    vision: ['vis', 'image input vs llama.cpp with the same projector'],
    consistency: ['cons', 'concurrent requests = the same requests run alone'],
    spec: ['spec', 'speculative decoding on = speculative decoding off'],
    agent: ['agent', 'multi-turn tool-calling loop vs llama.cpp'],
    agent_think_off: ['ag-off', 'the tool-calling loop with thinking off'],
    sampling: ['samp', 'temperature, top_k and seed behave as specified'],
    logits: ['logit', 'host logits readback: argmax = the device token, top-k = llama.cpp'],
    over_capacity: ['ovcap', 'a prompt over the context is refused, not truncated'],
    decision: ['dec', 'decision answers vs llama.cpp'],
  };

  // Only the named gates above are shown or counted. Cards may also carry fine-grained entries (kernel:*, build,
  // compile, functional:*, ...) that the site ignores.
  const namedGates = gates => Object.keys(GATES).filter(k => k in gates.status).map(k => [k, gates.status[k]]);
  function gateCounts(gates) {
    const c = { pass: 0, fail: 0, unknown: 0 };
    for (const [, s] of namedGates(gates)) if (s in c) c[s]++;
    return c;
  }

  const geomean = xs => xs.length ? Math.exp(xs.reduce((s, x) => s + Math.log(x), 0) / xs.length) : null;
  const median = xs => {
    if (!xs.length) return null;
    const s = [...xs].sort((a, b) => a - b), h = s.length >> 1;
    return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
  };

  // Local sessions win; models whose cards only carry DevLab timings fall back to those.
  function rocmBench(perf) {
    const timed = ms => Object.entries(ms || {}).some(([k, v]) => k !== 'spec_acceptance' && v && v.speedup != null);
    const dl = perf.devlab;
    if (timed(perf.metrics) || !dl || !timed(dl.metrics)) return { date: perf.date, source: perf.source, metrics: perf.metrics };
    return { date: dl.date, source: dl.source, metrics: { ...perf.metrics, ...dl.metrics } };
  }

  function llamaComparable(m, perf = m.performance) {
    const engine = perf.baseline && perf.baseline.name;
    if (engine) return engine === 'llama.cpp';
    return !/\.safetensors$/i.test(m.weights?.checkpoint?.file || '');
  }

  // The Loom numerator stays fixed. Best chooses the maximum throughput independently per workload.
  function bench(perf, comparable = true) {
    if (!comparable || (perf.baseline?.name && perf.baseline.name !== 'llama.cpp')) {
      const timed = ms => Object.entries(ms || {}).some(([k, m]) => k !== 'spec_acceptance' && m?.loom > 0);
      const source = timed(perf.metrics) || !perf.devlab ? perf : perf.devlab;
      return { date: source.date, source: source.source,
        metrics: Object.fromEntries(Object.entries(source.metrics || {}).map(([k, m]) =>
          [k, { ...m, llamacpp: null, speedup: null, backend: null, baselineSource: null, baselineDate: null }])) };
    }
    const b = rocmBench(perf), vulkan = perf.baselines && perf.baselines.vulkan;
    const metrics = Object.fromEntries(Object.entries(b.metrics || {}).map(([key, m]) => {
      const r = m.llamacpp > 0 ? m.llamacpp : null;
      const v0 = vulkan && vulkan.metrics[key] && vulkan.metrics[key].llamacpp;
      const v = v0 > 0 ? v0 : null;
      const backend = BASELINE === 'best' ? (v != null && (r == null || v > r) ? 'vulkan' : 'rocm') : BASELINE;
      const value = backend === 'vulkan' ? v : r;
      return [key, { ...m, llamacpp: value, backend, baselineSource: backend === 'vulkan' ? vulkan && vulkan.source : b.source,
        baselineDate: backend === 'vulkan' ? vulkan && vulkan.date : b.date,
        speedup: m.loom > 0 && value > 0 ? m.loom / value : null }];
    }));
    return { ...b, metrics };
  }

  function baselineToggle() {
    return `<div class="settings-row baseline-control"><span class="gpu-fold-l">llama.cpp comparison</span><nav class="gpu-tg" aria-label="llama.cpp comparison">${Object.keys(BASELINES).map(key =>
      `<a data-keep-href data-baseline="${key}" href="${esc(link(location.href, { baseline: key === 'rocm' ? null : key }))}" class="${key === BASELINE ? 'on' : ''}"${key === BASELINE ? ' aria-current="true"' : ''}>${key === 'best' ? 'Best of both' : key === 'rocm' ? 'ROCm' : 'Vulkan'}</a>`).join('')}</nav></div>`;
  }
  function paintBaseline() {
    document.querySelectorAll('[data-baseline-slot]').forEach(e => { e.innerHTML = baselineToggle(); });
    document.querySelectorAll('[data-baseline-name]').forEach(e => { e.textContent = BASELINES[BASELINE]; });
  }

  function setBaseline(value, { push = true } = {}) {
    const next = resolveBaseline(value);
    if (next === BASELINE) return;
    BASELINE = next;
    baselineParam();
    compute();
    if (push) history.pushState(null, '', link(location.href));
    paintBaseline();
    if (window.LOOM_CARRY_ALL) window.LOOM_CARRY_ALL();
    document.dispatchEvent(new CustomEvent('loom:baseline'));
  }

  function enrich(s) {
    const eligible = llamaComparable(s) && s.performance.program_identity !== 'unknown';
    const b = bench(s.performance, eligible), metrics = b.metrics;
    const comparisonAvailable = eligible && Object.values(metrics).some(m => m.loom > 0
      && m.llamacpp > 0 && Number.isFinite(m.speedup) && m.speedup > 0);
    const pair = k => metrics[k] && metrics[k].speedup != null ? { ...METRIC[k], ...metrics[k] } : null;
    const measured = METRICS.map(m => pair(m.key)).filter(Boolean);
    const byGroup = g => geomean(measured.filter(m => m.group === g).map(m => m.speedup));
    const g = gateCounts(s.gates);
    const applicable = g.pass + g.fail + g.unknown;
    const val = k => (metrics[k] || {}).loom;
    return {
      ...s,
      id: s.checkpoint,
      quant: s.weights.checkpoint.quant,
      sizeBytes: s.weights.checkpoint.size,
      baseRepo: s.weights.checkpoint.repo,
      org: s.weights.checkpoint.repo.split('/')[0],
      bench: b,
      comparisonAvailable,
      measured,
      pair,
      score: comparisonAvailable ? geomean(measured.map(m => m.speedup)) : null,
      decodeScore: byGroup('decode'),
      prefillScore: byGroup('prefill'),
      streamsScore: byGroup('streams'),
      decodeTok: val('decode'),
      prefillTok: val('prefill_2k'),
      streamsTok: val('streams4'),
      wins: measured.filter(m => m.speedup > 1.005).length,
      losses: measured.filter(m => m.speedup < 0.995).length,
      best: measured.reduce((a, b) => (!a || b.speedup > a.speedup ? b : a), null),
      worst: measured.reduce((a, b) => (!a || b.speedup < a.speedup ? b : a), null),
      gatesApplicable: applicable,
      gatesPass: g.pass,
      verified: applicable > 0 && g.fail === 0 && g.unknown === 0,
      vision: s.features.image_input === 'yes',
      tools: s.features.tool_calling === 'yes',
      spec: s.features.speculative_decoding === 'yes',
      thinking: s.features.thinking === 'yes',
    };
  }

  // The selected GPU's models, best first. One array for the page's lifetime: a GPU switch refills it in place, so
  // every renderer holding it sees the new GPU.
  const models = [];
  function compute() {
    models.length = 0;
    models.push(...DATA.models.map(s => onGpu(s, GPU)).filter(Boolean).map(enrich)
      .sort((a, b) => (b.score || 0) - (a.score || 0)));
    models.forEach((m, i) => { m.rank = i + 1; });
  }
  compute();

  // --- formatting ---
  const pct = x => {
    if (x == null) return '—';
    const p = Math.round((x - 1) * 100);
    return p === 0 ? '±0%' : `${p > 0 ? '+' : '−'}${Math.abs(p)}%`;
  };
  const times = x => x == null ? '—' : `${x.toFixed(2)}×`;
  const num = x => x == null ? '—' : x >= 100 ? Math.round(x).toLocaleString('en-US') : x.toFixed(1);
  const gb = b => b == null ? '—' : `${(b / 1e9).toFixed(b < 1e10 ? 1 : 0)} GB`;
  const ctx = t => t == null ? '—' : t >= 1024 ? `${Math.round(t / 1024)}k` : `${t}`;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hf = repo => `https://huggingface.co/${repo}`;
  const rk = m => m.comparisonAvailable === false ? '—' : String(m.rank).padStart(2, '0');
  const href = m => link(`models.html#${encodeURIComponent(m.id)}`);
  const AVATARS = DATA.avatars || {};
  const avatar = (m, cls = '') => AVATARS[m.org]
    ? `<img class="av ${cls}" src="${esc(AVATARS[m.org])}" alt="" title="${esc(m.org)}" loading="lazy" referrerpolicy="no-referrer">`
    : `<span class="av av-na ${cls}" title="${esc(m.org)}">${esc(m.org.charAt(0).toUpperCase())}</span>`;

  // --- inline marks ---
  // Diverging ratio bar centred on 1.0: left half when the reference is faster.
  function ratioBar(r) {
    if (r == null) return '<span class="rb"></span>';
    const w = r >= 1 ? Math.min(1, (r - 1) / 0.8) * 50 : Math.min(1, (1 - r) / 0.5) * 50;
    return `<span class="rb"><i class="${r >= 1 ? 'pos' : 'neg'}" style="width:${w.toFixed(1)}%"></i></span>`;
  }
  const gateStrip = m => namedGates(m.gates).map(([, s]) => s).filter(s => s !== 'n/a')
    .map(s => `<i class="g g-${s}"></i>`).join('');
  const flags = m => FLAGS.map(([l, k, label]) => {
    const on = m.features[k] === 'yes';
    return `<i class="flag ${on ? 'on' : ''}" title="${label}: ${on ? 'yes' : 'no'}">${on ? l : '·'}</i>`;
  }).join('');
  const HOT = new Set();
  const hot = m => HOT.has(m.name) ? '<span class="hot" title="hot model today">🔥</span>' : '';
  const sub = m => [esc(m.org), esc(m.quant), gb(m.sizeBytes),
    m.serve.context_tokens ? `${ctx(m.serve.context_tokens)} ctx` : null,
    m.service.kind !== 'chat' ? esc(m.service.kind) : null].filter(Boolean).join(' · ');

  // Nine-bar speedup profile, one bar per metric, up when Loom is faster.
  function profile(m, { w = 92, h = 26 } = {}) {
    const n = METRICS.length, bw = w / n, mid = h / 2, cap = Math.log(2);
    const bars = METRICS.map((x, i) => {
      const p = m.pair(x.key), cx = i * bw;
      if (!p) return `<rect x="${(cx + bw / 2 - 1).toFixed(1)}" y="${mid - 1}" width="2" height="2" class="pf-na"/>`;
      const v = Math.max(-1, Math.min(1, Math.log(p.speedup) / cap)) * (mid - 1);
      const y = v >= 0 ? mid - v : mid, hh = Math.max(1, Math.abs(v));
      return `<rect x="${(cx + 1).toFixed(1)}" y="${y.toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${hh.toFixed(1)}" class="${v >= 0 ? 'pf-up' : 'pf-dn'}"><title>${x.label} ${x.detail}: ${times(p.speedup)}</title></rect>`;
    }).join('');
    const sep = [3, 8].map(i => `<line x1="${i * bw}" x2="${i * bw}" y1="2" y2="${h - 2}" class="pf-sep"/>`).join('');
    return `<svg class="pf" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-label="per-metric speedup profile">${sep}<line x1="0" x2="${w}" y1="${mid}" y2="${mid}" class="pf-mid"/>${bars}</svg>`;
  }

  // Render into `el` at its content width and re-render when that width changes. Drawing at the real pixel
  // width keeps chart text readable on narrow screens. At or above `from` (default `max`) it draws at `max`,
  // the width the chart is designed at, so wide layouts are unchanged. Returns a function that forces a redraw.
  function fit(el, max, render, from = max) {
    let w0 = 0;
    const draw = force => {
      const cs = getComputedStyle(el);
      const cw = Math.round(el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
      const w = !cw || cw >= from ? max : cw;
      if (w === w0 && force !== true) return;
      w0 = w;
      el.innerHTML = render(w);
    };
    draw();
    if (window.ResizeObserver) new ResizeObserver(draw).observe(el);
    return () => draw(true);
  }

  // Two-engine curve across a metric group (absolute tok/s), for cards and the drawer.
  function curve(m, group, { w = 260, h = 70, axes = false } = {}) {
    const xs = group === 'prefill' ? PREFILL : DECODE;
    const pts = xs.map(x => m.pair(x.key));
    const vals = pts.filter(Boolean).flatMap(p => [p.loom, p.llamacpp]);
    if (!vals.length) return `<div class="curve-na">${group} not measured</div>`;
    const padL = axes ? 46 : 4, padR = axes ? 12 : 4, padT = axes ? 12 : 6, padB = axes ? 22 : 6;
    const lo = 0, hi = Math.max(...vals) * 1.1;
    const X = i => padL + (xs.length === 1 ? 0 : i * (w - padL - padR) / (xs.length - 1));
    const Y = v => padT + (1 - (v - lo) / (hi - lo)) * (h - padT - padB);
    const line = (k, cls) => {
      const segs = []; let cur = [];
      pts.forEach((p, i) => { if (p) cur.push(`${X(i).toFixed(1)},${Y(p[k]).toFixed(1)}`); else if (cur.length) { segs.push(cur); cur = []; } });
      if (cur.length) segs.push(cur);
      return segs.map(s => `<polyline points="${s.join(' ')}" class="${cls}"/>`).join('');
    };
    const dots = (k, cls) => pts.map((p, i) => p ? `<rect x="${(X(i) - 2.5).toFixed(1)}" y="${(Y(p[k]) - 2.5).toFixed(1)}" width="5" height="5" class="${cls}"><title>${xs[i].label} ${xs[i].detail} · ${k === 'loom' ? 'loom' : 'llama.cpp ' + (p.backend === 'vulkan' ? 'Vulkan' : 'ROCm')} ${num(p[k])} tok/s</title></rect>` : '').join('');
    let grid = '';
    if (axes) {
      const step = niceStep(hi / 4);
      for (let v = 0; v <= hi; v += step) grid += `<line x1="${padL}" x2="${w - padR}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="ax-grid"/><text x="${padL - 6}" y="${(Y(v) + 3).toFixed(1)}" class="ax-t" text-anchor="end">${v >= 1000 ? num(v) : +v.toFixed(1)}</text>`;
      grid += xs.map((x, i) => `<text x="${X(i).toFixed(1)}" y="${h - 6}" class="ax-t" text-anchor="middle">${x.x}</text>`).join('');
    }
    return `<svg class="curve${axes ? ' axes' : ''}" viewBox="0 0 ${w} ${h}"${axes ? '' : ' preserveAspectRatio="none"'} style="aspect-ratio:${w}/${h}">${grid}${line('llamacpp', 'c-ref')}${line('loom', 'c-loom')}${dots('llamacpp', 'd-ref')}${dots('loom', 'd-loom')}</svg>`;
  }

  function niceStep(x) {
    const p = Math.pow(10, Math.floor(Math.log10(x))), f = x / p;
    return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p;
  }

  // --- collection card ---
  function referenceLabel(performance, unknownLabel) {
    const baseline = performance.baseline;
    if (baseline) return [baseline.name, baseline.version].filter(Boolean).join(' · ');
    return performance.llamacpp_build ? `llama.cpp · ${performance.llamacpp_build}` : unknownLabel;
  }

  function card(m) {
    if (m.comparisonAvailable === false) return `<a class="mcard" href="${href(m)}" data-id="${esc(m.id)}">
      <div class="mc-name">${avatar(m)}<span>${esc(m.name)}</span></div><div class="mc-sub">${sub(m)}</div>
      <p class="fine">${esc(referenceLabel(m.performance, 'Reference engine not recorded'))}.</p>
      <p class="fine">Current comparison unavailable; historical measurements are retained separately.</p>
      <p class="fine">Open for measurement provenance, historical rows and source quick start.</p>
      <div class="mc-marks"><span class="flags">${flags(m)}</span><span class="strip">${gateStrip(m)}</span></div></a>`;
    const d = m.pair('decode'), pf = m.pair('prefill_2k');
    return `
      <a class="mcard" href="${href(m)}" data-id="${esc(m.id)}">
        <div class="mc-top"><span class="mc-rank">#${rk(m)}</span><span class="mc-score ${m.score < 1 ? 'lo' : ''}">${times(m.score)}</span></div>
        <div class="mc-name">${avatar(m)}<span>${esc(m.name)}</span>${hot(m)}</div>
        <div class="mc-sub">${sub(m)}</div>
        <div class="mc-marks"><span class="flags">${flags(m)}</span><span class="strip">${gateStrip(m)}</span><span class="mc-gt">${m.gatesPass}/${m.gatesApplicable}</span></div>
        <div class="mc-charts">
          <div><span class="mc-l">prefill tok/s · 1k→32k</span>${curve(m, 'prefill', { w: 200, h: 54 })}</div>
          <div><span class="mc-l">decode tok/s · short→32k</span>${curve(m, 'decode', { w: 120, h: 54 })}</div>
        </div>
        <div class="mc-nums">
          <span><b>${d ? num(d.loom) : '—'}</b><small>${d ? num(d.llamacpp) : '—'}</small>decode</span>
          <span><b>${pf ? num(pf.loom) : '—'}</b><small>${pf ? num(pf.llamacpp) : '—'}</small>prefill 2k</span>
          <span><b>${m.wins}/${m.measured.length}</b><small>&nbsp;</small>wins</span>
          <span class="mc-pf">${profile(m, { w: 72, h: 22 })}</span>
        </div>
      </a>`;
  }

  // --- leaderboard table ---
  const ratioCell = r => `<span class="${r != null && r < 1 ? 'lo' : ''}">${times(r)}</span>`;
  const tokCell = p => p ? `<b>${num(p.loom)}</b><small>${num(p.llamacpp)}</small>` : '<span class="faint">—</span>';
  const COLUMNS = [
    { key: 'rank', label: '#', get: m => m.rank, cls: 'num', asc: true },
    { key: 'name', label: 'model', get: m => m.name.toLowerCase(), cls: 'name', asc: true },
    { key: 'profile', label: 'profile <span class="th-sub">dec · pre · 4×</span>', get: m => m.wins, cls: 'pfc hide-s' },
    { key: 'gates', label: 'gates', get: m => m.gatesApplicable ? m.gatesPass / m.gatesApplicable : 0, cls: 'gates hide-m' },
    { key: 'decodeTok', label: 'decode<span class="th-sub">tok/s</span>', get: m => m.decodeTok || 0, cls: 'num tok hide-s' },
    { key: 'prefillTok', label: 'prefill 2k<span class="th-sub">tok/s</span>', get: m => m.prefillTok || 0, cls: 'num tok hide-s' },
    { key: 'streamsTok', label: '4 streams<span class="th-sub">tok/s</span>', get: m => m.streamsTok || 0, cls: 'num tok hide-m' },
    { key: 'decodeScore', label: 'dec ×', get: m => m.decodeScore || 0, cls: 'num sx hide-l' },
    { key: 'prefillScore', label: 'pre ×', get: m => m.prefillScore || 0, cls: 'num sx hide-l' },
    { key: 'streamsScore', label: '4× ×', get: m => m.streamsScore || 0, cls: 'num sx hide-l' },
    { key: 'score', label: 'overall', get: m => m.score || 0, cls: 'ratio' },
  ];
  function cell(col, m) {
    switch (col.key) {
      case 'rank': return rk(m);
      case 'name': return `<span class="nm">${avatar(m, 'av-lg')}<span><b title="${esc(m.name)}">${esc(m.name)}</b>${hot(m)}<small>${sub(m)}</small></span></span>`;
      case 'profile': return profile(m);
      case 'gates': return `<span class="strip">${gateStrip(m)}</span><small>${m.gatesPass}/${m.gatesApplicable}</small>`;
      case 'decodeTok': return tokCell(m.pair('decode'));
      case 'prefillTok': return tokCell(m.pair('prefill_2k'));
      case 'streamsTok': return tokCell(m.pair('streams4'));
      case 'decodeScore': return ratioCell(m.decodeScore);
      case 'prefillScore': return ratioCell(m.prefillScore);
      case 'streamsScore': return ratioCell(m.streamsScore);
      case 'score': return `${ratioBar(m.score)}<b>${times(m.score)}</b>`;
    }
  }

  // Pager buttons: prev, page numbers, next, and the range shown.
  function pagerHtml(page, pages, from, to, total) {
    const btn = (p, label, cls = '') => `<button type="button" data-p="${p}" class="${cls}"${p < 0 || p >= pages ? ' disabled' : ''}>${label}</button>`;
    const nums = Array.from({ length: pages }, (_, i) => btn(i, i + 1, i === page ? 'on' : ''));
    return `${btn(page - 1, '← prev', 'step')}${nums.join('')}${btn(page + 1, 'next →', 'step')}<span class="pg-range">${from}–${to} of ${total}</span>`;
  }

  // Sortable leaderboard table. `onOpen(m)` is called when a row is chosen. With `pageSize`, rows are shown that many
  // at a time with a pager after the table.
  function mountTable(el, list, { onOpen, sortKey = 'score', onSort, pageSize } = {}) {
    let key = sortKey, dir = -1, rows = list, page = 0;
    let pager = null;
    if (pageSize) {
      pager = document.createElement('div');
      pager.className = 'pager';
      (el.closest('.tbl-wrap') || el).after(pager);
      pager.addEventListener('click', e => {
        const b = e.target.closest('button[data-p]');
        if (!b || b.disabled) return;
        page = +b.dataset.p;
        render();
        el.closest('.tbl-wrap').scrollIntoView({ block: 'nearest' });
      });
    }
    const render = () => {
      const col = COLUMNS.find(c => c.key === key);
      const sorted = [...rows].sort((a, b) => {
        const x = col.get(a), y = col.get(b);
        return (x < y ? -1 : x > y ? 1 : 0) * dir;
      });
      const pages = pageSize ? Math.max(1, Math.ceil(sorted.length / pageSize)) : 1;
      page = Math.min(page, pages - 1);
      const shown = pageSize ? sorted.slice(page * pageSize, (page + 1) * pageSize) : sorted;
      el.innerHTML = `
        <thead><tr>${COLUMNS.map(c => `<th class="${c.cls}${c.key === key ? ' on' : ''}" data-k="${c.key}">${c.label}${c.key === key ? `<i class="arr">${dir < 0 ? '↓' : '↑'}</i>` : ''}</th>`).join('')}</tr></thead>
        <tbody>${shown.map(m => `<tr data-id="${esc(m.id)}" tabindex="0"${HOT.has(m.name) ? ' class="is-hot"' : ''}>${COLUMNS.map(c => `<td class="${c.cls}">${cell(c, m)}</td>`).join('')}</tr>`).join('')}</tbody>`;
      if (!sorted.length) el.querySelector('tbody').innerHTML = `<tr class="empty"><td colspan="${COLUMNS.length}">no model matches · <a href="submit.html">port one →</a></td></tr>`;
      if (pager) {
        pager.hidden = pages < 2;
        pager.innerHTML = pagerHtml(page, pages, page * pageSize + 1, page * pageSize + shown.length, sorted.length);
      }
    };
    const sortBy = (k, d) => {
      if (k === key && d == null) dir = -dir;
      else { key = k; dir = d != null ? d : (COLUMNS.find(c => c.key === k).asc ? 1 : -1); }
      page = 0;
      render();
      if (onSort) onSort(key, dir);
    };
    el.addEventListener('click', e => {
      const th = e.target.closest('th');
      if (th) { sortBy(th.dataset.k); return; }
      const tr = e.target.closest('tr[data-id]');
      if (tr && onOpen) onOpen(models.find(m => m.id === tr.dataset.id));
    });
    el.addEventListener('keydown', e => {
      const tr = e.target.closest('tr[data-id]');
      if (tr && e.key === 'Enter' && onOpen) onOpen(models.find(m => m.id === tr.dataset.id));
    });
    render();
    return { update: l => { rows = l; page = 0; render(); }, sortBy };
  }

  // --- index-wide numbers ---
  function stats() {
    const all = models.flatMap(m => m.measured.map(x => ({ ...x, m })));
    const best = all.reduce((a, b) => (!a || b.speedup > a.speedup ? b : a), null);
    const gp = models.reduce((s, m) => s + m.gatesPass, 0), ga = models.reduce((s, m) => s + m.gatesApplicable, 0);
    return {
      models: models.length,
      orgs: new Set(models.map(m => m.org)).size,
      runs: all.length,
      wins: all.filter(x => x.speedup > 1.005).length,
      median: median(all.map(x => x.speedup)),
      best,
      bytes: models.reduce((s, m) => s + m.sizeBytes, 0),
      gatesPass: gp, gatesApplicable: ga,
      tools: models.filter(m => m.tools).length,
      vision: models.filter(m => m.vision).length,
      spec: models.filter(m => m.spec).length,
      verified: models.filter(m => m.verified).length,
      maxCtx: Math.max(...models.map(m => m.serve.context_tokens || 0)),
      generated: DATA.generated || null,
    };
  }

  // Only complete source-card blocks can supply commands; missing source remains visibly unavailable.
  function sourceQuickstart(m, gpu = GPU) {
    const q = (m.quickstart || {})[gpu.id];
    return q && Array.isArray(q.blocks) && q.install && q.fetch && q.serve ? q : null;
  }
  function quickstartBlocks(m, q) {
    if (!q) return null;
    const blocks = [...q.blocks];
    const request = m.shared_request;
    if (request && typeof request.heading === 'string' && Array.isArray(request.blocks)) {
      blocks.push({kind:'heading', text:request.heading}, ...request.blocks);
    }
    return blocks;
  }
  function missingQuickstart(m) {
    return `Quick start unavailable for this GPU. See the source card: https://huggingface.co/${m.repo}/blob/${m.revision || 'main'}/README.md#quick-start`;
  }
  const fetchCmd = (m, gpu = GPU) => sourceQuickstart(m, gpu)?.fetch || missingQuickstart(m);
  const serveCmd = (m, gpu = GPU) => sourceQuickstart(m, gpu)?.serve || missingQuickstart(m);
  const installCmd = (m, gpu = GPU) => sourceQuickstart(m, gpu)?.install || missingQuickstart(m);
  function quickstart(m, gpu = GPU) {
    const q = sourceQuickstart(m, gpu);
    return q ? quickstartBlocks(m, q).map(b => b.kind === 'heading' ? `## ${b.text}` : b.text).join('\n\n') : missingQuickstart(m);
  }
  function quickstartHtml(m, gpu = GPU) {
    const q = sourceQuickstart(m, gpu);
    const source = `https://huggingface.co/${m.repo}/blob/${q?.source_revision || m.revision || 'main'}/README.md#quick-start`;
    return (q ? quickstartBlocks(m, q).map(b => b.kind === 'heading'
      ? `<h4>${esc(b.text)}</h4>`
      : b.kind === 'code'
      ? `<div class="code"><div class="code-head"><span>shell</span><button class="copy" data-copy>copy</button></div><pre><code>${esc(b.text)}</code></pre></div>`
      : `<p class="fine" style="white-space:pre-wrap">${esc(b.text)}</p>`).join('')
      : '<p>Quick start unavailable for this GPU.</p>')
      + `<p class="fine"><a class="u" href="${esc(source)}" target="_blank" rel="noopener">Source card quick start ↗</a></p>`;
  }

  function referencePanel(m) {
    const p = m.performance, baseline = p.baseline;
    const label = referenceLabel(p, 'Reference engine not recorded in this frozen snapshot');
    const source = s => s ? (s.url ? `<a class="u" href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.kind)} ${esc(s.run || '')} ↗</a>` : esc(s.kind || 'source')) : 'not recorded';
    const refs = new Map();
    for (const metrics of [p.metrics, p.devlab?.metrics]) for (const row of Object.values(metrics || {})) {
      if (row.baseline != null && row.baseline_from) refs.set(JSON.stringify(row.baseline_from), row.baseline_from);
    }
    const card = `https://huggingface.co/${m.repo}/blob/${m.revision}/README.md`;
    return `<p>${esc(label)}. Current comparison unavailable; historical rows are shown separately and excluded from current ratios.</p>
      <p class="fine">Loom measurement: ${source(m.bench.source)} · ${esc(m.bench.date || '')}.</p>
      <p class="fine">Reference measurement: ${refs.size ? [...refs.values()].map(r => `${source(r.source)} · ${esc(r.date || '')}`).join('; ') : 'source not recorded in this snapshot'}.</p>
      ${(baseline?.differs || []).map(note => `<p class="fine">${esc(note)}</p>`).join('')}
      <p><a class="u" href="${esc(card)}" target="_blank" rel="noopener">Pinned source card and full measurements ↗</a></p>`;
  }

  function measurementProvenance(m) {
    const p = m.performance || {}, entries = p.named_machine_sources || [];
    const sources = entries.length ? entries : p.source?.kind === 'machine'
      ? [{ date: p.date, programs_sha256: p.programs_sha256, source: p.source }] : [];
    const machine = sources.map(x => {
      const s = x.source || {}, d = s.device || {}, sdk = s.hrx_loom || {};
      const host = [d.cpu, d.gpu, d.os].filter(Boolean).map(esc).join(' · ');
      const runtime = [sdk.hrx_loom && `hrx-loom ${sdk.hrx_loom}`, sdk.hrx_system_sha && `hrx-system ${sdk.hrx_system_sha}`].filter(Boolean).map(esc).join(' · ');
      return `<p class="fine"><b>Named-machine measurement</b>${host ? ` · ${host}` : ''}${x.date ? ` · ${esc(x.date)}` : ''}${runtime ? ` · ${runtime}` : ''}${x.programs_sha256 ? `<br>programs SHA-256: <code>${esc(x.programs_sha256)}</code>` : ''}</p>`;
    }).join('');
    const history = p.historical_programs || [];
    const historical = history.length ? `<h3>historical program measurements</h3>
      <p class="fine">These rows are retained for reference and excluded from current scores, ranks, and llama.cpp comparisons because current-program equivalence was not established.</p>
      ${history.map(h => {
        const source = h.source || {};
        const rows = Object.entries(h.metrics || {}).map(([key, row]) => {
          const label = METRIC[key] ? `${METRIC[key].label} · ${METRIC[key].detail}` : key;
          const value = n => key === 'spec_acceptance' ? `${(n * 100).toFixed(1)}%` : `${num(n)} tok/s`;
          return `<tr><td>${esc(label)}</td><td>${row.loom == null ? '—' : value(row.loom)}</td><td>${row.baseline == null ? '—' : value(row.baseline)}</td></tr>`;
        }).join('');
        const src = source.url ? `<a class="u" href="${esc(source.url)}" target="_blank" rel="noopener">${esc(source.kind || 'source')} ${esc(source.run || '')} ↗</a>` : esc(source.kind || 'source not recorded');
        const identity = h.programs_sha256 ? `programs ${esc(h.programs_sha256)}` : 'program hash not recorded';
        return `<details class="historical-run"><summary>${esc(h.date || 'date not recorded')} · ${esc(source.kind || 'source not recorded')} · ${identity}</summary>
          <p class="fine">Measurement source: ${src}</p>${h.program_identity === 'not_recorded' ? '<p class="fine">The program hash was not recorded, so equivalence to the current program cannot be checked.</p>' : ''}
          <div class="table-wrap"><table><thead><tr><th>workload</th><th>Loom</th><th>recorded baseline</th></tr></thead><tbody>${rows}</tbody></table></div></details>`;
      }).join('')}
      <p><a class="u" href="https://huggingface.co/${esc(m.repo)}/blob/${esc(m.revision || 'main')}/README.md" target="_blank" rel="noopener">Pinned card with full historical measurements ↗</a></p>` : '';
    const current = p.programs_sha256 ? `<p class="fine">Current program SHA-256: <code>${esc(p.programs_sha256)}</code></p>` : '';
    const unknown = p.program_identity === 'unknown' ? '<p class="fine">Current package program files were unavailable at the pinned revision. Measurements remain historical because current program identity is unknown.</p>' : '';
    return machine || historical || current || unknown ? `<section class="measurement-provenance">${machine}${current}${unknown}${historical}</section>` : '';
  }

  // The GPU toggle: one link per GPU (a link, so it can be opened in a new tab or shared). `compact` is the nav's.
  function gpuToggle({ compact = false } = {}) {
    return `<nav class="gpu-tg${compact ? ' compact' : ''}" aria-label="GPU">${GPUS.map(g => {
      const on = g.id === GPU.id;
      return `<a href="${esc(gpuLink(g))}" data-keep-href data-gpu-id="${esc(g.id)}" class="${on ? 'on' : ''}"${on ? ' aria-current="true"' : ''} title="${esc(g.name)}${g.spec ? ` · ${esc(g.spec)}` : ''} · ${g.models} models">${esc(g.short)}${compact ? '' : `<small>${g.models}</small>`}</a>`;
    }).join('')}</nav>`;
  }

  // Fill [data-gpu="<field>"] elements with the selected GPU's field (short, name, spec) and (re)draw every toggle:
  // [data-gpu-toggle] holds the full one, #navGpu the compact one.
  function paintGpu() {
    document.querySelectorAll('[data-gpu]').forEach(e => { const v = GPU[e.dataset.gpu]; if (v != null) e.textContent = v; });
    document.querySelectorAll('[data-gpu-toggle] [data-gpu-slot]').forEach(e => { e.innerHTML = gpuToggle(); });
    const nav = document.getElementById('navGpu');
    if (nav) nav.innerHTML = gpuToggle({ compact: true });
  }

  // Switch GPU in place: no reload (no flicker, scroll kept). The URL gets the new ?gpu= (a history entry, so Back
  // switches back), links between pages are rewritten, and pages re-render on the 'loom:gpu' event.
  function setGpu(id, { push = true } = {}) {
    const g = GPUS.find(x => x.id === id) || GPUS[0];
    if (g === GPU) return;
    GPU = g;
    setParam();
    compute();
    if (push) history.pushState(null, '', gpuLink(g));
    paintGpu();
    paintBaseline();
    if (window.LOOM_CARRY_ALL) window.LOOM_CARRY_ALL();
    document.dispatchEvent(new CustomEvent('loom:gpu', { detail: g }));
  }

  function mountGpu() {
    document.querySelectorAll('[data-gpu-toggle]').forEach(e => { e.hidden = GPUS.length < 2; });
    paintGpu();
    paintBaseline();
    document.addEventListener('click', e => {
      const baseline = e.target.closest && e.target.closest('a[data-baseline]');
      if (baseline && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
        e.preventDefault(); setBaseline(baseline.dataset.baseline); return;
      }
      const a = e.target.closest && e.target.closest('a[data-gpu-id]');
      if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;   // new tab etc.: the plain link
      e.preventDefault();
      setGpu(a.dataset.gpuId);
    });
    addEventListener('popstate', () => {
      const q = new URLSearchParams(location.search);
      setGpu(q.get('gpu'), { push: false });
      setBaseline(q.get('baseline'), { push: false });
    });
  }

  // The Clipboard API exists only on https and localhost; anywhere else (a preview over plain http) copy through a
  // hidden textarea with execCommand, which still works there.
  async function copyText(text) {
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; } } catch (e) {}
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    ta.remove();
    return ok;
  }

  function copyButtons(root = document) {
    root.querySelectorAll('[data-copy]').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', async () => {
        const code = btn.closest('.code').querySelector('code').cloneNode(true);
        code.querySelectorAll('.p, .gpu-alt:not(.on)').forEach(n => n.remove());   // prompts, other GPUs' commands
        const text = code.textContent;
        const ok = await copyText(text.trim());
        btn.textContent = ok ? 'copied' : 'select + ctrl-c';
        setTimeout(() => { btn.textContent = 'copy'; }, 1400);
      });
    });
  }

  function reveal() {
    const els = document.querySelectorAll('.reveal');
    if (!('IntersectionObserver' in window)) { els.forEach(e => e.classList.add('in')); return; }
    const io = new IntersectionObserver(entries => entries.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    }), { threshold: 0.05 });
    els.forEach(e => io.observe(e));
  }

  document.addEventListener('DOMContentLoaded', () => mountGpu());   // before navbar.js docks the toggle

  return {
    get BASELINE() { return BASELINE; }, get baselineName() { return BASELINES[BASELINE]; }, BASELINES, setBaseline, baselineToggle,
    get GPU() { return GPU; }, GPUS, gpuOf, gpuLink, link, views, preset, gpuToggle, setGpu, all: DATA.models,
    METRICS, METRIC, DECODE, PREFILL, FEATURES, FLAGS, GATES, namedGates, gateCounts, models, stats, median, geomean, bench,
    pct, times, num, gb, ctx, esc, hf, rk, href, niceStep, avatar,
    ratioBar, gateStrip, flags, sub, hot, profile, curve, fit, card, mountTable, quickstart, quickstartHtml,
    fetchCmd, serveCmd, installCmd, sourceQuickstart, referencePanel, measurementProvenance, copyButtons, reveal,
  };
})();
