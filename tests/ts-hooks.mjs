import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

function findExistingFile(basePath) {
  for (const candidate of [basePath, `${basePath}.ts`, `${basePath}.tsx`, `${basePath}.js`, `${basePath}.json`]) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // ignore
    }
  }
  return null;
}

export function resolve(specifier, context, nextResolve) {
  if (specifier.endsWith('?raw') && context.parentURL?.startsWith('file:')) {
    const cleanSpec = specifier.slice(0, -4);
    const parentDir = path.dirname(fileURLToPath(context.parentURL.split('?')[0]));
    const resolvedPath = findExistingFile(path.resolve(parentDir, cleanSpec));
    if (resolvedPath) {
      return {
        url: `${pathToFileURL(resolvedPath).href}?raw`,
        shortCircuit: true
      };
    }
  }

  if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL.split('?')[0]));
    const resolvedPath = findExistingFile(path.resolve(parentDir, specifier));
    if (resolvedPath) {
      return {
        url: pathToFileURL(resolvedPath).href,
        shortCircuit: true
      };
    }
  }

  return nextResolve(specifier, context);
}

export function load(url, context, nextLoad) {
  if (url.endsWith('?raw') && url.startsWith('file:')) {
    const filePath = fileURLToPath(url.slice(0, -4));
    const raw = fs.readFileSync(filePath, 'utf8');
    return {
      format: 'module',
      shortCircuit: true,
      source: `export default ${JSON.stringify(raw)};`
    };
  }

  if (url.startsWith('file:')) {
    const cleanUrl = url.split('?')[0];
    const filePath = fileURLToPath(cleanUrl);
    if (filePath.endsWith('.ts') || filePath.endsWith('.tsx')) {
      const sourceText = fs.readFileSync(filePath, 'utf8');
      const transpiled = ts.transpileModule(sourceText, {
        fileName: filePath,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          esModuleInterop: true,
          isolatedModules: true
        }
      });
      return {
        format: 'module',
        shortCircuit: true,
        source: transpiled.outputText
      };
    }
    if (filePath.endsWith('.json')) {
      const jsonText = fs.readFileSync(filePath, 'utf8');
      return {
        format: 'module',
        shortCircuit: true,
        source: `export default ${jsonText};`
      };
    }
  }

  return nextLoad(url, context);
}
