// lib/obfuscate.js
const terser = require('terser');
const JavaScriptObfuscator = require('javascript-obfuscator');

const DEFAULT_OBFUSCATOR_OPTIONS = {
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

const DEFAULT_SETTINGS = {
  minify: true,
  obfuscatorOptions: { ...DEFAULT_OBFUSCATOR_OPTIONS }
};

async function minifyThenObfuscate(source, settings = {}) {
  const merged = {
    ...DEFAULT_SETTINGS,
    ...settings,
    obfuscatorOptions: {
      ...DEFAULT_OBFUSCATOR_OPTIONS,
      ...(settings.obfuscatorOptions || {})
    }
  };

  let workingCode = source;

  if (merged.minify) {
    try {
      const m = await terser.minify(source, { module: true, ecma: 2020 });
      if (m.error) throw m.error;
      workingCode = m.code;
    } catch (e) {
      const m = await terser.minify(source, { module: false, ecma: 2020 });
      if (m.error) throw m.error;
      workingCode = m.code;
    }
  }

  const result = JavaScriptObfuscator.obfuscate(workingCode, merged.obfuscatorOptions);
  return result.getObfuscatedCode();
}

module.exports = {
  minifyThenObfuscate,
  DEFAULT_SETTINGS,
  DEFAULT_OBFUSCATOR_OPTIONS
};
