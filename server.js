// server.js
const path = require('path');
const fs = require('fs-extra');
const express = require('express');
const multer = require('multer');
const unzipper = require('unzipper');
const archiver = require('archiver');
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');
const { minifyThenObfuscate, DEFAULT_SETTINGS } = require('./lib/obfuscate');
const { listAllFiles } = require('./lib/fs-utils');

const app = express();
const PORT = process.env.PORT || 3001;

// Static admin panel
app.use(cors());
app.use(express.static(path.join(__dirname, 'public')));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024 * 200 } }); // 200MB

const jobReports = new Map();

function scheduleReportCleanup(jobId) {
  setTimeout(() => jobReports.delete(jobId), 10 * 60_000); // 10 minutos
}

function hasSegment(p, seg) {
  // true if "seg" appears as a path segment in p
  return path.normalize(p).split(path.sep).includes(seg);
}

// POST /obfuscate
// expects: multipart/form-data with `projectZip` (zip file)
// returns: zipped project with all .js files obfuscated and root folder renamed with -brain4obf
app.post('/obfuscate', upload.single('projectZip'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Envie um .zip do seu projeto em "projectZip".' });
  }

  const jobId = uuidv4();
  const workDir = path.join(__dirname, 'tmp', jobId);
  const inputDir = path.join(workDir, 'input');
  const outputDir = path.join(workDir, 'output');

  try {
    await fs.ensureDir(inputDir);
    await fs.ensureDir(outputDir);

    // 1) Unzip upload into inputDir
    const zipPath = path.join(workDir, 'upload.zip');
    await fs.writeFile(zipPath, req.file.buffer);
    await fs.createReadStream(zipPath)
      .pipe(unzipper.Extract({ path: inputDir }))
      .promise();

    // Detect root folder name
    const entries = await fs.readdir(inputDir);
    const rootFolderName = (entries.length === 1 && (await fs.stat(path.join(inputDir, entries[0]))).isDirectory())
      ? entries[0]
      : 'project';
    const srcRoot = path.join(inputDir, rootFolderName);
    const dstRootName = rootFolderName.endsWith('-brain4obf') ? rootFolderName : `${rootFolderName}-brain4obf`;
    const dstRoot = path.join(outputDir, dstRootName);

    await fs.ensureDir(dstRoot);

    // 2) Copy everything first, mas nunca node_modules/.git ou itens ignorados
    const files = await listAllFiles(srcRoot);

    const shouldIgnore = await createIgnoreTester(srcRoot, files, ['node_modules/', '.git/']);

    const ignoredByGitignore = [];
    const ignoredNodeModules = [];
    const processedFiles = [];
    const copiedFiles = [];

    const config = (() => {
      if (!req.body || !req.body.config) return DEFAULT_SETTINGS;
      try {
        const parsed = JSON.parse(req.body.config);
        return {
          ...DEFAULT_SETTINGS,
          ...parsed,
          obfuscatorOptions: {
            ...DEFAULT_SETTINGS.obfuscatorOptions,
            ...(parsed?.obfuscatorOptions || {})
          }
        };
      } catch (err) {
        console.warn('Configuração inválida recebida, aplicando padrão.', err);
        return DEFAULT_SETTINGS;
      }
    })();

    for (const rel of files) {
      if (hasSegment(rel, 'node_modules')) {
        ignoredNodeModules.push(rel);
        continue;
      }
      if (hasSegment(rel, '.git')) continue;
      if (shouldIgnore(rel)) {
        ignoredByGitignore.push(rel);
        continue;
      }
      const src = path.join(srcRoot, rel);
      const dst = path.join(dstRoot, rel);
      await fs.ensureDir(path.dirname(dst));
      await fs.copyFile(src, dst);
      copiedFiles.push(rel);
    }

    // 3) Obfuscate all .js files (excluindo node_modules/.git e ignorados)
    const jsFiles = copiedFiles.filter(f => f.toLowerCase().endsWith('.js'));
    let processed = 0;
    for (const rel of jsFiles) {
      const filePath = path.join(dstRoot, rel);
      try {
        const source = await fs.readFile(filePath, 'utf-8');
        const obf = await minifyThenObfuscate(source, config);
        await fs.writeFile(filePath, obf, 'utf-8');
        processed++;
        processedFiles.push(rel);
      } catch (e) {
        await fs.writeFile(filePath + '.obf_error.txt', String(e), 'utf-8');
      }
    }

    // Expose count via header
    res.setHeader('X-JS-Count', String(processed));
    res.setHeader('X-Job-Id', jobId);

    const tree = buildTree(await listAllFiles(dstRoot));
    jobReports.set(jobId, {
      jobId,
      processedFiles,
      ignored: {
        gitignore: ignoredByGitignore,
        nodeModules: ignoredNodeModules
      },
      outputTree: tree,
      settingsApplied: config
    });
    scheduleReportCleanup(jobId);

    // 4) Zip output and send back
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${dstRootName}.zip"`);

    const archive = archiver('zip', { zlib: { level: 9 } });
    archive.on('error', err => { throw err; });
    archive.directory(dstRoot, false);
    archive.pipe(res);
    await archive.finalize();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Falha ao processar o projeto.', details: String(err) });
  } finally {
    setTimeout(() => fs.remove(workDir).catch(()=>{}), 30_000);
  }
});

