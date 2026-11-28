// Dispatcher Lab playground: sends the configuration and test requests to the Dispatcher Lab
// API (Spring Boot native on AWS Lambda) and renders the verdict and rule trace.
// All user input is rendered with textContent, never as HTML.
(() => {
  const API = 'https://3jrtxdbhne5b6mtnx3iwkjpk2i0vqvcw.lambda-url.eu-north-1.on.aws';
  const MAX_REQUESTS = 50;

  const PRESETS = {
    publish: {
      config: `/farms {
  /publishfarm {
    /filter {
      # 1. Deny everything...
      /0001 { /type "deny" /url "*" }

      # 2. ...then open up what the site needs
      /0010 { /type "allow" /method '(GET|HEAD)' /path "/content/*" /extension '(html|json|jpe?g|png|svg)' }
      /0020 { /type "allow" /method "GET" /url "/etc.clientlibs/*" }

      # 3. Close known dangerous selectors again
      /0030 { /type "deny" /selectors '(feed|rss|pages|languages|blueprint|infinity|tidy|sysview|docview|query|[0-9-]+|jcr:content)' /extension '(json|xml|html|feed)' }
      /0040 { /type "deny" /path "/content/*" /query "debug=*" }

      # 4. Allow the contact form POST
      /0050 { /type "allow" /method "POST" /path "/content/*" /selectors "form" /extension "html" }
    }
  }
}`,
      requests: `GET /content/site/en.html
GET /content/site/en.model.json
GET /content/site/en.infinity.json
GET /content/site/en.2.json
GET /content/site/en.html?debug=layout
POST /content/site/contact.form.html
POST /content/site/en.html
GET /etc.clientlibs/site/clientlibs/main.min.css
GET /system/console/bundles`,
    },
    selectors: {
      config: `/filter {
  /0001 { /type "deny" /url "*" }
  /0010 { /type "allow" /path "/content/*" /extension '(html|json)' }

  # Looks safe... but the regex must match the WHOLE selector string
  /0020 { /type "deny" /selectors '(infinity|tidy|[0-9]+)' /extension "json" }
}`,
      requests: `GET /content/site/en.infinity.json
GET /content/site/en.tidy.json
GET /content/site/en.tidy.infinity.json
GET /content/site/en.1.json
GET /content/site/en.tidy.5.json`,
    },
    mistakes: {
      config: `/filter {
  # No initial deny-all: anything not matched is ALLOWED by default
  /0001 { /type "allow" /glob "GET /content/*" }
  /0002 { /type "deny" /extension '(json' }
  /0003 { /url "/libs/*" }
  /0004 { /type "deny" /path "/system/*" /colour "red" }
  /0004 { /type "deny" /path "/crx/*" }
}`,
      requests: `GET /content/site/en.html
GET /libs/granite/core/content/login.html
GET /bin/querybuilder.json?path=/content
POST /system/console/bundles`,
    },
  };

  const $ = (id) => document.getElementById(id);
  const form = $('pg-form');
  const config = $('config');
  const requests = $('requests');
  const preset = $('preset');
  const status = $('pg-status');
  const results = $('results');
  const runBtn = $('run');
  const apiStatus = $('api-status');

  // ---------- helpers ----------

  const el = (tag, props = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    for (const child of children.flat(Infinity)) {
      if (child == null || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  };

  const setStatus = (text, kind) => {
    status.textContent = text || '';
    status.className = 'pg-status' + (kind ? ' is-' + kind : '');
  };

  /** Selects a 1-based line in the configuration textarea and scrolls it into view. */
  const goToLine = (line, column) => {
    const lines = config.value.split('\n');
    if (!line || line > lines.length) return;
    let start = 0;
    for (let i = 0; i < line - 1; i++) start += lines[i].length + 1;
    const end = start + lines[line - 1].length;
    config.focus();
    config.setSelectionRange(column ? start + column - 1 : start, end);
    const lineHeight = parseFloat(getComputedStyle(config).lineHeight) || 20;
    config.scrollTop = Math.max(0, (line - 4) * lineHeight);
  };

  const requestLines = () => requests.value.split('\n').map((s) => s.trim()).filter(Boolean);

  // ---------- shareable links (state lives in the URL fragment, never sent to a server) ----------

  const toB64url = (bytes) => {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

  const pipe = async (bytes, stream) =>
    new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

  const encodeState = async (state) => {
    const json = new TextEncoder().encode(JSON.stringify(state));
    if ('CompressionStream' in window) return 'z' + toB64url(await pipe(json, new CompressionStream('deflate-raw')));
    return 'j' + toB64url(json);
  };

  const decodeState = async (hash) => {
    const kind = hash[0];
    let bytes = fromB64url(hash.slice(1));
    if (kind === 'z') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
    else if (kind !== 'j') throw new Error('unknown format');
    const state = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof state.c !== 'string' || typeof state.r !== 'string') throw new Error('bad state');
    return state;
  };

  // ---------- rendering ----------

  const verdictBadge = (allowed) =>
    el('span', { class: 'verdict ' + (allowed ? 'is-allow' : 'is-deny') }, allowed ? '✓ Permitida' : '⛔ Bloqueada');

  const ruleLink = (rule, line) =>
    el('button', { type: 'button', class: 'rule-link', title: `Ir a la línea ${line}`, onclick: () => goToLine(line) }, rule, el('span', { class: 'muted' }, ` · línea ${line}`));

  const renderDecomposition = (req) => {
    const rows = [
      ['método', req.method],
      ['path', req.path],
      ['selectores', req.selectors.length ? req.selectors.join('.') : '—'],
      ['extensión', req.extension || '—'],
      ['sufijo', req.suffix || '—'],
      ['query', req.query || '—'],
    ];
    return el('dl', { class: 'decomp' }, rows.map(([k, v]) => el('div', {}, el('dt', { text: k }), el('dd', {}, el('code', { text: v })))));
  };

  const renderTrace = (filter) => {
    const table = el('table', { class: 'trace' },
      el('thead', {}, el('tr', {}, el('th', { text: 'Regla' }), el('th', { text: 'Tipo' }), el('th', { text: 'Condiciones (patrón ← valor de la petición)' }), el('th', { text: '¿Coincide?' }))));
    const body = el('tbody');
    for (const rule of filter.trace) {
      const deciding = rule.rule === filter.decidingRule && rule.line === filter.decidingRuleLine;
      const conds = rule.conditions.length
        ? rule.conditions.map((c) => el('div', { class: 'cond ' + (c.matched ? 'ok' : 'ko') },
            el('code', { text: c.property }), ' ',
            el('code', { class: 'pattern', text: c.kind === 'regex' ? `'${c.pattern}'` : `"${c.pattern}"` }),
            ' ← ', el('code', { class: 'actual', text: c.actual === '' ? '(vacío)' : c.actual }),
            el('span', { class: 'mark', text: c.matched ? ' ✓' : ' ✗' })))
        : el('span', { class: 'muted', text: 'sin condiciones (coincide siempre)' });
      body.append(el('tr', { class: (rule.matched ? 'matched' : 'unmatched') + (deciding ? ' deciding' : '') },
        el('td', {}, ruleLink(rule.rule, rule.line)),
        el('td', {}, el('span', { class: 'type type-' + rule.type.toLowerCase(), text: rule.type.toLowerCase() })),
        el('td', {}, conds),
        el('td', { class: 'match' }, rule.matched ? (deciding ? '✓ decide' : '✓') : '—')));
    }
    table.append(body);
    return el('div', { class: 'trace-wrap' }, table);
  };

  const renderOutcome = (outcome, index) => {
    if (outcome.error) {
      return el('article', { class: 'outcome card is-invalid' },
        el('header', { class: 'outcome-head' }, el('code', { class: 'req', text: outcome.input }), el('span', { class: 'verdict is-invalid', text: 'Petición no válida' })),
        el('p', { class: 'muted', text: outcome.error }));
    }
    const f = outcome.filter;
    const why = f.decidingRule
      ? el('p', { class: 'why' }, 'Decide ', ruleLink(f.decidingRule, f.decidingRuleLine), ` (${f.allowed ? 'allow' : 'deny'}), la última regla que coincide.`)
      : el('p', { class: 'why warn' }, 'Ninguna regla coincide, así que Dispatcher la ', el('strong', { text: 'deja pasar por defecto' }), '. Empieza el filtro con un deny de todo.');
    const details = el('details', { class: 'trace-details' }, el('summary', { text: `Ver las ${f.trace.length} reglas evaluadas` }), renderTrace(f));
    if (index === 0) details.open = true;
    return el('article', { class: 'outcome card' },
      el('header', { class: 'outcome-head' }, el('code', { class: 'req', text: `${outcome.request.method} ${outcome.input.replace(/^[A-Za-z]+\s+/, '')}` }), verdictBadge(f.allowed)),
      why, renderDecomposition(outcome.request), details);
  };

  const renderReport = (report) => {
    results.replaceChildren();
    const allowed = report.results.filter((r) => r.filter?.allowed).length;
    const denied = report.results.filter((r) => r.filter && !r.filter.allowed).length;
    results.append(el('div', { class: 'summary' },
      el('span', {}, el('strong', { text: report.ruleCount }), ' reglas', report.farm ? [' en la farm ', el('code', { text: report.farm })] : ''),
      el('span', { class: 'sum-allow' }, el('strong', { text: allowed }), ' permitidas'),
      el('span', { class: 'sum-deny' }, el('strong', { text: denied }), ' bloqueadas')));

    if (report.diagnostics.length) {
      results.append(el('div', { class: 'diagnostics card' },
        el('h2', { text: 'Avisos sobre la configuración' }),
        el('ul', {}, report.diagnostics.map((d) => el('li', { class: 'diag diag-' + d.severity.toLowerCase() },
          el('span', { class: 'sev', text: { ERROR: 'Error', WARNING: 'Aviso', INFO: 'Info' }[d.severity] || d.severity }),
          d.line ? el('button', { type: 'button', class: 'rule-link', onclick: () => goToLine(d.line) }, `línea ${d.line}`) : null,
          el('span', { text: d.message }))))));
    }
    report.results.forEach((o, i) => results.append(renderOutcome(o, i)));
  };

  // ---------- API ----------

  const wake = async () => {
    try {
      const res = await fetch(API + '/api/v1/ping', { cache: 'no-store' });
      apiStatus.dataset.state = res.ok ? 'up' : 'down';
      apiStatus.textContent = res.ok ? 'API lista' : 'API no disponible';
    } catch {
      apiStatus.dataset.state = 'down';
      apiStatus.textContent = 'API no disponible';
    }
  };

  const evaluate = async () => {
    const reqs = requestLines();
    if (!config.value.trim()) return setStatus('Pega una configuración de Dispatcher.', 'error');
    if (!reqs.length) return setStatus('Añade al menos una petición.', 'error');
    if (reqs.length > MAX_REQUESTS) return setStatus(`Máximo ${MAX_REQUESTS} peticiones por evaluación.`, 'error');
    if (reqs.some((r) => r.length > 2048)) return setStatus('Alguna petición supera los 2048 caracteres.', 'error');

    runBtn.disabled = true;
    setStatus(apiStatus.dataset.state === 'up' ? 'Evaluando…' : 'Evaluando… (la primera llamada puede tardar un par de segundos)');
    try {
      const res = await fetch(API + '/api/v1/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ config: config.value, requests: reqs }),
      });
      const data = await res.json().catch(() => ({}));
      apiStatus.dataset.state = 'up';
      apiStatus.textContent = 'API lista';
      if (res.ok) {
        setStatus('');
        renderReport(data);
        results.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      } else if (res.status === 400 && data.line) {
        results.replaceChildren();
        setStatus(`Error de sintaxis en la línea ${data.line}, columna ${data.column}: ${data.detail.replace(/ \(line \d+, column \d+\)$/, '')}`, 'error');
        goToLine(data.line, data.column);
      } else if (res.status === 429) {
        setStatus('Demasiadas evaluaciones seguidas. Espera un minuto y vuelve a probar.', 'error');
      } else {
        results.replaceChildren();
        setStatus(data.detail || `La API respondió con un error (${res.status}).`, 'error');
      }
    } catch {
      apiStatus.dataset.state = 'down';
      apiStatus.textContent = 'API no disponible';
      setStatus('No se ha podido contactar con la API. Revisa tu conexión e inténtalo de nuevo.', 'error');
    } finally {
      runBtn.disabled = false;
    }
  };

  // ---------- wiring ----------

  const loadPreset = (name) => {
    const p = PRESETS[name] || PRESETS.publish;
    config.value = p.config;
    requests.value = p.requests;
    results.replaceChildren();
    setStatus('');
  };

  form.addEventListener('submit', (e) => { e.preventDefault(); evaluate(); });
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); evaluate(); }
  });
  preset.addEventListener('change', () => { history.replaceState(null, '', location.pathname); loadPreset(preset.value); });

  $('share').addEventListener('click', async () => {
    try {
      const hash = await encodeState({ c: config.value, r: requests.value });
      const url = `${location.origin}${location.pathname}#${hash}`;
      history.replaceState(null, '', '#' + hash);
      await navigator.clipboard.writeText(url);
      setStatus('Enlace copiado: incluye tu configuración y tus peticiones.', 'ok');
    } catch {
      setStatus('No se ha podido copiar el enlace; cópialo de la barra de direcciones.', 'error');
    }
  });

  (async () => {
    const hash = location.hash.slice(1);
    if (hash) {
      try {
        const state = await decodeState(hash);
        config.value = state.c;
        requests.value = state.r;
        setStatus('Configuración cargada desde el enlace.', 'ok');
      } catch {
        loadPreset('publish');
        setStatus('El enlace no es válido; se ha cargado un ejemplo.', 'error');
      }
    } else {
      loadPreset('publish');
    }
    wake();
  })();
})();
