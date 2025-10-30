// public/main.js


// estado de drop
let droppedZipFile = null;

const DEFAULT_SETTINGS = {
  minify: true,
  obfuscatorOptions: {
    compact: true,
    controlFlowFlattening: true,
    controlFlowFlatteningThreshold: 0.8,
    numbersToExpressions: true,
    simplify: true,
    stringArray: true,
    stringArrayEncoding: ['rc4'],
    stringArrayThreshold: 1,
    splitStrings: true,
    splitStringsChunkLength: 5,
    stringArrayShuffle: true,
    selfDefending: true,
    disableConsoleOutput: false,
    renameGlobals: true
  }
};

const OPTION_DEFINITIONS = [
  { key: 'compact', type: 'checkbox', label: 'Compactar saída', hint: 'Remove espaços e quebras para reduzir o tamanho final.' },
  { key: 'controlFlowFlattening', type: 'checkbox', label: 'Control Flow Flattening', hint: 'Mistura blocos lógicos para dificultar a leitura.' },
  { key: 'controlFlowFlatteningThreshold', type: 'range', label: 'Limite do flattening', min: 0, max: 1, step: 0.05, hint: 'Probabilidade de aplicar o flattening em cada bloco.', format: v => `${Math.round(v * 100)}%` },
  { key: 'numbersToExpressions', type: 'checkbox', label: 'Ofuscar números', hint: 'Transforma números em expressões matemáticas equivalentes.' },
  { key: 'simplify', type: 'checkbox', label: 'Simplificar código', hint: 'Limpa código redundante antes da ofuscação.' },
  { key: 'stringArray', type: 'checkbox', label: 'Mover strings para array', hint: 'Extrai strings para um array dedicado.' },
  {
    key: 'stringArrayEncoding',
    type: 'checkbox',
    label: 'Codificar array de strings (RC4)',
    hint: 'Aplica RC4 nas strings sensíveis.',
    get: cfg => Array.isArray(cfg.obfuscatorOptions.stringArrayEncoding) && cfg.obfuscatorOptions.stringArrayEncoding.includes('rc4'),
    set: (cfg, value) => { cfg.obfuscatorOptions.stringArrayEncoding = value ? ['rc4'] : []; }
  },
  { key: 'stringArrayThreshold', type: 'range', label: 'Uso do array de strings', min: 0, max: 1, step: 0.05, hint: 'Controle de chance de extrair cada string.', format: v => `${Math.round(v * 100)}%` },
  { key: 'splitStrings', type: 'checkbox', label: 'Dividir strings longas', hint: 'Divide strings extensas em partes menores.' },
  { key: 'splitStringsChunkLength', type: 'number', label: 'Tamanho dos blocos de string', min: 2, max: 50, step: 1, hint: 'Número de caracteres por bloco ao dividir strings.' },
  { key: 'stringArrayShuffle', type: 'checkbox', label: 'Embaralhar array de strings', hint: 'Mistura a ordem do array para confundir a leitura.' },
  { key: 'selfDefending', type: 'checkbox', label: 'Self defending', hint: 'Dificulta alterações e debugging do código ofuscado.' },
  { key: 'disableConsoleOutput', type: 'checkbox', label: 'Desativar console.*', hint: 'Remove logs e avisos do console.' },
  { key: 'renameGlobals', type: 'checkbox', label: 'Renomear globais', hint: 'Encurta nomes globais para formas menos óbvias.' }
];

let activeConfig = deepClone(DEFAULT_SETTINGS);
const optionInputs = new Map();
const optionDisplays = new Map();

function deepClone(obj){
  return JSON.parse(JSON.stringify(obj));
}

function getOptionValue(cfg, def){
  if (typeof def.get === 'function') return def.get(cfg);
  return cfg.obfuscatorOptions[def.key];
}

function setOptionValue(cfg, def, value){
  if (typeof def.set === 'function') {
    def.set(cfg, value);
  } else {
    cfg.obfuscatorOptions[def.key] = value;
  }
}