app.get('/obfuscate/report/:jobId', (req, res) => {
  const report = jobReports.get(req.params.jobId);
  if (!report) {
    return res.status(404).json({ error: 'Relatório não encontrado ou expirado.' });
  }
  res.json(report);
});

function buildTree(paths) {
  const root = {};

  for (const relPath of paths) {
    const parts = relPath.split(path.sep);
    let cursor = root;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      cursor.children = cursor.children || new Map();
      if (!cursor.children.has(part)) {
        cursor.children.set(part, { name: part, type: 'dir', children: new Map() });
      }
      const node = cursor.children.get(part);
      if (i === parts.length - 1) {
        node.type = 'file';
        node.children = undefined;
      }
      cursor = node;
    }
  }

  function toArray(node) {
    if (!node.children) return { name: node.name, type: node.type };
    const children = Array.from(node.children.values()).sort((a, b) => {
      if (a.type === b.type) return a.name.localeCompare(b.name);
      return a.type === 'dir' ? -1 : 1;
    }).map(toArray);
    return {
      name: node.name,
      type: node.type,
      children
    };
  }

  return Array.from(root.children?.values() || []).sort((a, b) => {
    if (a.type === b.type) return a.name.localeCompare(b.name);
    return a.type === 'dir' ? -1 : 1;
  }).map(toArray);
}

async function createIgnoreTester(rootDir, allFiles, defaults = []) {
  const patterns = [...defaults];
  const rootGitignore = path.join(rootDir, '.gitignore');
  if (await fs.pathExists(rootGitignore)) {
    try {
      const content = await fs.readFile(rootGitignore, 'utf-8');
      patterns.push(...content.split(/\r?\n/));
    } catch (err) {
      console.warn('Não foi possível ler .gitignore raiz:', err);
    }
  }

  for (const rel of allFiles) {
    if (!rel.toLowerCase().endsWith('.gitignore')) continue;
    if (rel === '.gitignore') continue;
    if (rel.includes('/.git/')) continue;
    if (rel.includes('node_modules/')) continue;
    const dir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
    if (!dir) continue;
    try {
      const content = await fs.readFile(path.join(rootDir, rel), 'utf-8');
      const lines = content.split(/\r?\n/);
      patterns.push(...transformPatternsForDir(dir, lines));
    } catch (err) {
      console.warn(`Não foi possível ler ${rel}:`, err);
    }
  }

  const matcher = buildIgnoreMatcher(patterns);
  return relPath => matcher(relPath.replace(/\\/g, '/'));
}

function transformPatternsForDir(dir, patterns) {
  const results = [];
  const base = dir.replace(/\\/g, '/').replace(/\/$/, '');
  if (!base) return results;
  const basePrefix = `${base}/`;

  for (let raw of patterns) {
    if (typeof raw !== 'string') continue;
    raw = raw.trim();
    if (!raw || raw.startsWith('#')) continue;
    let negated = raw.startsWith('!');
    if (negated) raw = raw.slice(1);
    if (!raw) continue;
    let anchored = raw.startsWith('/');
    if (anchored) raw = raw.slice(1);
    raw = raw.replace(/\\/g, '/');
    let converted;
    if (anchored) {
      converted = basePrefix + raw;
    } else if (raw.includes('/')) {
      converted = basePrefix + raw;
    } else {
      converted = `${basePrefix}**/${raw}`;
    }
    if (negated) converted = '!' + converted;
    results.push(converted);
  }
  return results;
}

function buildIgnoreMatcher(patterns) {
  const rules = [];
  for (let raw of patterns) {
    if (typeof raw !== 'string') continue;
    raw = raw.trim();
    if (!raw || raw === '/' || raw.startsWith('#')) continue;
    const negated = raw.startsWith('!');
    if (negated) raw = raw.slice(1);
    let anchored = raw.startsWith('/');
    if (anchored) raw = raw.slice(1);
    raw = raw.replace(/\\/g, '/');
    if (raw.endsWith('/')) raw += '**';

    const regex = gitignorePatternToRegex(raw, anchored);
    rules.push({ regex, negated });
  }

  return relPath => {
    const normalized = relPath.startsWith('/') ? relPath.slice(1) : relPath;
    let ignored = false;
    let matched = false;
    for (const rule of rules) {
      if (rule.regex.test(normalized)) {
        matched = true;
        ignored = !rule.negated;
      }
    }
    return matched ? ignored : false;
  };
}

function gitignorePatternToRegex(pattern, anchored) {
  const placeholder = '\u0000';
  const special = /[|\\{}()[\]^$+?.]/g;
  let source = pattern.replace(special, '\\$&');
  source = source.replace(/\*\*/g, placeholder);
  source = source.replace(/\*/g, '[^/]*');
  source = source.replace(/\?/g, '[^/]');
  source = source.replace(new RegExp(placeholder, 'g'), '.*');
  const prefix = anchored ? '^' : '^(?:|.*?/)';
  return new RegExp(`${prefix}${source}$`);
}

app.listen(PORT, () => {
  console.log(`brain4obf server rodando em http://localhost:${PORT}`);
  console.log(`Abra http://localhost:${PORT} para usar o painel.`);
});
