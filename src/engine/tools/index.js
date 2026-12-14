/**
 * Registry of the tools that live in their own modules. Each entry may define
 * `down(ctx, point, event)` returning a drag session ({ move, up, cancel }),
 * plus optional hover, key, dblclick, exit, overlay, hotkey, cursor and brush.
 */

const families = [];

export const EXTENSION_TOOLS = Object.assign({}, ...families);