function fmtBytes(n){
  if (!n && n !== 0) return '—';
  const u = ['B','KB','MB','GB','TB'];
  let i = 0; let v = n;
  while (v >= 1024 && i < u.length-1){ v/=1024; i++; }
  return `${v.toFixed(v<10 && i>0 ? 1 : 0)} ${u[i]}`;
}

function renderDirChips(files){
  const wrap = document.getElementById('dirChips');
  if (!wrap) return;
  wrap.innerHTML = '';
  if (!files?.length){ return; }

  // mostra até 5 amostras, priorizando .js
  const arr = [...files];
  const jsFirst = arr.sort((a,b)=>{
    const aj = (a.webkitRelativePath||a.name).toLowerCase().endsWith('.js') ? -1 : 1;
    const bj = (b.webkitRelativePath||b.name).toLowerCase().endsWith('.js') ? -1 : 1;
    return aj - bj;
  }).slice(0,5);

  jsFirst.forEach(f=>{
    const rel = f.webkitRelativePath || f.name;
    const c = document.createElement('span');
    c.className = 'chip';
    c.title = rel;
    c.textContent = rel;
    wrap.appendChild(c);
  });

  const total = files.length;
  const jsTotal = countLocalJSFromDirPicker(files);
  const count = document.createElement('span');
  count.className = 'chip count';
  count.textContent = `${jsTotal} .js • ${total} itens`;
  wrap.appendChild(count);
}

function renderZipChip(file){
  const wrap = document.getElementById('zipChip');
  if (!wrap) return;
  wrap.innerHTML = '';
  if (!file) return;
  const c = document.createElement('span');
  c.className = 'chip';
  c.textContent = `${file.name} • ${fmtBytes(file.size)}`;
  wrap.appendChild(c);
  const ok = document.createElement('span');
  ok.className = 'chip badge';
  ok.textContent = 'selecionado';
  wrap.appendChild(ok);
}

function updateDirUI(files){
  const drop = document.getElementById('dirDrop');
  drop?.classList.toggle('has-files', !!files?.length);
  renderDirChips(files||[]);
  showPreCount(countLocalJSFromDirPicker(files||[]));
}

function updateZipUI(file){
  const drop = document.getElementById('zipDrop');
  drop?.classList.toggle('has-files', !!file);
  renderZipChip(file||null);
}



// ===== helpers de contagem =====
function humanCount(n){ return new Intl.NumberFormat('pt-BR').format(n); }
function countLocalJSFromDirPicker(files){
  let count = 0;
  for (const f of files) {
    const rel = f.webkitRelativePath || f.name;
    if (rel.toLowerCase().endsWith('.js') && !/[/\\]node_modules[/\\]/i.test(rel)) count++;
  }
  return count;
}
function showPreCount(n){
  const el = document.getElementById('jsCountWrap');
  if (!el) return;
  el.textContent = n ? `Arquivos .js detectados (prev.): ${humanCount(n)}` : '';
  const i = document.getElementById('insightPreJs');
  if (i) i.textContent = n ? humanCount(n) : '—';
}

// ===== console IA =====
const streamEl = () => document.getElementById('logStream');
function nowTime(){
  const d = new Date();
  return d.toLocaleTimeString('pt-BR', { hour12:false });
}
function addEvent(kind, title, detail){
  const wrap = streamEl();
  if (!wrap) return;

  const item = document.createElement('div');
  item.className = `event ${kind||''}`;

  const t = document.createElement('div');
  t.className = 'time';
  t.textContent = nowTime();

  const titleEl = document.createElement('div');
  titleEl.className = 'title';
  titleEl.textContent = title || 'evento';

  const detailEl = document.createElement('div');
  detailEl.className = 'detail';
  detailEl.textContent = detail || '';

  item.appendChild(t);
  const right = document.createElement('div');
  right.appendChild(titleEl);
  right.appendChild(detailEl);
  item.appendChild(right);

  wrap.appendChild(item);
  wrap.scrollTop = wrap.scrollHeight;
}
// compat com código antigo: log(msg) cai como evento "info"
function log(msg){ addEvent('info','log', String(msg)); }

// ===== progress =====
function setProgress(pct) {
  document.getElementById('status').hidden = false;
  document.getElementById('barFill').style.width = `${pct}%`;
}

