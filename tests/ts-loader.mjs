import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, register, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

export async function resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.(?:ts|mjs|js|json)$/i.test(specifier)) {
    try { return await next(specifier + '.ts', context); } catch {}
  }
  return next(specifier, context);
}

export async function load(url, context, next) {
  if (url.endsWith('.ts')) {
    return {
      format: 'module',
      shortCircuit: true,
      source: stripTypeScriptTypes(readFileSync(new URL(url), 'utf8')),
    };
  }
  return next(url, context);
}

if (typeof registerHooks === 'function') {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.startsWith('.') && !/\.(?:ts|mjs|js|json)$/i.test(specifier) && context.parentURL) {
        const candidate = new URL(specifier + '.ts', context.parentURL);
        if (candidate.protocol === 'file:' && existsSync(fileURLToPath(candidate))) {
          return nextResolve(specifier + '.ts', context);
        }
      }
      return nextResolve(specifier, context);
    },
  });
} else if (typeof register === 'function' && !globalThis.__tsLoaderRegistered) {
  globalThis.__tsLoaderRegistered = true;
  register('./tests/ts-loader.mjs', pathToFileURL('./'));
}
