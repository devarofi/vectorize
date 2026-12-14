/**
 * Registry of the tools that live in their own modules. Each entry may define
 * `down(ctx, point, event)` returning a drag session ({ move, up, cancel }),
 * plus optional hover, key, dblclick, exit, overlay, hotkey, cursor and brush.
 */

import { pathTools } from './pathTools.js';
import { transformTools } from './transformTools.js';
import { liquifyTools } from './liquifyTools.js';
import { paintTools } from './paintTools.js';
import { typeTools } from './typeTools.js';

const families = [pathTools, transformTools, liquifyTools, paintTools, typeTools];

export const EXTENSION_TOOLS = Object.assign({}, ...families);
