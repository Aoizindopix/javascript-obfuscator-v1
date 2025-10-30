// public/main.js


// estado de drop
let droppedZipFile = null;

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

    addEvent('info','upload','Enviando projeto para o servidor…');
    const resp = await fetch('/obfuscate', { method: 'POST', body: form });
    const serverCountHdr = Number(resp.headers.get('X-JS-Count') || 0);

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
