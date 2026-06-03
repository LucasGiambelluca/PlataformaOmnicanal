/**
 * Preload script for drizzle-kit: resolves ESM-style .js imports to .ts
 * when the .js file doesn't exist (monorepo source-only packages).
 */
const Module = require('module');
const path = require('path');
const fs = require('fs');

const originalResolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  // Only intercept relative .js imports where .js doesn't exist but .ts does
  if (
    request.startsWith('./') || request.startsWith('../')
  ) {
    if (request.endsWith('.js') && parent && parent.filename) {
      const dir = path.dirname(parent.filename);
      const jsPath = path.resolve(dir, request);
      if (!fs.existsSync(jsPath)) {
        const tsPath = jsPath.slice(0, -3) + '.ts';
        if (fs.existsSync(tsPath)) {
          const tsRequest = request.slice(0, -3) + '.ts';
          return originalResolveFilename.call(this, tsRequest, parent, isMain, options);
        }
      }
    }
  }
  return originalResolveFilename.call(this, request, parent, isMain, options);
};