// ===== config panel =====
let configMounted = false;

function ensureConfigPanel(){
  if (configMounted) {
    syncConfigForm();
    return;
  }
  mountConfigOptions();
  syncConfigForm();
  configMounted = true;
}

function openConfigPanel(){
  ensureConfigPanel();
  const overlay = document.getElementById('configOverlay');
  if (!overlay) return;
  overlay.hidden = false;
  const panel = overlay.querySelector('.config-panel');
  if (panel) panel.focus();
}

function closeConfigPanel(){
  const overlay = document.getElementById('configOverlay');
  if (!overlay) return;
  overlay.hidden = true;
}

function mountConfigOptions(){
  const grid = document.getElementById('obfOptions');
  if (!grid) return;
  grid.innerHTML = '';
  optionInputs.clear();
  optionDisplays.clear();

  OPTION_DEFINITIONS.forEach(def => {
    const card = document.createElement('div');
    card.className = 'option-card';

    if (def.type === 'checkbox') {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.id = `cfg-${def.key}`;
      label.appendChild(input);
      const span = document.createElement('span');
      span.textContent = def.label;
      label.appendChild(span);
      card.appendChild(label);
      if (def.hint) {
        const hint = document.createElement('div');
        hint.className = 'option-hint';
        hint.textContent = def.hint;
        card.appendChild(hint);
      }
      optionInputs.set(def.key, input);
    } else if (def.type === 'range' || def.type === 'number') {
      const header = document.createElement('div');
      header.className = 'option-inline';
      const title = document.createElement('span');
      title.className = 'option-label';
      title.textContent = def.label;
      const valueEl = document.createElement('span');
      valueEl.className = 'option-value';
      header.appendChild(title);
      header.appendChild(valueEl);
      card.appendChild(header);

      const input = document.createElement('input');
      input.type = def.type;
      if (def.min != null) input.min = def.min;
      if (def.max != null) input.max = def.max;
      if (def.step != null) input.step = def.step;
      card.appendChild(input);
      if (def.hint) {
        const hint = document.createElement('div');
        hint.className = 'option-hint';
        hint.textContent = def.hint;
        card.appendChild(hint);
      }
      optionInputs.set(def.key, input);
      optionDisplays.set(def.key, valueEl);
      input.addEventListener('input', () => updateOptionDisplay(def));
    }

    grid.appendChild(card);
  });
}

function syncConfigForm(){
  const minify = document.getElementById('cfgMinify');
  if (minify) minify.checked = !!activeConfig.minify;

  OPTION_DEFINITIONS.forEach(def => {
    const input = optionInputs.get(def.key);
    if (!input) return;
    const value = getOptionValue(activeConfig, def);
    if (def.type === 'checkbox') {
      input.checked = !!value;
    } else {
      input.value = value;
      updateOptionDisplay(def, value);
    }
  });
}

function updateOptionDisplay(def, explicitValue){
  const display = optionDisplays.get(def.key);
  if (!display) return;
  const input = optionInputs.get(def.key);
  if (!input) return;
  let val = explicitValue;
  if (val == null) {
    val = def.type === 'number' ? Number(input.value) : parseFloat(input.value);
  }
  display.textContent = typeof def.format === 'function' ? def.format(val) : String(val);
}

function readConfigFromForm(){
  const cfg = deepClone(DEFAULT_SETTINGS);
  const minify = document.getElementById('cfgMinify');
  cfg.minify = !!minify?.checked;
  OPTION_DEFINITIONS.forEach(def => {
    const input = optionInputs.get(def.key);
    if (!input) return;
    let value;
    if (def.type === 'checkbox') value = !!input.checked;
    else if (def.type === 'number') value = Number(input.value);
    else value = parseFloat(input.value);
    if ((def.type === 'number' || def.type === 'range') && Number.isNaN(value)) {
      value = getOptionValue(DEFAULT_SETTINGS, def);
    }
    setOptionValue(cfg, def, value);
  });
  return cfg;
}

