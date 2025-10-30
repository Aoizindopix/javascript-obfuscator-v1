// server.js
const path = require('path');
const fs = require('fs-extra');
const express = require('express');
const multer = require('multer');
const unzipper = require('unzipper');
const archiver = require('archiver');
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');
const { minifyThenObfuscate } = require('./lib/obfuscate');
const { listAllFiles } = require('./lib/fs-utils');

const app = express();
const PORT = process.env.PORT || 3001;

// Static admin panel
app.use(cors());
app.use(express.static(path.join(__dirname, 'public')));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024 * 200 } }); // 200MB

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

    // 2) Copy everything first, but **never** copy node_modules or .git (or their children)
    const files = await listAllFiles(srcRoot);
    for (const rel of files) {
      if (hasSegment(rel, 'node_modules') || hasSegment(rel, '.git')) continue;
      const src = path.join(srcRoot, rel);
      const dst = path.join(dstRoot, rel);
      await fs.ensureDir(path.dirname(dst));
      await fs.copyFile(src, dst);
    }

    // 3) Obfuscate all .js files (excluding node_modules/.git just to be safe)
    const jsFiles = files.filter(f => f.toLowerCase().endsWith('.js') && !hasSegment(f, 'node_modules') && !hasSegment(f, '.git'));
    let processed = 0;
    for (const rel of jsFiles) {
      const filePath = path.join(dstRoot, rel);
      try {
        const source = await fs.readFile(filePath, 'utf-8');
        const obf = await minifyThenObfuscate(source);
        await fs.writeFile(filePath, obf, 'utf-8');
        processed++;
      } catch (e) {
        await fs.writeFile(filePath + '.obf_error.txt', String(e), 'utf-8');
      }
    }

    // Expose count via header
    res.setHeader('X-JS-Count', String(processed));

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

app.listen(PORT, () => {
  console.log(`brain4obf server rodando em http://localhost:${PORT}`);
  console.log(`Abra http://localhost:${PORT} para usar o painel.`);
});
