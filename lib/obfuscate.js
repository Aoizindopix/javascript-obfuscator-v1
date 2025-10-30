// lib/obfuscate.js
const terser = require('terser');
const JavaScriptObfuscator = require('javascript-obfuscator');

const OBFUSCATOR_OPTIONS = {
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
};

async function minifyThenObfuscate(source) {
  let minifiedCode;
  try {
    const m = await terser.minify(source, { module: true, ecma: 2020 });
    if (m.error) throw m.error;
    minifiedCode = m.code;
  } catch (e) {
    const m = await terser.minify(source, { module: false, ecma: 2020 });
    if (m.error) throw m.error;
    minifiedCode = m.code;
  }
  const result = JavaScriptObfuscator.obfuscate(minifiedCode, OBFUSCATOR_OPTIONS);
  return result.getObfuscatedCode();
}

module.exports = { minifyThenObfuscate };