function describeActiveConfig(){
  const stringArrayDef = OPTION_DEFINITIONS.find(d => d.key === 'stringArray');
  const rc4Def = OPTION_DEFINITIONS.find(d => d.key === 'stringArrayEncoding');
  const renameDef = OPTION_DEFINITIONS.find(d => d.key === 'renameGlobals');
  const bits = [
    `Minify: ${activeConfig.minify ? 'ativado' : 'desativado'}`,
    `Flattening: ${getOptionValue(activeConfig, OPTION_DEFINITIONS[1]) ? 'on' : 'off'}`,
    `Arrays de strings: ${stringArrayDef ? (getOptionValue(activeConfig, stringArrayDef) ? 'on' : 'off') : 'on'}`,
    `RC4: ${rc4Def ? (getOptionValue(activeConfig, rc4Def) ? 'on' : 'off') : 'on'}`,
    `Renomear globais: ${renameDef ? (getOptionValue(activeConfig, renameDef) ? 'on' : 'off') : 'on'}`
  ];
  return bits.join(' • ');
}

// ===== zip local =====
async function zipDirectory(files) {
  const zip = new JSZip();
  const first = files[0].webkitRelativePath || files[0].name;
  const root = first.split('/')[0] || 'project';
  const folder = zip.folder(root);

  for (const file of files) {
    const relPath = file.webkitRelativePath || file.name;
    if (/\/\.DS_Store$|\/Thumbs\.db$/.test(relPath)) continue;
    const data = await file.arrayBuffer();
    zip.file(relPath, data);
  }
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  return new File([blob], `${root}.zip`, { type: 'application/zip' });
}

// ===== relatório =====
function clearReportUI(){
  const section = document.getElementById('reportSection');
  if (!section) return;
  section.hidden = true;
  ['reportProcessed','reportIgnoredGit','reportIgnoredNode'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '';
  });
  const tree = document.getElementById('reportTree');
  if (tree) tree.textContent = '';
  const settings = document.getElementById('reportSettings');
  if (settings) settings.textContent = '';
  const btn = document.getElementById('btnToggleReport');
  const content = section.querySelector('.report-content');
  if (btn) {
    btn.textContent = 'Recolher';
    btn.setAttribute('aria-expanded', 'true');
  }
  if (content) content.hidden = false;
}

async function hydrateReport(jobId){
  try {
    const resp = await fetch(`/obfuscate/report/${jobId}`);
    if (!resp.ok) throw new Error('Relatório não encontrado ou expirado.');
    const data = await resp.json();
    showReport(data);
  } catch (err) {
    addEvent('warn','relatório', err.message || 'Falha ao carregar relatório.');
  }
}

function showReport(report){
  const section = document.getElementById('reportSection');
  if (!section) return;
  section.hidden = false;

  renderList('reportProcessed', report.processedFiles || []);
  renderList('reportIgnoredGit', report.ignored?.gitignore || [], 'Nenhum arquivo ignorado');
  renderList('reportIgnoredNode', report.ignored?.nodeModules || [], 'Nenhum arquivo filtrado');
  const tree = document.getElementById('reportTree');
  if (tree) tree.textContent = renderTree(report.outputTree || []);
  const settings = document.getElementById('reportSettings');
  if (settings) settings.textContent = renderSettings(report.settingsApplied || null);

  addEvent('ok','relatório','Relatório detalhado pronto.');
  streamLogFiles(report.processedFiles || []);
  const ignoredGit = report.ignored?.gitignore?.length || 0;
  const ignoredNode = report.ignored?.nodeModules?.length || 0;
  if (ignoredGit) addEvent('warn','.gitignore', `${ignoredGit} itens preservados pelo .gitignore`);
  if (ignoredNode) addEvent('warn','node_modules', `${ignoredNode} itens ignorados em node_modules`);
}

function renderList(id, items, emptyText){
  const el = document.getElementById(id);
  if (!el) return;
  el.innerHTML = '';
  if (!items.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = emptyText || 'Nenhum item';
    el.appendChild(li);
    return;
  }
  items.forEach(item => {
    const li = document.createElement('li');
    li.textContent = item;
    el.appendChild(li);
  });
}

