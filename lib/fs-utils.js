// lib/fs-utils.js
const fs = require('fs-extra');
const path = require('path');
const fg = require('fast-glob');

async function listAllFiles(dir) {
  return await fg(['**/*'], {
    cwd: dir,
    dot: true,
    onlyFiles: true,
    followSymbolicLinks: false
  });
}

async function ensureCopy(srcDir, dstDir) {
  await fs.ensureDir(dstDir);
  const files = await listAllFiles(srcDir);
  for (const rel of files) {
    const src = path.join(srcDir, rel);
    const dst = path.join(dstDir, rel);
    await fs.ensureDir(path.dirname(dst));
    await fs.copyFile(src, dst);
  }
}

module.exports = { listAllFiles, ensureCopy };
