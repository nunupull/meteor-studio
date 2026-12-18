import * as nodeModule from 'node:module';
import { load, resolve } from './ts-hooks.mjs';

if (typeof nodeModule.registerHooks === 'function') {
  nodeModule.registerHooks({ resolve, load });
} else {
  nodeModule.register('./ts-hooks.mjs', import.meta.url);
}