function renderTree(nodes){
  const lines = [];
  const walk = (list, prefix) => {
    list.forEach((node, idx) => {
      const isLast = idx === list.length - 1;
      const connector = prefix ? (isLast ? '└── ' : '├── ') : '';
      const line = `${prefix}${connector}${node.name}${node.type === 'dir' ? '/' : ''}`;
      lines.push(line.trim() ? line : node.name);
      if (node.children && node.children.length) {
        const nextPrefix = `${prefix}${isLast ? '    ' : '│   '}`;
        walk(node.children, nextPrefix);
      }
    });
  };
  walk(nodes, '');
  return lines.length ? lines.join('\n') : '—';
}

function renderSettings(settings){
  if (!settings) return '—';
  try {
    return JSON.stringify(settings, null, 2);
  } catch (e) {
    return String(settings);
  }
}

function streamLogFiles(files){
  if (!files.length) {
    addEvent('info','obfuscação','Nenhum arquivo .js exigiu criptografia.');
    return;
  }
  const total = files.length;
  let index = 0;
  const chunk = () => {
    const limit = Math.min(index + 20, total);
    for (; index < limit; index++) {
      addEvent('info','arquivo', `${index + 1}/${total} ${files[index]}`);
    }
    if (index < total) {
      requestAnimationFrame(chunk);
    } else {
      addEvent('ok','arquivo','Todos os arquivos criptografados.');
    }
  };
  chunk();
}

// ===== fluxo principal =====
async function start() {
  const dirPicker = document.getElementById('dirPicker');
  const zipPicker = document.getElementById('zipPicker');
  const btn = document.getElementById('btnProcessar');
  const downloadLink = document.getElementById('downloadLink');

  // reset UI
  downloadLink.hidden = true;
  document.getElementById('status').hidden = true;
  (document.getElementById('log')||{}).textContent = '';
  streamEl().innerHTML = '';
  setProgress(0);
  document.getElementById('insightServerJs').textContent = '—';
  document.getElementById('insightDuration').textContent = '—';
  document.getElementById('insightOutName').textContent = '—';
  clearReportUI();

  btn.disabled = true;
  const t0 = performance.now();
  try {
   let zipFile = droppedZipFile || zipPicker.files[0] || null;

   updateDirUI([...dirPicker.files]);


    if (!zipFile) {
      if (!dirPicker.files.length) {
        alert('Selecione uma pasta ou envie um ZIP.');
        return;
      }
      addEvent('info','compactação','Compactando pasta no navegador…');
      setProgress(10);
      zipFile = await zipDirectory([...dirPicker.files]);
      setProgress(25);
      addEvent('ok','compactação','Pasta zipada.');
    } else {
      addEvent('info','upload','ZIP selecionado: ' + zipFile.name);
      setProgress(15);
    }

    const form = new FormData();
    form.append('projectZip', zipFile);
    form.append('config', JSON.stringify(activeConfig));

    addEvent('info','configurações', describeActiveConfig());
    addEvent('info','upload','Enviando projeto para o servidor…');
    const resp = await fetch('/obfuscate', { method: 'POST', body: form });
    const serverCountHdr = Number(resp.headers.get('X-JS-Count') || 0);
    const jobId = resp.headers.get('X-Job-Id') || '';

    if (!resp.ok) {
      let errMsg = resp.statusText;
      try { const j = await resp.json(); errMsg = j.error || j.details || errMsg; } catch {}
      addEvent('err','falha', errMsg);
      throw new Error(errMsg);
    }

    setProgress(70);
    if (serverCountHdr) {
      addEvent('ok','pipeline', `.js processados: ${serverCountHdr}`);
      const i = document.getElementById('insightServerJs');
      if (i) i.textContent = serverCountHdr.toLocaleString('pt-BR');
    }
    addEvent('info','obfuscação','Processando e ofuscando…');

    const blob = await resp.blob();
    setProgress(95);
    addEvent('ok','resultado','Projeto obfuscado gerado.');

    const url = URL.createObjectURL(blob);
    downloadLink.href = url;
    const outName = (zipFile.name.replace(/\.zip$/,'') + '-brain4obf.zip');
    downloadLink.download = outName;
    downloadLink.hidden = false;
    setProgress(100);
    addEvent('ok','download','Pronto para baixar.');

    const dt = (performance.now()-t0)/1000;
    document.getElementById('insightDuration').textContent = `${dt.toFixed(2)}s`;
    document.getElementById('insightOutName').textContent = outName;

    if (jobId) {
      addEvent('info','relatório','Carregando relatório detalhado…');
      await hydrateReport(jobId);
    } else {
      addEvent('warn','relatório','Servidor não retornou identificador de relatório.');
    }
  } catch (e) {
    addEvent('err','erro', e.message || String(e));
    alert('Falha: ' + e.message);
  } finally {
    btn.disabled = false;
  }
}

// listeners
document.getElementById('btnProcessar').addEventListener('click', start);
document.getElementById('dirPicker').addEventListener('change', e => {
  const files = [...e.target.files];
  showPreCount(countLocalJSFromDirPicker(files));
});
document.getElementById('zipPicker').addEventListener('change', () => {
  showPreCount(0);
});

const dirDrop = document.getElementById('dirDrop');
const zipDrop = document.getElementById('zipDrop');
const dirPicker = document.getElementById('dirPicker');
const zipPicker = document.getElementById('zipPicker');

// clique foca no input
dirDrop.addEventListener('click', () => dirPicker.click());
zipDrop.addEventListener('click', () => zipPicker.click());

// hover visual
['dragenter','dragover'].forEach(ev=>{
  zipDrop.addEventListener(ev, e => { e.preventDefault(); zipDrop.classList.add('hover'); });
});
['dragleave','drop'].forEach(ev=>{
  zipDrop.addEventListener(ev, e => { e.preventDefault(); zipDrop.classList.remove('hover'); });
});

// drop de ZIP
zipDrop.addEventListener('drop', e => {
  const file = [...(e.dataTransfer?.files||[])].find(f => /\.zip$/i.test(f.name));
  if (!file) return;
  droppedZipFile = file;
  updateZipUI(file);
  // limpar pré-contagem (ZIP não tem pre-count)
  showPreCount(0);
});

// change dos inputs reais
dirPicker.addEventListener('change', e => {
  droppedZipFile = null; // prioriza pasta quando escolher de novo
  updateZipUI(null);
  updateDirUI([...e.target.files]);
});
zipPicker.addEventListener('change', e => {
  droppedZipFile = e.target.files[0] || null;
  updateZipUI(droppedZipFile);
  showPreCount(0);
});

const configOverlay = document.getElementById('configOverlay');
const configForm = document.getElementById('configForm');
const btnOpenConfig = document.getElementById('btnOpenConfig');
const btnCloseConfig = document.getElementById('btnCloseConfig');
const btnConfigReset = document.getElementById('btnConfigReset');
const btnToggleReport = document.getElementById('btnToggleReport');
const reportContent = document.querySelector('#reportSection .report-content');

btnOpenConfig?.addEventListener('click', () => openConfigPanel());
btnCloseConfig?.addEventListener('click', () => closeConfigPanel());
configOverlay?.addEventListener('click', e => {
  if (e.target === configOverlay) closeConfigPanel();
});
configForm?.addEventListener('submit', e => {
  e.preventDefault();
  activeConfig = readConfigFromForm();
  closeConfigPanel();
  addEvent('ok','config','Configurações aplicadas para esta execução.');
});
btnConfigReset?.addEventListener('click', () => {
  ensureConfigPanel();
  activeConfig = deepClone(DEFAULT_SETTINGS);
  syncConfigForm();
  addEvent('info','config','Configurações restauradas para o padrão.');
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && configOverlay && !configOverlay.hidden) {
    closeConfigPanel();
  }
});
btnToggleReport?.addEventListener('click', () => {
  if (!reportContent || !btnToggleReport) return;
  const expanded = btnToggleReport.getAttribute('aria-expanded') !== 'false';
  const next = !expanded;
  btnToggleReport.setAttribute('aria-expanded', String(next));
  btnToggleReport.textContent = next ? 'Recolher' : 'Expandir';
  reportContent.hidden = !next;
});
