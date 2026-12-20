/**
 * Editor store — the reactive bridge between the plain-data core and the UI.
 *
 * Design rules (Jetz v1.3.1 patterns):
 *  - `doc` is held in a single stateOf holding PLAIN document snapshots.
 *    Mutations always go through commands that swap in a new snapshot, so
 *    undo/redo stays trivially correct and no low-level pointer events ever
 *    leak into this layer.
 *  - Transient gestures (drag/resize/pan/zoom) update a separate, cheap
 *    "preview" state at most once per animation frame; only the FINAL value
 *    is committed to `doc`/viewport on pointer-up. This keeps per-frame work
 *    out of the reactive graph churn.
 *  - Derived values use computed(); list rendering uses listOf()+loop().
 */

import { envelopeDistort, meshWarpPoint, recognizeShape } from '../core/distort.js';
import { loadToolKeys, saveToolKeys } from '../core/shortcuts.js';
import { brushById } from '../core/brushes.js';
import { flattenSpine, sampleBySpacing, sampleSpine, mapAnchorPoints, makeSpineLookup, bendOutline, polylineLength, generateBristles } from '../core/spine.js';
import { normalizePattern } from '../core/patterns.js';
import { stateOf, computed, batch } from '@daevsoft/jetz';
import {
  createDocument,
  createCompound,
  createPath,
  cloneDocument,
  findShape,
  shapeBounds,
  boundsOf,
  translateShape,
  validateDocument,
  createRect,
  createEllipse,
  DEFAULT_STYLE,
  resizeShapeToBox,
  artboardsOf,
} from '../core/document.js';
import { HistoryManager, produceCommand } from '../core/history.js';
import { IDENTITY, multiply } from '../core/shapeMap.js';
import { createViewport, fitViewport, panBy, rotateView, zoomAt } from '../core/viewport.js';
import { nextId } from '../core/id.js';
import { setAnchorMode, anchorMode, normalizePathPoints, moveAnchor, moveAnchorHandle, insertAnchor, removeAnchor, filletAnchor } from '../core/pathEditing.js';
import { joinPaths, offsetRing, strokeOutline, flattenPathPoints } from '../core/pathCommands.js';
import { shapeToRings, combineRings, booleanOp, divideOperands, trimOperands, cropOperands, outlineSegments, interiorProbePoint, pointInRings, ringComponents } from '../core/booleans.js';
import { autoSmooth, simplifyPoints, shapeToPath, flattenOutline, dissolveFaces, capsule, distanceToTrail, resample, trailTouchesRings } from '../core/freeform.js';
import { detectRegions, regionKeyOf } from '../core/regions.js';
import { outlineStroke, shadeRings, widthStopsFor } from '../core/strokeShaping.js';
import { generateHairs, mulberry32, toneColor } from '../core/fur.js';
import { roughenPoints } from '../core/roughen.js';
import { adjustColor, collectColors, harmony, mapColors } from '../core/colorTools.js';
import { blendOutlines, lerpHex } from '../core/blend.js';

/* ------------------------------------------------------------------ */
/* Reactive states                                                     */
/* ------------------------------------------------------------------ */

/**
 * Jetz stateOf(object/array) exposes reactive properties on that object; it
 * does not return a root State with .value/.peek/.setState. The editor treats
 * document, selection and viewport as immutable snapshots, so hold each
 * snapshot inside a State created from a primitive initial value instead.
 */
function snapshotState(initialValue) {
  const state = stateOf(undefined);
  state.setState(initialValue);
  return state;
}

export const doc = snapshotState(createDocument({ name: 'Vectorize Demo' }));
export const selection = snapshotState(/** @type {string[]} */ ([]));
export const activeTool = stateOf('select'); // select | rect | ellipse | line | pen | shapeBuilder | ...
export const viewport = snapshotState(createViewport());
export const gridSize = stateOf(0); // 0 disables snapping
/** Show the document grid; view-only state, not part of the artwork. */
export const showGrid = stateOf(false);

/** Configure grid spacing. Zero disables grid snapping and visual grid. */
export function setGridSize(value) {
  const next = Math.max(0, Math.min(1000, Math.round(Number(value) || 0)));
  gridSize.value = next;
  if (!next) showGrid.value = false;
  statusText.value = next ? `Grid spacing: ${next} px` : 'Grid snapping disabled';
  return next;
}
export const statusText = stateOf('Ready');
export const activeLayerId = stateOf(null);

/** Live preview transform applied during a drag gesture (screen px delta). */
export const dragPreview = stateOf(/** @type {null|{ids:string[],dx:number,dy:number}} */ (null));

/** Live geometry preview for a resize gesture; never enters document history. */
export const resizePreview = stateOf(/** @type {null|{ids:string[],startBox:Object,endBox:Object}} */ (null));

/** Live rotation preview in world coordinates; never enters document history. */
export const rotationPreview = stateOf(/** @type {null|{ids:string[],center:{x:number,y:number},angle:number}} */ (null));
export const pathEditPreview = stateOf(null);
/** Uncommitted geometry shown while a tool drags: { replace: Map<id, node>, add: node[] }. */
export const draftShapes = stateOf(null);

/** Appearance applied to newly drawn artwork (the toolbar fill/stroke proxy). */
export const currentStyle = snapshotState({
  fill: DEFAULT_STYLE.fill, stroke: DEFAULT_STYLE.stroke, strokeWidth: DEFAULT_STYLE.strokeWidth, fillChosen: false,
});

export function setCurrentStyle(patch) {
  const next = { ...currentStyle.peek() };
  for (const key of ['fill', 'stroke', 'strokeWidth']) if (key in patch) next[key] = patch[key];
  if ('fill' in patch) next.fillChosen = true;
  currentStyle.value = next;
}

/**
 * Style for a new object. Open artwork stays unfilled until the user picks a
 * fill, so pencil and pen strokes do not fill in unexpectedly.
 */
export function newStyle({ open = false, strokeWidth } = {}) {
  const current = currentStyle.peek();
  return {
    fill: open && !current.fillChosen ? null : current.fill,
    stroke: current.stroke,
    strokeWidth: strokeWidth ?? current.strokeWidth,
  };
}

/** True while a pan/zoom gesture is running so panels can skip updates. */
export const isGesturing = stateOf(false);

/* ------------------------------------------------------------------ */
/* P3–P5 states (UI-level; not part of the serialised document)         */
/* ------------------------------------------------------------------ */

/** Nine-point transform reference selector (Illustrator reference proxy). */
export const transformAnchor = stateOf('center'); // top-left|top|top-right|left|center|right|bottom-left|bottom|bottom-right

/** Alignment target: aggregate selection bounds, key object or artboard. */
export const alignTarget = stateOf('selection'); // selection|keyObject|artboard

/** Explicit key object for alignment (shape id within the selection). */
export const keyObjectId = stateOf(null);

/** Queued Shape Builder regions (UI state — not serialised). */
export const shapeBuilderPending = snapshotState(/** @type {{key:string,rings:{x:number,y:number}[][]}[]} */ ([]));

/** Isolation mode target (group id). UI state — not serialised. */
export const isolationId = stateOf(null);

const ARTBOARD_BACKGROUND_KEY = 'vectorize.artboardBackground';
const ARTBOARD_BACKGROUND_DEFAULT = '#ffffff';

function loadArtboardBackground() {
  try {
    const saved = window.localStorage?.getItem(ARTBOARD_BACKGROUND_KEY);
    return saved && saved.trim() ? saved.trim() : ARTBOARD_BACKGROUND_DEFAULT;
  } catch {
    return ARTBOARD_BACKGROUND_DEFAULT;
  }
}

/**
 * Artboard backdrop (CSS colour or 'transparent'). A view preference, not
 * artwork: never serialised and never in history — but a backdrop close to the
 * artwork colour would erase it, so this stays user-controlled.
 */
/** Persistent magnet: drags attach to other objects without holding a key. */
export const snapToObjects = stateOf(false);
/** Tool hotkey overrides: {combo: toolId | null}; see core/shortcuts.js. */
let toolKeyMap = loadToolKeys();
export const getToolKeys = () => toolKeyMap;
export function setToolKeys(next) { toolKeyMap = next; saveToolKeys(next); }

/** Index of the artboard the navigator last jumped to. */
export const activeArtboard = stateOf(0);


export const artboardBackground = stateOf(loadArtboardBackground());

/** Paint the artboard; empty input restores the default white. */
export function setArtboardBackground(color) {
  const next = typeof color === 'string' && color.trim() ? color.trim() : ARTBOARD_BACKGROUND_DEFAULT;
  if (artboardBackground.peek?.() === next) return next;
  artboardBackground.setState(next);
  try {
    window.localStorage?.setItem(ARTBOARD_BACKGROUND_KEY, next);
  } catch {
    /* private mode: preference simply does not persist */
  }
  return next;
}

/** Reactive revision counter so computed history availability observes stack changes. */
const historyRevision = stateOf(0);

const history = new HistoryManager({ limit: 120 });
export { history };

/* ------------------------------------------------------------------ */
/* Derived (computed) views                                            */
/* ------------------------------------------------------------------ */

export const selectedIds = computed(() => selection.value.slice());

/** The currently selected shapes, bottom-to-top, resolved against the doc. */
export function getSelectedShapes() {
  const d = doc.peek();
  return selection.peek()
    .map((id) => findShape(d, id)?.shape)
    .filter(Boolean);
}

/** World-space bbox of the current selection (ignoring live drag preview). */
export function selectionBounds() {
  return boundsOf(getSelectedShapes());
}

const countNodes = (nodes) => nodes.reduce((count, node) => count + 1 + (node.kind === 'group' ? countNodes(node.children || []) : 0), 0);
export const objectCount = computed(() => doc.value.layers.reduce((count, layer) => count + countNodes(layer.shapes), 0));

export const canUndo = computed(() => historyRevision.value >= 0 && history.canUndo);
export const canRedo = computed(() => historyRevision.value >= 0 && history.canRedo);

/* ------------------------------------------------------------------ */
/* Document mutation API (all history-tracked)                         */
/* ------------------------------------------------------------------ */

/** Install a new document snapshot and bump the reactive state. */
function commitDoc(next) {
  doc.setState(cloneDocument(next));
}

/**
 * Run a named mutation as one undoable step.
 * @param {string} label
 * @param {(draft:Object)=>void} mutate
 */
export function transact(label, mutate) {
  const command = produceCommand(label, doc.peek(), mutate, commitDoc);
  // produceCommand already commits the after-snapshot; record it without
  // executing command.do() a second time.
  history.record(command);
  historyRevision.value += 1;
  return command;
}

/** Add a shape to a layer (default: top-most visible layer). */
/** Draw Behind: new objects go to the bottom of the active layer instead of the top. */
export const drawBehind = stateOf(false);
export function setDrawMode(mode) {
  if (mode === 'behind') { drawInsideTarget.value = null; drawBehind.value = true; statusText.value = 'Draw Behind'; return 'behind'; }
  drawBehind.value = false;
  if (mode === 'inside') { if (!drawInsideTarget.peek()) toggleDrawInside(); return drawInsideTarget.peek() ? 'inside' : 'normal'; }
  if (drawInsideTarget.peek()) toggleDrawInside();
  statusText.value = 'Draw Normal';
  return 'normal';
}
export function currentDrawMode() { return drawInsideTarget.peek() ? 'inside' : drawBehind.peek() ? 'behind' : 'normal'; }

export function addShape(shape, layerId = null) {
  if (drawInsideTarget.peek() && addShapeInside(shape)) return;
  transact(`Add ${shape.name}`, (draft) => {
    const requested = layerId || activeLayerId.peek();
    const layer = (requested && draft.layers.find((l) => l.id === requested && l.visible && !l.template)) ||
      [...draft.layers].reverse().find((l) => l.visible && !l.template);
    if (!layer) return;
    if (drawBehind.peek()) layer.shapes.unshift(shape); else layer.shapes.push(shape);
  });
  // A newly created object becomes the sole selection. Keeping older
  // objects selected made consecutive creations look like a multi-select,
  // which in turn caused the first ordinary click to preserve that selection.
  selection.value = [shape.id];
  statusText.value = `${shape.name} added`;
}


/** Add multiple related primitives as one undoable creation operation. */
export function addShapes(shapes, layerId = null) {
  if (!shapes?.length) return;
  const requested = layerId || activeLayerId.peek();
  const ids = shapes.map((shape) => shape.id);
  transact(shapes.length > 1 ? `Add ${shapes.length} objects` : `Add ${shapes[0].name}`, (draft) => {
    const layer = (requested && draft.layers.find((item) => item.id === requested && item.visible && !item.template)) ||
      [...draft.layers].reverse().find((item) => item.visible && !item.template);
    if (!layer) return;
    if (drawBehind.peek()) layer.shapes.unshift(...shapes.map((shape) => cloneDocument(shape)));
    else for (const shape of shapes) layer.shapes.push(cloneDocument(shape));
  });
  selection.value = ids;
}

/** Delete every node whose id is in `ids`, including nested group children. */
function removeShapeIds(document, ids) {
  for (const layer of document.layers) {
    const remove = (nodes) => {
      for (let i = nodes.length - 1; i >= 0; i--) {
        const node = nodes[i];
        if (ids.has(node.id)) nodes.splice(i, 1);
        else if (node.kind === 'group') remove(node.children);
      }
    };
    remove(layer.shapes);
  }
}

/** Delete the current selection (single undo step even for many shapes). */
export function deleteSelected() {
  const ids = selection.peek();
  if (!ids.length) return;
  transact(ids.length > 1 ? `Delete ${ids.length} objects` : 'Delete object', (draft) => {
    removeShapeIds(draft, new Set(ids));
  });
  selection.value = [];
  statusText.value = 'Deleted';
}

/** Set transient Bézier anchor geometry without entering document history. */
export function previewPathEdit(shapeId, points, closed) {
  pathEditPreview.value = { shapeId, points: normalizePathPoints(points), closed };
}

/** Commit a Direct Selection anchor/handle gesture as one undoable command. */
export function commitPathEdit(shapeId, points, label = 'Edit path anchors') {
  const normalized = normalizePathPoints(points);
  pathEditPreview.value = null;
  const current = findShape(doc.peek(), shapeId)?.shape;
  const outline = shapeToPath(current);
  if (!outline || JSON.stringify(normalizePathPoints(outline.points)) === JSON.stringify(normalized)) return false;
  transact(label, (draft) => {
    const shape = findShape(draft, shapeId)?.shape;
    if (!shape) return;
    // Editing an anchor of a rectangle, ellipse or line turns it into a path.
    if (shape.kind !== 'path') {
      shape.kind = 'path';
      shape.geometry = { closed: outline.closed };
    }
    shape.geometry.points = normalized;
  });
  return true;
}

/** Convenience commands for non-gesture path editing operations. */
/** Editable outline of any primitive the anchor tools can work on. */
/** Anchors picked with the Direct Selection tool: { shapeId, indices }. */
export const selectedAnchors = snapshotState({ shapeId: null, indices: [], sets: {} });
const uniqSorted = (list) => [...new Set(list)].sort((a, b) => a - b);
/**
 * Pick anchors. `shapeId`/`indices` is the primary path; `others` maps further
 * path ids to their picked indices so one gesture can span several paths.
 */
export function selectAnchors(shapeId, indices, others = {}) {
  const primary = uniqSorted(indices);
  const sets = {};
  if (shapeId && primary.length) sets[shapeId] = primary;
  for (const [id, list] of Object.entries(others)) {
    const clean = uniqSorted(list);
    if (id !== shapeId && clean.length) sets[id] = clean;
  }
  selectedAnchors.value = { shapeId, indices: primary, sets };
}
export function clearAnchorSelection() {
  const now = selectedAnchors.peek();
  if (now.indices.length || Object.keys(now.sets || {}).length) selectedAnchors.value = { shapeId: null, indices: [], sets: {} };
}
/** Every picked anchor, keyed by path id. */
export function anchorSets() {
  const { shapeId, indices, sets } = selectedAnchors.peek();
  if (sets && Object.keys(sets).length) return sets;
  return shapeId && indices.length ? { [shapeId]: indices } : {};
}
export function anchorCount() { return Object.values(anchorSets()).reduce((sum, list) => sum + list.length, 0); }

const normEdit = (edit) => ({ shapeId: edit.shapeId, points: normalizePathPoints(edit.points), closed: edit.closed });
/** Live preview of an anchor edit that spans several paths. */
export function previewPathEditMulti(edits) {
  if (!edits.length) { pathEditPreview.value = null; return; }
  const [first, ...rest] = edits.map(normEdit);
  pathEditPreview.value = { ...first, others: rest };
}
/** Commit edits to several paths as one undo step. */
export function commitPathEditMulti(edits, label = 'Edit path anchors') {
  pathEditPreview.value = null;
  const changes = edits.map(normEdit).filter((edit) => {
    const outline = shapeToPath(findShape(doc.peek(), edit.shapeId)?.shape);
    return outline && JSON.stringify(normalizePathPoints(outline.points)) !== JSON.stringify(edit.points);
  });
  if (!changes.length) return false;
  transact(label, (draft) => {
    for (const edit of changes) {
      const shape = findShape(draft, edit.shapeId)?.shape;
      if (!shape) continue;
      if (shape.kind !== 'path') { shape.geometry = { closed: shapeToPath(shape).closed }; shape.kind = 'path'; }
      shape.geometry.points = edit.points;
    }
  });
  return true;
}

/** Insert an anchor halfway along every segment that joins two picked anchors. */
export function addAnchorMidpoints() {
  const sets = anchorSets();
  let added = 0;
  const edits = [];
  for (const [id, indices] of Object.entries(sets)) {
    const outline = pathOf(id);
    if (!outline) continue;
    const picked = new Set(indices);
    const n = outline.points.length;
    const segments = [];
    for (let i = 0; i < (outline.closed ? n : n - 1); i += 1) if (picked.has(i) && picked.has((i + 1) % n)) segments.push(i);
    let points = outline.points;
    // Insert from the end so earlier indices stay valid.
    for (const index of segments.reverse()) { points = insertAnchor(points, index, 0.5, { closed: outline.closed }); added += 1; }
    if (segments.length) edits.push({ shapeId: id, points, closed: outline.closed });
  }
  if (!added) { statusText.value = 'Pick two neighbouring anchors first'; return false; }
  commitPathEditMulti(edits, 'Add anchor points');
  clearAnchorSelection();
  return true;
}
export function selectAllAnchorsOfPath() {
  const sets = anchorSets();
  const first = Object.keys(sets)[0];
  const outline = first ? pathOf(first) : null;
  if (!outline) return false;
  selectAnchors(first, outline.points.map((_, i) => i));
  return true;
}
export function invertAnchorSelection() {
  const sets = anchorSets();
  const ids = Object.keys(sets);
  if (!ids.length) return false;
  const [first, ...rest] = ids.map((id) => [id, pathOf(id)?.points.map((_, i) => i).filter((i) => !sets[id].includes(i)) || []]);
  selectAnchors(first[0], first[1], Object.fromEntries(rest));
  return true;
}

/** Arrow-key nudge of the picked anchors (their handles travel with them). */
export function nudgeAnchors(dx, dy) {
  const sets = anchorSets();
  const mx = Number(dx) || 0, my = Number(dy) || 0;
  if (!Object.keys(sets).length || (!mx && !my)) return false;
  const edits = [];
  for (const [id, indices] of Object.entries(sets)) {
    const outline = pathOf(id);
    if (!outline) continue;
    const points = indices.reduce((pts, i) => (outline.points[i] ? moveAnchor(pts, i, { x: outline.points[i].x + mx, y: outline.points[i].y + my }) : pts), outline.points);
    edits.push({ shapeId: id, points, closed: outline.closed });
  }
  const changed = commitPathEditMulti(edits, indicesLabel('Move', sets));
  return changed;
}
const indicesLabel = (verb, sets) => { const n = Object.values(sets).reduce((a, l) => a + l.length, 0); return `${verb} ${n} anchor${n === 1 ? '' : 's'}`; };

/** Move every picked anchor by the same offset (used by drag gestures after preview). */
export function moveAnchorSets(sets, originals, dx, dy) {
  return Object.entries(sets).map(([id, indices]) => {
    const base = originals[id];
    return { shapeId: id, closed: base.closed, points: indices.reduce((pts, i) => (base.points[i] ? moveAnchor(pts, i, { x: base.points[i].x + dx, y: base.points[i].y + dy }) : pts), base.points) };
  });
}

/**
 * Delete key with anchors picked: the anchors go and the path opens there
 * (the Delete Anchor Point tool is the one that heals). Emptied paths vanish.
 */
export function deleteSelectedAnchors() {
  const sets = anchorSets();
  const ids = Object.keys(sets);
  if (!ids.length) return false;
  const plans = ids.map((id) => {
    const outline = pathOf(id);
    if (!outline) return null;
    const removed = new Set(sets[id]);
    const { points, closed } = outline;
    const n = points.length;
    const runs = [];
    if (closed && removed.size === 0) return null;
    // Start walking just after a removed anchor so runs never wrap.
    let start = 0;
    if (closed) start = (points.findIndex((_, i) => removed.has(i)) + 1) % n;
    let run = [];
    for (let step = 0; step < n; step += 1) {
      const i = (start + step) % n;
      if (removed.has(i)) { if (run.length) runs.push(run); run = []; } else run.push(i);
    }
    if (run.length) runs.push(run);
    const kept = runs.filter((r) => r.length >= 2).map((r) => r.map((i, k) => {
      const point = structuredClone(points[i]);
      if (k === 0) delete point.inHandle;
      if (k === r.length - 1) delete point.outHandle;
      return point;
    }));
    return { id, kept };
  }).filter(Boolean);
  if (!plans.length) return false;
  transact(indicesLabel('Delete', sets), (draft) => {
    for (const { id, kept } of plans) {
      const found = findShape(draft, id);
      if (!found) continue;
      if (!kept.length) { removeShapeIds(draft, new Set([id])); continue; }
      found.shape.kind = 'path';
      found.shape.geometry = { closed: false, points: normalizePathPoints(kept[0]) };
      kept.slice(1).forEach((run, offset) => {
        const copy = cloneDocument(found.shape);
        copy.id = nextId('shape');
        copy.geometry = { closed: false, points: normalizePathPoints(run) };
        found.siblings.splice(found.shapeIndex + 1 + offset, 0, copy);
      });
    }
  });
  const alive = new Set();
  const collect = (nodes) => nodes.forEach((node) => { alive.add(node.id); if (node.children) collect(node.children); });
  doc.peek().layers.forEach((layer) => collect(layer.shapes));
  selection.value = selection.peek().filter((sid) => alive.has(sid));
  clearAnchorSelection();
  statusText.value = 'Deleted anchors';
  return true;
}

/** Make the selected anchors corner, smooth, symmetric or cusp points (one undo step). */
export function setSelectedAnchorMode(mode) {
  const { shapeId, indices } = selectedAnchors.peek();
  const outline = shapeId && selection.peek().includes(shapeId) ? pathOf(shapeId) : null;
  if (!outline || !indices.length) { statusText.value = 'Select an anchor point first'; return false; }
  const points = setAnchorMode(outline.points, indices, mode, { closed: outline.closed });
  const label = { corner: 'Convert to corner', smooth: 'Convert to smooth', symmetric: 'Convert to symmetric', cusp: 'Break handles' }[mode] || 'Convert anchor';
  const changed = commitPathEdit(shapeId, points, label);
  statusText.value = changed ? `Anchor point → ${mode}` : `Anchor point is already ${mode}`;
  return changed;
}

export function pathOf(shapeId) {
  return shapeToPath(findShape(doc.peek(), shapeId)?.shape);
}

export function insertSelectedPathAnchor(shapeId, segmentIndex, t = 0.5) {
  const outline = pathOf(shapeId);
  if (!outline) return false;
  return commitPathEdit(shapeId, insertAnchor(outline.points, segmentIndex, t, { closed: outline.closed }), 'Add path anchor');
}
export function removeSelectedPathAnchor(shapeId, index) {
  const outline = pathOf(shapeId);
  if (!outline) return false;
  const points = removeAnchor(outline.points, index, { closed: outline.closed });
  if (points.length === outline.points.length) return false;
  commitPathEdit(shapeId, points, 'Delete path anchor');
  return true;
}
/** Round one path corner as one undoable step ("live corner" lever release). */
export function setPathAnchorRadius(shapeId, index, radius) {
  const found = findShape(doc.peek(), shapeId);
  if (!found || found.shape.kind !== 'path') return false;
  const geometry = found.shape.geometry;
  const current = geometry.points || [];
  const next = filletAnchor(current, index, radius, { closed: !!geometry.closed });
  if (next.length === current.length) return false;
  commitPathEdit(shapeId, next, 'Round corner');
  statusText.value = `Corner rounded (radius ${Math.round(Math.abs(radius))})`;
  return true;
}

export function movePathAnchor(shapeId, index, position) {
  const shape = findShape(doc.peek(), shapeId)?.shape;
  if (shape?.kind !== 'path') return false;
  commitPathEdit(shapeId, moveAnchor(shape.geometry.points, index, position));
  return true;
}
export function movePathHandle(shapeId, index, handle, position, options) {
  const shape = findShape(doc.peek(), shapeId)?.shape;
  if (shape?.kind !== 'path') return false;
  commitPathEdit(shapeId, moveAnchorHandle(shape.geometry.points, index, handle, position, options));
  return true;
}

/** Patch the style of every selected shape (one undo step). */
export const GROUP_STYLE_KEYS = new Set(['opacity', 'blendMode', 'isolateBlending', 'blur', 'shadow', 'glow', 'adjust', 'grain']);

/** Apply (or with null remove) a live effect: 'glow' | 'adjust' | 'grain' | 'blur' | 'shadow'. */
export function setEffect(name, value) {
  if (!['glow', 'adjust', 'grain', 'blur', 'shadow'].includes(name)) return false;
  if (!selection.peek().length) { statusText.value = 'Effects: select an object'; return false; }
  patchSelectedStyle({ [name]: value ?? null });
  return true;
}

export function patchSelectedStyle(patch) {
  setCurrentStyle(patch);
  const ids = selection.peek();
  if (!ids.length) return;
  // Re-applying the values an object already has (e.g. a field that fires
  // `change` twice) must not leave an empty undo step behind.
  const unchanged = (node, top) => {
    if (node.kind === 'group') {
      const own = Object.entries(patch).filter(([key]) => GROUP_STYLE_KEYS.has(key));
      return own.every(([key, value]) => JSON.stringify(node.style?.[key] ?? null) === JSON.stringify(value ?? null))
        && (node.children || []).every((child) => unchanged(child, false));
    }
    const own = Object.entries(patch).filter(([key]) => top || !GROUP_STYLE_KEYS.has(key));
    return own.every(([key, value]) => JSON.stringify(node.style?.[key] ?? null) === JSON.stringify(value ?? null));
  };
  if (ids.every((id) => { const found = findShape(doc.peek(), id); return found && unchanged(found.shape, true); })) return;
  transact('Update style', (draft) => {
    for (const id of ids) {
      const found = findShape(draft, id);
      if (!found) continue;
      // Opacity, blend mode and isolation belong to the group as a whole;
      // everything else (fill, stroke, ...) reaches the objects inside.
      const groupPatch = {};
      const leafPatch = {};
      for (const [key, value] of Object.entries(patch)) (GROUP_STYLE_KEYS.has(key) ? groupPatch : leafPatch)[key] = value;
      const apply = (node, top) => {
        if (node.kind === 'group') {
          if (Object.keys(groupPatch).length) node.style = { ...(node.style || {}), ...groupPatch };
          node.children.forEach((child) => apply(child, false));
        } else Object.assign(node.style, top ? patch : leafPatch); // a plain object takes every key
      };
      apply(found.shape, true);
    }
  });
}



/**
 * Distribute selected objects along one axis.
 * mode 'gap': equal gaps between objects (or exactly `value` px when given, starting from the first object);
 * 'start' | 'center' | 'end': equal spacing between left/top edges, centres or right/bottom edges.
 */
export function distributeSelected(axis = 'x', mode = 'gap', value = null) {
  const shapes = getSelectedShapes();
  if (shapes.length < (value != null && mode === 'gap' ? 2 : 3)) return false;
  const horizontal = axis === 'x';
  const pos = (box) => (horizontal ? box.x : box.y);
  const size = (box) => (horizontal ? box.width : box.height);
  const sorted = shapes.map((shape) => ({ id: shape.id, box: shapeBounds(shape) })).sort((a, b) => pos(a.box) - pos(b.box));
  const anchorOf = (box) => (mode === 'center' ? pos(box) + size(box) / 2 : mode === 'end' ? pos(box) + size(box) : pos(box));
  const targets = new Map();
  if (mode === 'gap') {
    const start = pos(sorted[0].box);
    const last = sorted.at(-1).box;
    const total = sorted.reduce((sum, item) => sum + size(item.box), 0);
    const gap = value != null ? Number(value) : (pos(last) + size(last) - start - total) / (sorted.length - 1);
    let cursor = start;
    for (const item of sorted) { targets.set(item.id, cursor); cursor += size(item.box) + gap; }
  } else {
    const first = anchorOf(sorted[0].box), lastAnchor = anchorOf(sorted.at(-1).box);
    const step = (lastAnchor - first) / (sorted.length - 1);
    sorted.forEach((item, i) => {
      const want = first + step * i;
      targets.set(item.id, mode === 'center' ? want - size(item.box) / 2 : mode === 'end' ? want - size(item.box) : want);
    });
  }
  transact(`Distribute ${axis === 'x' ? 'horizontal' : 'vertical'} ${mode}`, (draft) => {
    for (const [id, at] of targets) {
      const shape = findShape(draft, id)?.shape;
      if (!shape) continue;
      const next = { ...shapeBounds(shape) };
      if (horizontal) next.x = at; else next.y = at;
      applyBoxToShape(shape, next);
    }
  });
  return true;
}

function shapePointsForTransform(shape) {
  const g = shape.geometry;
  if (shape.kind === 'rect') {
    if (Array.isArray(g.radii)) return flattenOutline(shapeToPath(shape).points, true);
    const rx = Math.min(g.rx || 0, g.width / 2), ry = Math.min(g.ry || 0, g.height / 2);
    if (rx > 0 && ry > 0) {
      const corners = [
        { x: g.x + g.width - rx, y: g.y + ry, start: -90 },
        { x: g.x + g.width - rx, y: g.y + g.height - ry, start: 0 },
        { x: g.x + rx, y: g.y + g.height - ry, start: 90 },
        { x: g.x + rx, y: g.y + ry, start: 180 },
      ];
      return corners.flatMap((corner) => Array.from({ length: 9 }, (_, index) => {
        const angle = (corner.start + index * 90 / 8) * Math.PI / 180;
        return { x: corner.x + Math.cos(angle) * rx, y: corner.y + Math.sin(angle) * ry };
      }));
    }
    return [
      { x: g.x, y: g.y }, { x: g.x + g.width, y: g.y },
      { x: g.x + g.width, y: g.y + g.height }, { x: g.x, y: g.y + g.height },
    ];
  }
  if (shape.kind === 'ellipse') {
    const th = (g.rotation || 0) * Math.PI / 180;
    const c = Math.cos(th), s = Math.sin(th);
    return Array.from({ length: 64 }, (_, index) => {
      const angle = index * Math.PI * 2 / 64;
      const lx = Math.cos(angle) * g.rx, ly = Math.sin(angle) * g.ry;
      return { x: g.cx + c * lx - s * ly, y: g.cy + s * lx + c * ly };
    });
  }
  return g.points.map((point) => ({ ...point }));
}
function transformShapePoints(shape, transformPoint) {
  if (shape.kind === 'group') { (shape.children || []).forEach((child) => transformShapePoints(child, transformPoint)); return; }
  if (shape.kind === 'text') {
    // Live text stays editable: record the affine mapping as its matrix.
    const o = transformPoint({ x: 0, y: 0 }), x = transformPoint({ x: 1, y: 0 }), y = transformPoint({ x: 0, y: 1 });
    shape.geometry.matrix = multiply([x.x - o.x, x.y - o.y, y.x - o.x, y.y - o.y, o.x, o.y], shape.geometry.matrix || IDENTITY);
    return;
  }
  if (shape.kind === 'mesh') {
    const move = (point) => ({
      ...transformPoint(point),
      ...(point.inHandle ? { inHandle: transformPoint(point.inHandle) } : {}),
      ...(point.outHandle ? { outHandle: transformPoint(point.outHandle) } : {}),
    });
    shape.geometry.points = shape.geometry.points.map(move);
    shape.geometry.clip = shape.geometry.clip.map(move);
    return;
  }
  if (shape.kind === 'compound') {
    shape.geometry.subpaths = shape.geometry.subpaths.map((ring) => ({
      ...ring,
      points: ring.points.map((point) => transformPoint(point)),
    }));
    return;
  }
  if (shape.kind === 'path') {
    shape.geometry.points = shape.geometry.points.map((point) => ({
      ...transformPoint(point),
      ...(point.inHandle ? { inHandle: transformPoint(point.inHandle) } : {}),
      ...(point.outHandle ? { outHandle: transformPoint(point.outHandle) } : {}),
      ...(point.mode ? { mode: point.mode } : {}),
    }));
    return;
  }
  const closed = shape.kind === 'rect' || shape.kind === 'ellipse' || !!shape.geometry.closed;
  shape.geometry = { points: shapePointsForTransform(shape).map(transformPoint), closed };
  shape.kind = 'path';
}

/**
 * Rotate one shape about `center` by `degrees`. Ellipses keep their primitive
 * kind and only gain an orientation, so their arcs stay exactly elliptical;
 * other kinds bake the rotation into point geometry.
 */
function rotateShapeAbout(shape, center, degrees) {
  const amount = Number(degrees);
  if (!shape || !Number.isFinite(amount) || Math.abs(amount) < 1e-9) return;
  if (shape.kind === 'group') {
    for (const child of shape.children || []) rotateShapeAbout(child, center, amount);
    shape.rotation = (shape.rotation || 0) + amount;
    return;
  }
  const angle = amount * Math.PI / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const rotatePoint = (point) => {
    const x = point.x - center.x, y = point.y - center.y;
    return { x: center.x + x * cos - y * sin, y: center.y + x * sin + y * cos };
  };
  if (shape.kind === 'ellipse') {
    const g = shape.geometry;
    const next = rotatePoint({ x: g.cx, y: g.cy });
    g.cx = next.x;
    g.cy = next.y;
    g.rotation = (g.rotation || 0) + amount;
  } else {
    transformShapePoints(shape, rotatePoint);
  }
  shape.rotation = (shape.rotation || 0) + amount;
}

/** Apply one group rotation to a draft; reusable by the live gesture commit. */
export function applyRotationToShapes(draft, ids, center, degrees) {
  const amount = Number(degrees);
  if (!Number.isFinite(amount) || Math.abs(amount) < 1e-9) return false;
  let changed = false;
  for (const id of ids) {
    const shape = findShape(draft, id)?.shape;
    if (!shape) continue;
    rotateShapeAbout(shape, center, amount);
    changed = true;
  }
  return changed;
}


/** Rotate selection by a relative angle around the current reference point. */
export function rotateSelectedBy(degrees) {
  const shapes = getSelectedShapes();
  const amount = Number(degrees);
  if (!shapes.length || !Number.isFinite(amount) || Math.abs(amount) < 1e-9) return;
  const bounds = boundsOf(shapes);
  const center = selectionPivot(shapes, bounds);
  const ids = selection.peek();
  transact('Rotate selection', (draft) => {
    for (const id of ids) {
      const shape = findShape(draft, id)?.shape;
      if (!shape) continue;
      rotateShapeAbout(shape, center, amount);
    }
  });
}

/** Set an absolute rotation angle for selected objects around the reference point. */
export function setSelectedRotation(degrees) {
  const target = Number(degrees);
  const shapes = getSelectedShapes();
  if (!shapes.length || !Number.isFinite(target)) return;
  const bounds = boundsOf(shapes);
  const center = selectionPivot(shapes, bounds);
  const ids = selection.peek();
  transact('Rotate selection', (draft) => {
    for (const id of ids) {
      const shape = findShape(draft, id)?.shape;
      if (!shape) continue;
      const delta = target - (shape.rotation || 0);
      if (Math.abs(delta) < 1e-9) continue;
      rotateShapeAbout(shape, center, delta);
    }
  });
}

/** Reflect selected objects around the current reference point on one axis. */
export function reflectSelected(axis = 'horizontal') {
  const shapes = getSelectedShapes();
  if (!shapes.length) return;
  const bounds = boundsOf(shapes);
  const center = selectionPivot(shapes, bounds);
  const ids = selection.peek();
  transact(axis === 'horizontal' ? 'Reflect horizontally' : 'Reflect vertically', (draft) => {
    const mirror = (shape) => {
      if (shape.kind === 'group') { for (const child of shape.children || []) mirror(child); return; }
      const mapPoint = (point) => ({
        x: axis === 'horizontal' ? center.x * 2 - point.x : point.x,
        y: axis === 'vertical' ? center.y * 2 - point.y : point.y,
      });
      const flipRotation = (rotation) => axis === 'horizontal' ? 180 - Number(rotation || 0) : -Number(rotation || 0);
      if (shape.kind === 'ellipse') {
        const g = shape.geometry;
        const next = mapPoint({ x: g.cx, y: g.cy });
        g.cx = next.x;
        g.cy = next.y;
        g.rotation = flipRotation(g.rotation);
      } else {
        transformShapePoints(shape, mapPoint);
      }
      shape.rotation = flipRotation(shape.rotation);
    };
    for (const id of ids) {
      const shape = findShape(draft, id)?.shape;
      if (!shape) continue;
      mirror(shape);
    }
  });
}

/** Set a uniform corner radius on selected rectangle primitives. */
export function setSelectedCornerRadius(radius, corner = null) {
  const ids = selection.peek();
  const value = Math.max(0, Number(radius) || 0);
  if (!ids.some((id) => findShape(doc.peek(), id)?.shape.kind === 'rect')) return;
  transact('Set corner radius', (draft) => {
    for (const id of ids) {
      const shape = findShape(draft, id)?.shape;
      if (shape?.kind !== 'rect') continue;
      const g = shape.geometry;
      const max = Math.min(g.width, g.height) / 2;
      if (corner === null) {
        // All corners: back to the plain uniform rectangle.
        delete g.radii;
        g.rx = Math.min(value, max);
        g.ry = g.rx;
      } else {
        const radii = Array.isArray(g.radii) ? [...g.radii] : Array(4).fill(g.rx || 0);
        radii[corner] = Math.min(value, max);
        g.radii = radii;
        g.rx = 0; g.ry = 0;
      }
    }
  });
}

/** Swap fill and stroke independently for every selected shape. */
export function swapSelectedFillStroke() {
  const { fill, stroke } = currentStyle.peek();
  setCurrentStyle({ fill: stroke, stroke: fill });
  const ids = selection.peek();
  if (!ids.length) return;
  transact('Swap fill and stroke', (draft) => {
    for (const id of ids) {
      const shape = findShape(draft, id)?.shape;
      if (!shape) continue;
      const swap = (node) => {
        if (node.kind === 'group') { node.children.forEach(swap); return; }
        const fill = node.style.fill;
        node.style.fill = node.style.stroke;
        node.style.stroke = fill;
      };
      swap(shape);
    }
  });
}

/** Move/resize selected shapes by setting an absolute world box (per shape). */
export function setShapeBox(id, box) {
  transact('Transform', (draft) => {
    const found = findShape(draft, id);
    if (!found) return;
    applyBoxToShape(found.shape, box);
  });
}

/** Apply a world-box onto a shape's geometry (kind-aware). */
export function applyBoxToShape(shape, box) {
  if (shape.kind === 'group') {
    const source = shapeBounds(shape);
    const sx = source.width === 0 ? 1 : box.width / source.width;
    const sy = source.height === 0 ? 1 : box.height / source.height;
    for (const child of shape.children || []) {
      const childBox = shapeBounds(child);
      applyBoxToShape(child, { x: box.x + (childBox.x - source.x) * sx, y: box.y + (childBox.y - source.y) * sy, width: childBox.width * sx, height: childBox.height * sy });
    }
    return;
  }
  const g = shape.geometry;
  if (shape.kind === 'mesh' || (shape.kind === 'text' && (g.matrix || g.flow))) {
    resizeShapeToBox(shape, box);
    return;
  }
  switch (shape.kind) {
    case 'text': {
      const src = shapeBounds(shape);
      const sx = src.width === 0 ? 1 : box.width / src.width;
      const sy = src.height === 0 ? 1 : box.height / src.height;
      // Point text has one size: follow whichever axis was actually dragged.
      const scale = Math.abs(sx - 1) < 1e-6 ? sy : Math.abs(sy - 1) < 1e-6 ? sx : Math.sqrt(Math.abs(sx * sy));
      g.fontSize = Math.max(1, Math.round(g.fontSize * scale));
      if (Number.isFinite(g.letterSpacing)) g.letterSpacing = Math.round(g.letterSpacing * scale);
      if (Number.isFinite(g.measuredWidth)) g.measuredWidth = Math.round(g.measuredWidth * scale);
      const width = shapeBounds({ ...shape, geometry: g }).width;
      g.x = Math.round(box.x + (g.anchor === 'middle' ? width / 2 : g.anchor === 'end' ? width : 0));
      g.y = Math.round(box.y + g.fontSize * 0.8);
      break;
    }
    case 'rect': {
      const sx = g.width === 0 ? 1 : box.width / g.width;
      const sy = g.height === 0 ? 1 : box.height / g.height;
      g.x = box.x; g.y = box.y; g.width = box.width; g.height = box.height;
      if (Number.isFinite(g.rx)) g.rx *= Math.abs(sx);
      if (Number.isFinite(g.ry)) g.ry *= Math.abs(sy);
      if (Array.isArray(g.radii)) g.radii = g.radii.map((r) => r * Math.min(Math.abs(sx), Math.abs(sy)));
      break;
    }
    case 'ellipse': {
      const th = (g.rotation || 0) * Math.PI / 180;
      const src = shapeBounds(shape);
      const sx = src.width === 0 ? 1 : box.width / src.width;
      const sy = src.height === 0 ? 1 : box.height / src.height;
      const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
      if (Math.abs(Math.sin(th)) < 1e-9) {
        g.rx = box.width / 2; g.ry = box.height / 2;
      } else if (Math.abs(Math.cos(th)) < 1e-9) {
        g.rx = box.height / 2; g.ry = box.width / 2;
      } else if (Math.abs(sx - sy) < 1e-6) {
        g.rx *= sx; g.ry *= sx;
      } else {
        // Stretching a tilted ellipse cannot be stored as cx/cy/rx/ry, so
        // keep the exact outline as a Bézier path (affine maps are exact).
        const outline = shapeToPath(shape);
        const map = (p) => ({ x: box.x + (p.x - src.x) * sx, y: box.y + (p.y - src.y) * sy });
        shape.kind = 'path';
        shape.geometry = {
          closed: true,
          points: outline.points.map((p) => ({ ...map(p), inHandle: map(p.inHandle), outHandle: map(p.outHandle) })),
        };
        break;
      }
      g.cx = cx; g.cy = cy;
      break;
    }
    case 'line': {
      const src = shapeBounds(shape);
      const sx = src.width === 0 ? 1 : box.width / src.width;
      const sy = src.height === 0 ? 1 : box.height / src.height;
      g.points = g.points.map((p) => ({
        x: box.x + (p.x - src.x) * sx,
        y: box.y + (p.y - src.y) * sy,
      }));
      break;
    }
    case 'path': {
      const src = shapeBounds(shape);
      const sx = src.width === 0 ? 1 : box.width / src.width;
      const sy = src.height === 0 ? 1 : box.height / src.height;
      const mapPoint = (p) => ({ x: box.x + (p.x - src.x) * sx, y: box.y + (p.y - src.y) * sy });
      g.points = g.points.map((p) => ({
        ...mapPoint(p),
        ...(p.inHandle ? { inHandle: mapPoint(p.inHandle) } : {}),
        ...(p.outHandle ? { outHandle: mapPoint(p.outHandle) } : {}),
      }));
      break;
    }
    case 'compound': {
      const src = shapeBounds(shape);
      const sx = src.width === 0 ? 1 : box.width / src.width;
      const sy = src.height === 0 ? 1 : box.height / src.height;
      const mapPoint = (p) => ({ x: box.x + (p.x - src.x) * sx, y: box.y + (p.y - src.y) * sy });
      g.subpaths = (g.subpaths || []).map((ring) => ({ ...ring, points: ring.points.map(mapPoint) }));
      break;
    }
  }
}

/**
 * Resize/reposition the complete selection by editing its aggregate bounds.
 * Every selected shape keeps its relative position and proportions.
 */
export function setSelectionBounds(target) {
  const shapes = getSelectedShapes();
  const source = boundsOf(shapes);
  if (!source || !shapes.length) return;
  const sx = source.width === 0 ? 1 : target.width / source.width;
  const sy = source.height === 0 ? 1 : target.height / source.height;
  const ids = selection.peek();
  transact('Transform selection', (draft) => {
    for (const id of ids) {
      const found = findShape(draft, id);
      if (!found) continue;
      const box = shapeBounds(found.shape);
      applyBoxToShape(found.shape, {
        x: target.x + (box.x - source.x) * sx,
        y: target.y + (box.y - source.y) * sy,
        width: box.width * sx,
        height: box.height * sy,
      });
    }
  });
}

/* ------------------------------------------------------------------ */
/* Selection                                                           */
/* ------------------------------------------------------------------ */

export function select(ids, { additive = false } = {}) {
  const allowed = ids.filter((id) => !isNodeLocked(id));
  const next = additive
    ? Array.from(new Set([...selection.peek(), ...allowed]))
    : allowed;
  selection.value = next;
}

export function clearSelection() {
  if (selection.peek().length) selection.value = [];
}

/* ------------------------------------------------------------------ */
/* Layers                                                              */
/* ------------------------------------------------------------------ */

export function toggleLayerVisible(layerId) {
  const current = doc.peek().layers.find((layer) => layer.id === layerId);
  if (!current) return;
  if (current.visible && doc.peek().layers.filter((layer) => layer.visible).length <= 1) return;
  transact('Toggle layer visibility', (draft) => {
    const layer = draft.layers.find((l) => l.id === layerId);
    if (layer) layer.visible = !layer.visible;
  });
  const updatedLayer = doc.peek().layers.find((layer) => layer.id === layerId);
  if (updatedLayer && !updatedLayer.visible) {
    const hiddenIds = new Set();
    const collect = (nodes) => nodes.forEach((node) => { hiddenIds.add(node.id); if (node.kind === 'group') collect(node.children); });
    collect(updatedLayer.shapes);
    selection.value = selection.peek().filter((id) => !hiddenIds.has(id));
  }
  const active = doc.peek().layers.find((layer) => layer.id === activeLayerId.peek());
  if (!active?.visible) activeLayerId.value = doc.peek().layers.find((layer) => layer.visible)?.id || null;
}

export function toggleShapeVisible(shapeId) {
  const current = findShape(doc.peek(), shapeId)?.shape;
  if (!current) return;
  const hiding = current.visible;
  transact('Toggle visibility', (draft) => {
    const found = findShape(draft, shapeId);
    if (found) found.shape.visible = !found.shape.visible;
  });
  if (hiding) {
    const hiddenIds = new Set();
    const collect = (node) => {
      hiddenIds.add(node.id);
      if (node.kind === 'group') node.children.forEach(collect);
    };
    collect(current);
    selection.value = selection.peek().filter((id) => !hiddenIds.has(id));
  }
}

export function setLayerColor(id, color) {
  if (color != null && !/^#[0-9a-fA-F]{6}$/.test(color)) return false;
  transact('Layer colour', (draft) => {
    const layer = draft.layers.find((item) => item.id === id);
    if (!layer) return;
    if (color) layer.color = color; else delete layer.color;
  });
  return true;
}

/** Template layers are dimmed guides: not selectable, never exported or printed. */
export function toggleLayerTemplate(id) {
  const layers = doc.peek().layers;
  const target = layers.find((item) => item.id === id);
  if (!target) return false;
  if (!target.template && layers.filter((item) => !item.template && item.id !== id).length < 1) return false;
  transact(target.template ? 'Release template layer' : 'Make template layer', (draft) => {
    const layer = draft.layers.find((item) => item.id === id);
    if (layer.template) delete layer.template; else { layer.template = true; layer.visible = true; }
  });
  const now = doc.peek().layers.find((item) => item.id === id);
  if (now.template) {
    const ids = new Set();
    const collect = (nodes) => nodes.forEach((node) => { ids.add(node.id); if (node.kind === 'group') collect(node.children); });
    collect(now.shapes);
    selection.value = selection.peek().filter((sid) => !ids.has(sid));
    if (activeLayerId.peek() === id) activeLayerId.value = doc.peek().layers.find((item) => item.visible && !item.template)?.id || null;
  }
  return true;
}

export function addLayer(name) {
  const id = nextId('layer');
  transact('Add layer', (draft) => {
    draft.layers.push({ id, name: name || `Layer ${draft.layers.length + 1}`, visible: true, shapes: [] });
  });
  activeLayerId.value = id;
}
/** Delete a layer together with its objects (the last layer is never deleted). */
export function deleteLayer(id) {
  const layers = doc.peek().layers;
  if (layers.length <= 1 || !layers.some((layer) => layer.id === id)) return false;
  transact('Delete layer', (draft) => { draft.layers = draft.layers.filter((layer) => layer.id !== id); });
  selection.value = [];
  if (activeLayerId.peek() === id) activeLayerId.value = doc.peek().layers.find((layer) => layer.visible && !layer.template)?.id || doc.peek().layers[0].id;
  return true;
}
export function duplicateLayer(id) {
  const source = doc.peek().layers.find((layer) => layer.id === id);
  if (!source) return null;
  const copy = cloneDocument(source);
  copy.id = nextId('layer');
  copy.name = `${source.name} copy`;
  const reid = (node) => { node.id = nextId(node.kind === 'group' ? 'group' : 'shape'); node.children?.forEach(reid); };
  copy.shapes.forEach(reid);
  transact('Duplicate layer', (draft) => {
    const index = draft.layers.findIndex((layer) => layer.id === id);
    draft.layers.splice(index + 1, 0, copy);
  });
  activeLayerId.value = copy.id;
  return copy.id;
}
export function selectLayerObjects(id) {
  const layer = doc.peek().layers.find((item) => item.id === id);
  if (!layer || layer.template) return false;
  select(layer.shapes.filter((shape) => shape.visible !== false && !shape.locked).map((shape) => shape.id));
  return true;
}

export function setActiveLayer(id) {
  if (doc.peek().layers.some((layer) => layer.id === id && layer.visible && !layer.template)) activeLayerId.value = id;
}
export function renameLayer(id, name) {
  const value = String(name || '').trim();
  if (!value) return;
  transact('Rename layer', (draft) => {
    const layer = draft.layers.find((item) => item.id === id);
    if (layer) layer.name = value.slice(0, 80);
  });
}
export function deleteEmptyLayer(id) {
  if (doc.peek().layers.length <= 1) return;
  const layer = doc.peek().layers.find((item) => item.id === id);
  if (!layer || layer.shapes.length) return;
  transact('Delete layer', (draft) => { draft.layers = draft.layers.filter((item) => item.id !== id); });
  if (activeLayerId.peek() === id) activeLayerId.value = doc.peek().layers.find((item) => item.visible && !item.template)?.id || null;
}
export function setDocumentSize(width, height) {
  const w = Math.max(1, Math.min(100000, Number(width)));
  const h = Math.max(1, Math.min(100000, Number(height)));
  if (!Number.isFinite(w) || !Number.isFinite(h)) return;
  transact('Resize artboard', (draft) => {
    draft.width = w;
    draft.height = h;
    if (draft.artboards?.length) Object.assign(draft.artboards[0], { width: w, height: h });
  });
  resetView();
}

/** Reorder a shape within its current layer or group sibling stack. */
export function moveShapeZ(shapeId, dir) {
  transact(dir > 0 ? 'Bring forward' : 'Send backward', (draft) => {
    const found = findShape(draft, shapeId);
    if (!found) return;
    const targetIndex = found.shapeIndex + Math.sign(dir);
    if (targetIndex < 0 || targetIndex >= found.siblings.length) return;
    const sibling = found.siblings[targetIndex];
    found.siblings[targetIndex] = found.shape;
    found.siblings[found.shapeIndex] = sibling;
  });
}



/** Apply one Chaikin smoothing pass to selected open/closed polyline paths. */
export function smoothSelectedPaths(options = {}) {
  const ids = selection.peek();
  const smoothable = (shape) => shape?.kind === 'path' && shape.geometry.points.length >= 3;
  if (!ids.some((id) => smoothable(findShape(doc.peek(), id)?.shape))) return;
  const changes = new Map();
  for (const id of ids) {
    const shape = findShape(doc.peek(), id)?.shape;
    if (!smoothable(shape)) continue;
    const next = smoothedPoints(shape.geometry, options);
    if (JSON.stringify(next) !== JSON.stringify(shape.geometry.points)) changes.set(id, next);
  }
  if (!changes.size) return;
  transact('Smooth paths', (draft) => {
    for (const [id, points] of changes) findShape(draft, id).shape.geometry.points = points;
  });
}

/**
 * Smooth a whole path, or only the anchors near a brush trail. Jittery
 * anchors are thinned first; the remaining ones gain curve handles.
 */
function smoothedPoints({ points, closed }, { trail = null, radius = 12, tolerance = 2.5 } = {}) {
  const hasHandles = points.some((p) => p.inHandle || p.outHandle);
  const near = (p) => !trail || distanceToTrail(p, trail) <= radius;
  let next = points;
  if (!hasHandles && !closed) {
    const keep = new Set(simplifyPoints(points, tolerance));
    next = points.filter((p) => keep.has(p) || !near(p));
  }
  const only = trail ? new Set(next.map((p, i) => (near(p) ? i : -1)).filter((i) => i >= 0)) : null;
  return autoSmooth(next, closed, only);
}

/** Select every visible, unlocked object in the document. */
export function selectAll() {
  selection.value = selectableShapes().map((shape) => shape.id);
}

/**
 * Select every currently selectable object whose requested appearance
 * attribute matches the first selected object. Gradient fills compare by
 * their complete descriptor, not merely by the fallback solid colour.
 */
export function selectSameAppearance(attribute = 'fill') {
  if (!['fill', 'stroke', 'opacity'].includes(attribute)) {
    throw new TypeError(`Unsupported Select Same attribute: ${attribute}`);
  }
  const selected = getSelectedShapes();
  if (!selected.length) {
    statusText.value = 'Select Same: select an object first';
    return false;
  }
  const read = (shape) => {
    if (attribute === 'fill' && shape.style?.fillGradient) {
      return JSON.stringify({ fill: shape.style.fill ?? null, gradient: shape.style.fillGradient });
    }
    const value = shape.style?.[attribute];
    return JSON.stringify(value === undefined ? null : value);
  };
  const target = read(selected[0]);
  const matches = selectableShapes().filter((shape) => read(shape) === target).map((shape) => shape.id);
  selection.value = matches;
  statusText.value = `Select Same: ${matches.length} objects with matching ${attribute}`;
  return true;
}

/** Select all selectable objects that are not in the current selection. */
export function selectInverse() {
  const current = new Set(selection.peek());
  const inverse = selectableShapes().filter((shape) => !current.has(shape.id)).map((shape) => shape.id);
  selection.value = inverse;
  statusText.value = `Select Inverse: ${inverse.length} objects selected`;
  return true;
}

/** Select the adjacent drawable object in document stacking order. */
export function selectRelativeObject(direction = 'next') {
  if (!['next', 'previous'].includes(direction)) throw new TypeError('Invalid selection direction');
  const ordered = selectableShapes();
  if (!ordered.length) { selection.value = []; return false; }
  const currentId = selection.peek()[0];
  const currentIndex = ordered.findIndex((shape) => shape.id === currentId);
  const delta = direction === 'next' ? 1 : -1;
  const nextIndex = currentIndex < 0
    ? (direction === 'next' ? 0 : ordered.length - 1)
    : currentIndex + delta;
  if (nextIndex < 0 || nextIndex >= ordered.length) {
    statusText.value = `No object ${direction === 'next' ? 'above' : 'below'} the current selection`;
    return false;
  }
  selection.value = [ordered[nextIndex].id];
  statusText.value = `Selected object ${direction === 'next' ? 'above' : 'below'}`;
  return true;
}

/**
 * Average all anchors of the selected path-like objects on one or both axes.
 * Handles move with their anchor so the curve shape is preserved locally.
 */
export function averageSelectedAnchors(axis = 'both') {
  if (!['both', 'horizontal', 'vertical'].includes(axis)) throw new TypeError('Invalid average axis');
  const targets = getSelectedShapes().filter((shape) => ['path', 'rect', 'ellipse'].includes(shape.kind));
  const paths = targets.map((shape) => ({ id: shape.id, path: shapeToPath(shape) })).filter((item) => item.path?.points?.length);
  const anchors = paths.flatMap((item) => item.path.points);
  if (anchors.length < 2) {
    statusText.value = 'Average: select at least two anchors across path objects';
    return false;
  }
  const averageX = anchors.reduce((sum, point) => sum + point.x, 0) / anchors.length;
  const averageY = anchors.reduce((sum, point) => sum + point.y, 0) / anchors.length;
  transact('Average anchors', (draft) => {
    for (const item of paths) {
      const shape = findShape(draft, item.id)?.shape;
      if (!shape) continue;
      const path = shapeToPath(shape);
      if (!path) continue;
      const points = path.points.map((point) => {
        const dx = axis === 'vertical' ? 0 : averageX - point.x;
        const dy = axis === 'horizontal' ? 0 : averageY - point.y;
        return {
          ...point,
          x: axis === 'vertical' ? point.x : averageX,
          y: axis === 'horizontal' ? point.y : averageY,
          ...(point.inHandle ? { inHandle: { x: point.inHandle.x + dx, y: point.inHandle.y + dy } } : {}),
          ...(point.outHandle ? { outHandle: { x: point.outHandle.x + dx, y: point.outHandle.y + dy } } : {}),
        };
      });
      shape.kind = 'path';
      shape.geometry = { points, closed: path.closed };
    }
  });
  statusText.value = `Average: ${anchors.length} anchors aligned ${axis}`;
  return true;
}

/** Expand supported primitive geometry into editable path anchors. */
export function expandSelected() {
  const targets = getSelectedShapes().filter((shape) => ['rect', 'ellipse'].includes(shape.kind));
  if (!targets.length) {
    statusText.value = 'Expand: select a rectangle or ellipse';
    return false;
  }
  transact('Expand objects', (draft) => {
    for (const target of targets) {
      const shape = findShape(draft, target.id)?.shape;
      const path = shape && shapeToPath(shape);
      if (!shape || !path) continue;
      shape.kind = 'path';
      shape.geometry = { points: path.points.map((point) => ({ ...point })), closed: path.closed };
      shape.name = `${shape.name || 'Shape'} (expanded)`;
    }
  });
  statusText.value = `Expanded ${targets.length} object(s) to editable paths`;
  return true;
}

/** Group selected objects into one nested node (cross-parent safe). */
export function groupSelected(name = 'Group') {
  const ids = selection.peek();
  if (ids.length < 2) return false;
  const current = doc.peek();
  const found = ids.map((id) => findShape(current, id));
  if (found.some((item) => !item)) return false;
  // Objects are collected into the parent of the first selected object while
  // preserving their relative stacking order (cross-parent grouping).
  const insertBase = found[0].shapeIndex;
  const groupId = nextId('group');
  transact('Group objects', (draft) => {
    const located = ids.map((id) => findShape(draft, id)).filter(Boolean);
    if (located.length !== ids.length) return;
    const list = located[0].siblings;
    let insertAt = insertBase;
    for (const item of located) {
      if (item.siblings === list && item.shapeIndex < insertBase) insertAt -= 1;
    }
    const chosen = [...located]
      .sort((a, b) => (a.siblings === b.siblings ? a.shapeIndex - b.shapeIndex : 0))
      .map((item) => item.shape);
    for (const item of located) {
      const at = item.siblings.indexOf(item.shape);
      if (at >= 0) item.siblings.splice(at, 1);
    }
    list.splice(Math.min(Math.max(0, insertAt), list.length), 0, {
      id: groupId, kind: 'group', name: String(name || 'Group').slice(0, 80), visible: true, locked: false, children: chosen,
    });
  });
  selection.value = [groupId];
  statusText.value = 'Objects grouped';
  return true;
}

/** Ungroup selected group nodes, preserving their stacking order. */
export function ungroupSelected() {
  const ids = selection.peek();
  const releasable = (item) => item && (item.shape.kind === 'group' || item.shape.kind === 'compound');
  const targets = ids.map((id) => findShape(doc.peek(), id)).filter(releasable);
  if (!targets.length) return false;
  const restored = [];
  transact('Ungroup objects', (draft) => {
    for (const id of ids) {
      const found = findShape(draft, id);
      if (!releasable(found)) continue;
      const index = found.shapeIndex;
      // A group gives back its children; a compound path (e.g. a Pathfinder
      // result) is split into its separate sub-paths.
      const children = found.shape.kind === 'group'
        ? found.shape.children
        : found.shape.geometry.subpaths.map((ring) => {
          const path = createPath(ring.points, { closed: ring.closed }, { ...found.shape.style });
          path.name = 'Compound element';
          return path;
        });
      found.siblings.splice(index, 1, ...children);
      restored.push(...children.map((child) => child.id));
    }
  });
  selection.value = restored;
  statusText.value = 'Objects ungrouped';
  return true;
}

/** Duplicate selected objects in their original parent containers. */
export function duplicateSelected() {
  const ids = selection.peek();
  if (!ids.length) return;
  const copies = [];
  transact('Duplicate objects', (draft) => {
    for (const id of ids) {
      const found = findShape(draft, id);
      if (!found) continue;
      const copy = cloneDocument(found.shape);
      const assignIds = (node) => {
        node.id = nextId(node.kind === 'group' ? 'group' : 'copy');
        if (node.kind === 'group') node.children.forEach(assignIds);
      };
      assignIds(copy);
      copy.name = `${found.shape.name} copy`;
      const box = shapeBounds(copy);
      applyBoxToShape(copy, { ...box, x: box.x + 12, y: box.y + 12 });
      found.siblings.splice(found.shapeIndex + 1, 0, copy);
      copies.push(copy.id);
    }
  });
  selection.value = copies;
}

/* ------------------------------------------------------------------ */
/* Clipboard                                                           */
/* ------------------------------------------------------------------ */

/**
 * Detached copies of the last copied/cut artwork plus enough source context to
 * paste back into the same layer/group. The clipboard never holds live document
 * references, so later edits (or deletion) of the originals cannot corrupt it.
 */
export const clipboard = snapshotState(/** @type {null|{entries:{shape:Object,layerId:string,parentPath:string[]}[]}} */ (null));
export const canPaste = computed(() => Boolean(clipboard.value?.entries?.length));

/** Test/session helper: drop the clipboard contents without touching the document. */
export function resetClipboard() {
  clipboard.value = null;
}

/** Snapshot the selected shapes with their owning layer and ancestor groups. */
function clipboardSnapshot(document, ids) {
  const entries = [];
  for (const id of ids) {
    const found = findShape(document, id);
    if (!found) continue;
    entries.push({
      shape: cloneDocument(found.shape),
      layerId: found.layer.id,
      parentPath: found.path.slice(),
    });
  }
  return entries.length ? { entries } : null;
}

/** Copy the selection into the internal clipboard. Does not touch history. */
export function copySelected() {
  const ids = selection.peek();
  const snapshot = ids.length ? clipboardSnapshot(doc.peek(), ids) : null;
  if (!snapshot) {
    statusText.value = 'Nothing selected to copy';
    return false;
  }
  clipboard.value = snapshot;
  statusText.value = `Copied ${snapshot.entries.length} ${snapshot.entries.length === 1 ? 'object' : 'objects'}`;
  return true;
}

/** Cut = copy plus delete, recorded as exactly one undoable step. */
export function cutSelected() {
  const ids = selection.peek();
  const snapshot = ids.length ? clipboardSnapshot(doc.peek(), ids) : null;
  if (!snapshot) {
    statusText.value = 'Nothing selected to cut';
    return false;
  }
  clipboard.value = snapshot;
  transact(ids.length > 1 ? `Cut ${ids.length} objects` : 'Cut object', (draft) => {
    removeShapeIds(draft, new Set(ids));
  });
  selection.value = [];
  statusText.value = `Cut ${snapshot.entries.length} ${snapshot.entries.length === 1 ? 'object' : 'objects'}`;
  return true;
}

/** Resolve the sibling array a clipboard entry should paste back into. */
function pasteContainer(target, entry) {
  const layer = target.layers.find((item) => item.id === entry.layerId)
    || [...target.layers].reverse().find((item) => item.visible && !item.template)
    || target.layers[0];
  if (!layer) return null;
  let nodes = layer.shapes;
  for (const groupId of entry.parentPath) {
    const group = nodes.find((node) => node.id === groupId && node.kind === 'group');
    // The group was deleted since copying: fall back to the layer root.
    if (!group) return layer.shapes;
    nodes = group.children;
  }
  return nodes;
}

/** Paste clipboard copies back into their original containers, offset like Duplicate. */
export const constrainProportions = stateOf(false);

/** Hide the selected objects (Ctrl+3). */
export function hideSelected() {
  const ids = selection.peek();
  if (!ids.length) return false;
  transact('Hide', (draft) => {
    for (const id of ids) { const found = findShape(draft, id); if (found) found.shape.visible = false; }
  });
  selection.value = [];
  return true;
}

/** Show every hidden object and select it (Ctrl+Alt+3). */
export function showAll() {
  const revealed = [];
  transact('Show all', (draft) => {
    const visit = (nodes) => {
      for (const node of nodes) {
        if (node.visible === false) { node.visible = true; revealed.push(node.id); }
        if (node.kind === 'group') visit(node.children);
      }
    };
    for (const layer of draft.layers) if (layer.visible && !layer.template) visit(layer.shapes);
  });
  if (revealed.length) selection.value = revealed;
  return revealed.length;
}

/** mode: 'offset' (default), 'place', 'front' or 'back'. */
export function pasteClipboard(mode = 'offset') {
  const snapshot = clipboard.peek();
  if (!snapshot?.entries?.length) {
    statusText.value = 'Clipboard is empty';
    return false;
  }
  const pasted = [];
  const selected = new Set(selection.peek());
  transact(snapshot.entries.length > 1 ? `Paste ${snapshot.entries.length} objects` : 'Paste object', (draft) => {
    for (const entry of snapshot.entries) {
      const siblings = pasteContainer(draft, entry);
      if (!siblings) continue;
      const copy = cloneDocument(entry.shape);
      const assignIds = (node) => {
        node.id = nextId(node.kind === 'group' ? 'group' : 'copy');
        if (node.kind === 'group') node.children.forEach(assignIds);
      };
      assignIds(copy);
      copy.name = `${entry.shape.name} copy`;
      if (mode === 'offset') translateShape(copy, 12, 12);
      const chosen = siblings.map((n, i) => (selected.has(n.id) ? i : -1)).filter((i) => i >= 0);
      if (mode === 'back') siblings.splice(chosen.length ? Math.min(...chosen) : 0, 0, copy);
      else if (mode === 'front' && chosen.length) siblings.splice(Math.max(...chosen) + 1, 0, copy);
      else siblings.push(copy);
      pasted.push(copy.id);
    }
  });
  if (!pasted.length) {
    statusText.value = 'Nothing pasted';
    return false;
  }
  selection.value = pasted;
  statusText.value = `Pasted ${pasted.length} ${pasted.length === 1 ? 'object' : 'objects'}`;
  return true;
}

/** Reorder selected objects within their current sibling containers. */
export function arrangeSelected(where) {
  const ids = new Set(selection.peek());
  if (!ids.size) return;
  const labels = { front: 'Bring to front', back: 'Send to back', forward: 'Bring forward', backward: 'Send backward' };
  transact(labels[where] || 'Arrange', (draft) => {
    const reorder = (nodes) => {
      const chosen = nodes.filter((node) => ids.has(node.id));
      if (chosen.length && (where === 'forward' || where === 'backward')) {
        // One step: each chosen object swaps with the unselected neighbour.
        if (where === 'forward') {
          for (let i = nodes.length - 2; i >= 0; i -= 1) {
            if (ids.has(nodes[i].id) && !ids.has(nodes[i + 1].id)) [nodes[i], nodes[i + 1]] = [nodes[i + 1], nodes[i]];
          }
        } else {
          for (let i = 1; i < nodes.length; i += 1) {
            if (ids.has(nodes[i].id) && !ids.has(nodes[i - 1].id)) [nodes[i], nodes[i - 1]] = [nodes[i - 1], nodes[i]];
          }
        }
      } else if (chosen.length) {
        const rest = nodes.filter((node) => !ids.has(node.id));
        nodes.splice(0, nodes.length, ...(where === 'front' ? [...rest, ...chosen] : [...chosen, ...rest]));
      }
      for (const node of nodes) if (node.kind === 'group') reorder(node.children);
    };
    for (const layer of draft.layers) reorder(layer.shapes);
  });
}

/** Align selected objects to the configured target (selection/key object/artboard). */
export function alignSelected(mode) {
  const shapes = getSelectedShapes();
  const target = alignTarget.peek();
  if (!shapes.length) return;
  if (shapes.length < 2 && target !== 'artboard') return;
  const keyed = keyObjectId.peek() && shapes.find((shape) => shape.id === keyObjectId.peek());
  const keyShape = target === 'keyObject' && shapes.length >= 2 ? (keyed || shapes[shapes.length - 1]) : null;
  const movable = keyShape ? shapes.filter((shape) => shape !== keyShape) : shapes;
  const bounds = target === 'artboard'
    ? { x: 0, y: 0, width: doc.peek().width, height: doc.peek().height }
    : keyShape ? shapeBounds(keyShape) : boundsOf(shapes);
  if (!bounds) return;
  const ids = movable.map((shape) => shape.id);
  transact(`Align ${mode}`, (draft) => {
    for (const id of ids) {
      const found = findShape(draft, id);
      if (!found) continue;
      const box = shapeBounds(found.shape);
      const next = { ...box };
      if (mode === 'left') next.x = bounds.x;
      if (mode === 'center-x') next.x = bounds.x + (bounds.width - box.width) / 2;
      if (mode === 'right') next.x = bounds.x + bounds.width - box.width;
      if (mode === 'top') next.y = bounds.y;
      if (mode === 'center-y') next.y = bounds.y + (bounds.height - box.height) / 2;
      if (mode === 'bottom') next.y = bounds.y + bounds.height - box.height;
      applyBoxToShape(found.shape, next);
    }
  });
}

const TEXT_FIELDS = ['text', 'fontFamily', 'fontSize', 'fontWeight', 'letterSpacing', 'anchor', 'measuredWidth', 'fontStyle', 'textDecoration'];

/** Patch typing properties on the selected text shapes. */
export function updateTextGeometry(patch) {
  const ids = selection.peek();
  if (!ids.length) return;
  const clean = {};
  for (const key of TEXT_FIELDS) if (patch[key] !== undefined) clean[key] = patch[key];
  if (clean.fontSize != null) clean.fontSize = Math.max(1, Number(clean.fontSize) || 1);
  if (clean.letterSpacing != null) clean.letterSpacing = Number(clean.letterSpacing) || 0;
  if (clean.anchor != null && !['start', 'middle', 'end'].includes(clean.anchor)) delete clean.anchor;
  if (clean.fontStyle != null && !['normal', 'italic'].includes(clean.fontStyle)) delete clean.fontStyle;
  if (clean.textDecoration != null && !['none', 'underline', 'line-through'].includes(clean.textDecoration)) delete clean.textDecoration;
  if (clean.text != null) clean.text = String(clean.text).slice(0, 2000);
  if (!Object.keys(clean).length) return;
  transact('Edit text', (draft) => {
    for (const id of ids) {
      const found = findShape(draft, id);
      if (!found) continue;
      const apply = (node) => {
        if (node.kind === 'group') { node.children.forEach(apply); return; }
        if (node.kind !== 'text') return;
        Object.assign(node.geometry, clean);
      };
      apply(found.shape);
    }
  });
}

export function renameShape(shapeId, name) {
  const clean = String(name || '').trim().slice(0, 120);
  if (!clean) return false;
  const found = findShape(doc.peek(), shapeId);
  if (!found) return false;
  transact('Rename object', (draft) => {
    const node = findShape(draft, shapeId)?.shape;
    if (node) node.name = clean;
  });
  statusText.value = `Renamed to ${clean}`;
  return true;
}

/* ------------------------------------------------------------------ */
/* Logo-workflow path commands: Join / Offset Path / Outline Stroke   */
/* ------------------------------------------------------------------ */

/** Close one open path (Join with a single selection), Illustrator Ctrl+J parity. */
export function joinSelectedPaths() {
  const shapes = getSelectedShapes().filter((shape) => shape.kind === 'path' && !shape.geometry.closed);
  if (!shapes.length) { statusText.value = 'Join: select open path(s)'; return false; }
  if (shapes.length === 1) {
    const shape = shapes[0];
    if (shape.geometry.points.length < 3) { statusText.value = 'Join: path needs at least 3 points to close'; return false; }
    transact('Join path', (draft) => {
      const found = findShape(draft, shape.id);
      if (found) found.shape.geometry.closed = true;
    });
    statusText.value = 'Join: first and last anchor connected (path closed)';
    return true;
  }
  let current = shapes[0].geometry;
  for (let i = 1; i < shapes.length; i += 1) {
    const merged = joinPaths(current, shapes[i].geometry);
    if (!merged) { statusText.value = 'Join: only open paths can be joined'; return false; }
    current = { points: merged, closed: false };
  }
  const merged = current;
  const keepStyle = { ...shapes[0].style, strokeWidth: shapes[0].style.strokeWidth || 1 };
  replaceOperandsWithMany(shapes.map((shape) => shape.id), [createPath(merged.points, { closed: false }, keepStyle)], 'Join paths');
  statusText.value = `Join: ${shapes.length} paths merged into one`;
  return true;
}

/** Offset Path: place a parallel copy of one selected closed path. */
export function offsetSelectedPath() {
  if (typeof window !== 'undefined' && window.prompt) {
    const asked = window.prompt('Offset Path distance (world units, negative inside)', '10');
    if (asked == null) return false;
    return offsetSelectedPathBy(Number(asked));
  }
  return offsetSelectedPathBy(10);
}

export function offsetSelectedPathBy(distance) {
  if (!Number.isFinite(distance) || !distance) { statusText.value = 'Offset Path: enter a non-zero distance'; return false; }
  const shapes = getSelectedShapes().filter((shape) => ['path', 'compound'].includes(shape.kind));
  if (!shapes.length) { statusText.value = 'Offset Path: select a path or compound path'; return false; }
  const results = [];
  for (const shape of shapes) {
    const ring = shape.kind === 'compound' ? (shape.geometry.subpaths || [])[0] : { points: shape.geometry.points, closed: shape.geometry.closed };
    if (!ring || ring.points.length < 3 || !ring.closed) continue;
    const offset = offsetRing(ring.points, distance);
    if (!offset) continue;
    const copy = createPath(offset, { closed: true }, { ...shape.style, fill: null, strokeWidth: Math.max(shape.style.strokeWidth || 1, 1) });
    copy.name = `Offset ${Math.round(distance)}px`;
    results.push(copy);
  }
  if (!results.length) { statusText.value = 'Offset Path: closed paths only'; return false; }
  addShapes(results);
  selection.value = results.map((shape) => shape.id);
  statusText.value = `Offset Path: ${results.length} outline(s) created`;
  return true;
}

/** Outline Stroke: replace selected stroked open paths with filled outline shapes. */
export function outlineSelectedStroke() {
  const shapes = getSelectedShapes().filter((shape) =>
    shape.kind === 'line' || (shape.kind === 'path' && !shape.geometry.closed));
  const linePoints = (shape) => shape.kind === 'line'
    ? [{ x: shape.geometry.points[0].x, y: shape.geometry.points[0].y }, { x: shape.geometry.points[1].x, y: shape.geometry.points[1].y }]
    : shape.geometry.points;
  const widthOf = (shape) => Math.max(shape.style.strokeWidth || 1, 1);
  const ready = shapes.map((shape) => {
    const flat = flattenPathPoints(linePoints(shape), { closed: false, steps: 10 });
    return { shape, ring: flat ? strokeOutline(flat, widthOf(shape)) : null };
  })
    .filter((item) => item.ring);
  if (!ready.length) { statusText.value = 'Outline Stroke: select stroked open paths or lines'; return false; }
  const results = ready.map(({ shape, ring }) =>
    createPath(ring, { closed: true }, { ...shape.style, fill: shape.style.stroke || '#111827', stroke: null, strokeWidth: 1 }));
  replaceOperandsWithMany(ready.map(({ shape }) => shape.id), results, 'Outline stroke');
  statusText.value = `Outline Stroke: ${results.length} shape(s)`;
  return true;
}

/** Declare one selected object as the key object for align-to-key-object. */
export function setKeyObject(shapeId) {
  if (!shapeId) {
    keyObjectId.value = null;
    statusText.value = 'Key object cleared';
    return true;
  }
  if (!selection.peek().includes(shapeId)) {
    statusText.value = 'Key object must be part of the selection';
    return false;
  }
  keyObjectId.value = shapeId;
  setAlignTarget('keyObject');
  const name = findShape(doc.peek(), shapeId)?.shape.name || 'object';
  statusText.value = `${name} is the key object — alignment uses its bounds`;
  return true;
}

/** Replace the active document after validating a JSON import payload. */
/** Per-tab undo history: snapshot the stacks so a tab can park them while another is active. */
export function takeHistory() { return { undo: [...history.undoStack], redo: [...history.redoStack] }; }
export function restoreHistory(saved) {
  history.undoStack.length = 0; history.redoStack.length = 0;
  if (saved) { history.undoStack.push(...saved.undo); history.redoStack.push(...saved.redo); }
  historyRevision.value += 1;
}

export function replaceDocument(nextDocument, { history: parked } = {}) {
  if (!nextDocument || !Array.isArray(nextDocument.layers) ||
      !Number.isFinite(nextDocument.width) || !Number.isFinite(nextDocument.height)) {
    throw new TypeError('Invalid Vectorize document');
  }
  batch(() => {
    doc.setState(validateDocument(nextDocument));
    activeLayerId.value = doc.peek().layers.find((layer) => layer.visible && !layer.template)?.id || null;
    selection.value = [];
    rotationPreview.value = null;
    pathEditPreview.value = null;
    history.clear();
    if (parked) { history.undoStack.push(...parked.undo); history.redoStack.push(...parked.redo); }
    historyRevision.value += 1;
    resetView();
    statusText.value = 'Document opened';
  });
}

/* ------------------------------------------------------------------ */
/* Viewport helpers (NOT history-tracked — view state, not artwork)    */
/* ------------------------------------------------------------------ */

export function pan(dx, dy) {
  viewport.value = panBy(viewport.peek(), dx, dy);
}

export function rotateViewBy(degrees, { absolute = false } = {}) {
  viewport.value = rotateView(viewport.peek(), degrees, { absolute });
  statusText.value = viewport.peek().rotation ? `View rotated ${Math.round(viewport.peek().rotation)}°` : 'View rotation reset';
}

export function zoom(factor, anchorScreen) {
  const vp = viewport.peek();
  viewport.value = zoomAt(vp, anchorScreen ?? { x: vp.width / 2, y: vp.height / 2 }, factor);
}

export function zoomToBox(box) {
  viewport.value = fitViewport(viewport.peek(), box, 24);
}

/** Fit artboard `index` (wraps around) into the view, keeping the view rotation. */
export function goToArtboard(index) {
  const boards = artboardsOf(doc.peek());
  const i = ((index % boards.length) + boards.length) % boards.length;
  const rotation = viewport.peek().rotation || 0;
  const fitted = fitViewport({ ...viewport.peek(), rotation: 0 }, boards[i], 48);
  viewport.value = rotation ? rotateView(fitted, rotation, { absolute: true }) : fitted;
  activeArtboard.value = i;
  statusText.value = `Artboard ${i + 1} of ${boards.length}`;
  return i;
}

export function resetView() {
  const d = doc.peek();
  viewport.value = fitViewport(viewport.peek(), { x: 0, y: 0, width: d.width, height: d.height });
  statusText.value = 'View fitted';
}

export function setViewportSize(width, height) {
  const vp = viewport.peek();
  if (Math.abs(vp.width - width) < 1 && Math.abs(vp.height - height) < 1) return;
  viewport.value = { ...vp, width, height };
}

/* ------------------------------------------------------------------ */
/* Gestures: transient preview -> single final commit                  */
/* ------------------------------------------------------------------ */

let gestureBefore = null; // deep snapshot taken when a transform gesture starts

/** Call on pointer-down of a move/resize gesture. */
export function beginTransformGesture() {
  gestureBefore = cloneDocument(doc.peek());
  isGesturing.value = true;
}

/**
 * Live preview during drag — updates ONLY the cheap preview state, never the
 * document, so bound panels stay quiet until the gesture ends.
 */
export function previewTransform(ids, dx, dy) {
  dragPreview.value = ids.length ? { ids: ids.slice(), dx, dy } : null;
}

/** Update selected object geometry visually while a resize gesture is active. */
export function previewResize(ids, startBox, endBox) {
  resizePreview.value = ids.length ? {
    ids: ids.slice(),
    startBox: { ...startBox },
    endBox: { ...endBox },
  } : null;
}

/** Update the selected SVG objects visually without mutating document data. */
export function previewRotation(ids, center, angle) {
  rotationPreview.value = ids.length ? { ids: ids.slice(), center: { ...center }, angle } : null;
}

/**
 * Commit the finished gesture as ONE history entry. If nothing moved, the
 * gesture is discarded silently.
 */
export function endTransformGesture(mutateFinal) {
  isGesturing.value = false;
  dragPreview.value = null;
  resizePreview.value = null;
  rotationPreview.value = null;
  const before = gestureBefore;
  gestureBefore = null;
  if (!before || !mutateFinal) return;
  const after = cloneDocument(before);
  let changed = false;
  mutateFinal(after, () => { changed = true; });
  if (!changed) return; // pure click, no-op: keep history clean
  history.record(
    makeRestoreCommand('Transform', before, after)
  );
  commitDoc(after);
  historyRevision.value += 1;
}

function makeRestoreCommand(label, before, after) {
  return {
    label,
    do: () => commitDoc(after),
    undo: () => commitDoc(before),
  };
}

/* ------------------------------------------------------------------ */
/* Undo / redo                                                         */
/* ------------------------------------------------------------------ */

export function undo() {
  batch(() => {
    const cmd = history.undo();
    if (cmd) historyRevision.value += 1;
    statusText.value = cmd ? `Undo: ${cmd.label}` : 'Nothing to undo';
  });
}

export function redo() {
  batch(() => {
    const cmd = history.redo();
    if (cmd) historyRevision.value += 1;
    statusText.value = cmd ? `Redo: ${cmd.label}` : 'Nothing to redo';
  });
}

/** Reset the whole editor (used by "New document"). */
export function newDocument() {
  batch(() => {
    doc.value = createDocument({ name: 'Untitled' });
    activeLayerId.value = doc.peek().layers[0]?.id || null;
    selection.value = [];
    rotationPreview.value = null;
    pathEditPreview.value = null;
    isolationId.value = null;
    history.clear();
    historyRevision.value += 1;
    resetView();
    statusText.value = 'New document';
  });
}

/* ================================================================== */
/* P3 — advanced transforms and alignment                             */
/* ================================================================== */

function anchorPointOf(bounds, anchor) {
  const x = anchor.endsWith('left') ? bounds.x : anchor.endsWith('right') ? bounds.x + bounds.width : bounds.x + bounds.width / 2;
  const y = anchor.startsWith('top') ? bounds.y : anchor.startsWith('bottom') ? bounds.y + bounds.height : bounds.y + bounds.height / 2;
  return { x, y };
}

/** Pivot for rotate/reflect/shear honoring the nine-point reference. */
function selectionPivot(shapes, bounds = boundsOf(shapes)) {
  const anchor = transformAnchor.peek();
  if (!anchor || anchor === 'center') return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  return anchorPointOf(bounds, anchor);
}

/** Select the nine-point transform reference. */
export function setTransformAnchor(anchor) {
  if (['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'].includes(anchor)) {
    transformAnchor.value = anchor;
  }
}

/** Nudge the selection by a small world-space delta (arrow keys). */
export function nudgeSelected(dx, dy) {
  const ids = selection.peek();
  const mx = Number(dx) || 0, my = Number(dy) || 0;
  if (!ids.length || (!mx && !my)) return false;
  transact('Nudge selection', (draft) => {
    for (const id of ids) {
      const shape = findShape(draft, id)?.shape;
      if (shape) translateShape(shape, mx, my);
    }
  });
  recordTransform({ dx: mx, dy: my });
  return true;
}

/** Horizontal shear of the selection around the reference point. */
export function setSelectedShear(degrees) {
  const shapes = getSelectedShapes();
  const amount = Number(degrees);
  if (!shapes.length || !Number.isFinite(amount)) return false;
  const pivot = selectionPivot(shapes);
  const factor = Math.tan(Math.max(-85, Math.min(85, amount)) * Math.PI / 180);
  const ids = selection.peek();
  transact('Shear selection', (draft) => {
    for (const id of ids) {
      const shape = findShape(draft, id)?.shape;
      if (!shape) continue;
      transformShapePoints(shape, (point) => ({ x: point.x + (point.y - pivot.y) * factor, y: point.y }));
    }
  });
  return true;
}

/** Last recorded transform for the Transform Again (repeat/copy) workflow. */
let lastTransform = null;
export function recordTransform(delta) {
  lastTransform = { dx: 0, dy: 0, scale: 1, rotate: 0, ...delta };
}
export function transformAgain({ copy = false } = {}) {
  if (!lastTransform) {
    statusText.value = 'Nothing to transform again';
    return false;
  }
  return transformEach(lastTransform, { copy });
}

/**
 * Transform Each: apply the same numeric transform around every selected
 * object's own center. With `copy`, transformed duplicates are inserted and
 * selected instead of moving the originals.
 */
export function transformEach({ dx = 0, dy = 0, scale = 1, rotate = 0 } = {}, { copy = false } = {}) {
  const ids = selection.peek();
  if (!ids.length) return false;
  const sx = Number(scale), rot = Number(rotate), mx = Number(dx), my = Number(dy);
  if (![sx, rot, mx, my].every(Number.isFinite) || sx <= 0) return false;
  const created = [];
  transact(copy ? 'Transform each copy' : 'Transform each', (draft) => {
    for (const id of ids) {
      const found = findShape(draft, id);
      if (!found) continue;
      let target = found.shape;
      if (copy) {
        target = cloneDocument(found.shape);
        assignFreshIds(target);
        target.name = `${found.shape.name} copy`;
        found.siblings.splice(found.shapeIndex + 1, 0, target);
        created.push(target.id);
      }
      const box = shapeBounds(target);
      const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      if (sx !== 1) {
        applyBoxToShape(target, {
          x: center.x - (box.width * sx) / 2,
          y: center.y - (box.height * sx) / 2,
          width: box.width * sx,
          height: box.height * sx,
        });
      }
      if (rot) {
        const angle = rot * Math.PI / 180;
        const cos = Math.cos(angle), sin = Math.sin(angle);
        transformShapePoints(target, (point) => {
          const x = point.x - center.x, y = point.y - center.y;
          return { x: center.x + x * cos - y * sin, y: center.y + x * sin + y * cos };
        });
        target.rotation = (target.rotation || 0) + rot;
      }
      if (mx || my) translateShape(target, mx, my);
    }
  });
  if (copy && created.length) selection.value = created;
  recordTransform({ dx: mx, dy: my, scale: sx, rotate: rot });
  return true;
}

function assignFreshIds(node) {
  node.id = nextId(node.kind === 'group' ? 'group' : node.kind);
  if (node.kind === 'group') (node.children || []).forEach(assignFreshIds);
}

/** Select the alignment target: aggregate selection, key object or artboard. */
export function setAlignTarget(target) {
  if (['selection', 'keyObject', 'artboard'].includes(target)) {
    alignTarget.value = target;
    statusText.value = `Align to ${target === 'keyObject' ? 'key object' : target}`;
  }
}

/* ================================================================== */
/* P0/P5 — locks, isolation, object reordering and structures         */
/* ================================================================== */

/** True when the node or any of its ancestors is locked. */
export function isNodeLocked(id) {
  const found = findShape(doc.peek(), id);
  if (!found) return true;
  if (found.shape.locked === true) return true;
  return (found.path || []).some((ancestorId) => findShape(doc.peek(), ancestorId)?.shape.locked === true);
}

/** Leaf shapes that pointer interactions may hit: visible, unlocked, in-isolation. */
export function selectableShapes() {
  const isoIds = isolationIdSet();
  const out = [];
  const visit = (nodes, ancestorsLocked = false, ancestorsVisible = true) => {
    for (const node of nodes || []) {
      const visible = ancestorsVisible && node.visible !== false;
      const locked = ancestorsLocked || node.locked === true;
      if (node.kind === 'group') { visit(node.children, locked, visible); continue; }
      if (!visible || locked) continue;
      if (isoIds && !isoIds.has(node.id)) continue;
      out.push(node);
    }
  };
  for (const layer of doc.peek().layers) if (layer.visible && !layer.template) visit(layer.shapes);
  return out;
}

/** Lock or unlock a node (and implicitly its descendants). Undoable. */
export function toggleShapeLock(shapeId) {
  const found = findShape(doc.peek(), shapeId);
  if (!found) return false;
  const locking = found.shape.locked !== true;
  transact(locking ? 'Lock object' : 'Unlock object', (draft) => {
    const node = findShape(draft, shapeId)?.shape;
    if (node) node.locked = locking;
  });
  if (locking) {
    const lockedIds = new Set();
    const collect = (node) => { lockedIds.add(node.id); if (node.kind === 'group') (node.children || []).forEach(collect); };
    collect(found.shape);
    selection.value = selection.peek().filter((id) => !lockedIds.has(id));
  }
  statusText.value = locking ? 'Object locked' : 'Object unlocked';
  return true;
}

/** Enter group isolation mode (UI state). Only the group's contents stay active. */
export function enterIsolation(id) {
  const found = findShape(doc.peek(), id);
  if (found?.shape.kind !== 'group') return false;
  isolationId.value = id;
  selection.value = [];
  statusText.value = `Isolation mode — ${found.shape.name} (Esc to exit)`;
  return true;
}

/** Leave group isolation mode. */
export function exitIsolation() {
  if (!isolationId.peek()) return false;
  isolationId.value = null;
  statusText.value = 'Exited isolation mode';
  return true;
}

/** Ids that stay undimmed during isolation: group, its contents and ancestors. */
export function isolationIdSet() {
  const id = isolationId.peek();
  if (!id) return null;
  const found = findShape(doc.peek(), id);
  if (!found) return null;
  const ids = new Set(found.path || []);
  const collect = (node) => { ids.add(node.id); if (node.kind === 'group') (node.children || []).forEach(collect); };
  collect(found.shape);
  return ids;
}

/** Every node including groups, bottom-to-top across visible layers. */
function allNodes(doc) {
  const out = [];
  const visit = (nodes) => {
    for (const node of nodes || []) {
      out.push(node);
      if (node.kind === 'group') visit(node.children);
    }
  };
  for (const layer of doc.layers) if (layer.visible && !layer.template) visit(layer.shapes);
  return out;
}

/** Undoable: lock every selected node so hit-testing and selection skip it. */
export function lockSelected() {
  const ids = selection.peek();
  if (!ids.length) return false;
  transact('Lock objects', (draft) => {
    const targets = new Set(ids);
    // Groups are lockable themselves: descendants inherit the lock through
    // isNodeLocked(), so a locked group keeps its children untouchable.
    for (const node of allNodes(draft)) if (targets.has(node.id)) node.locked = true;
  });
  selection.value = [];
  statusText.value = 'Locked selection';
  return true;
}

/** Undoable: unlock every locked node in the document. */
export function unlockAll() {
  transact('Unlock all objects', (draft) => {
    for (const node of allNodes(draft)) if (node.locked) node.locked = false;
  });
  statusText.value = 'All objects unlocked';
  return true;
}

/** Enter isolation mode for the group enclosing the first selected object. */
export function isolateSelection() {
  const found = selection.peek()[0] ? findShape(doc.peek(), selection.peek()[0]) : null;
  const groupId = [...(found?.path || [])].reverse().find((id) => findShape(doc.peek(), id)?.shape.kind === 'group');
  if (!groupId) {
    statusText.value = 'Select an object inside a group to isolate it';
    return false;
  }
  return enterIsolation(groupId);
}

/**
 * Drag-reorder support: move a node into another container (group id, or a
 * layer id) at a specific index. `null` parent keeps the node's own layer.
 */
export function moveShapeTo(shapeId, targetParentId, targetIndex) {
  const current = doc.peek();
  const found = findShape(current, shapeId);
  if (!found) return false;
  // Reject cycles: a group cannot move into itself or its own descendants.
  if (found.shape.kind === 'group' && targetParentId) {
    const ids = new Set();
    const collect = (node) => { ids.add(node.id); if (node.kind === 'group') (node.children || []).forEach(collect); };
    collect(found.shape);
    if (ids.has(targetParentId)) {
      statusText.value = 'Cannot move a group into itself';
      return false;
    }
  }
  let ok = false;
  transact('Reorder object', (draft) => {
    const located = findShape(draft, shapeId);
    if (!located) return;
    const node = located.shape;
    const from = located.siblings.indexOf(node);
    if (from >= 0) located.siblings.splice(from, 1);
    let list = null;
    if (targetParentId) {
      const parent = findShape(draft, targetParentId);
      if (parent) {
        list = parent.shape.kind === 'group' ? parent.shape.children : parent.layer.id === targetParentId ? parent.layer.shapes : null;
      }
    } else {
      list = located.layer.shapes;
    }
    if (!list) {
      if (from >= 0) located.siblings.splice(from, 0, node);
      return;
    }
    const to = Math.max(0, Math.min(list.length, Number(targetIndex) || 0));
    list.splice(to, 0, node);
    ok = true;
  });
  return ok;
}

/* ================================================================== */
/* P4/P5 — Pathfinder Boolean ops, compound paths, clipping masks      */
/* ================================================================== */

const PATHFINDER_OPS = {
  unite: { op: 'unite', label: 'Unite' },
  'minus-front': { op: 'minus', label: 'Minus Front' },
  minus: { op: 'minus', label: 'Minus Front' }, // stable alias used by UI commands
  intersect: { op: 'intersect', label: 'Intersect' },
  exclude: { op: 'exclude', label: 'Exclude' },
  divide: { op: 'divide', label: 'Divide' },
  trim: { op: 'trim', label: 'Trim' },
  merge: { op: 'merge', label: 'Merge' },
  crop: { op: 'crop', label: 'Crop' },
  outline: { op: 'outline', label: 'Outline' },
};

/** Shared preconditions + replacement for Pathfinder and compound commands. */
function collectBooleanOperands(minOperands = 2) {
  const ids = selection.peek();
  if (ids.length < minOperands) return { error: `Select ${minOperands === 2 ? 'two or more' : 'an'} object${minOperands === 2 ? 's' : ''} first` };
  const located = ids.map((id) => findShape(doc.peek(), id));
  if (located.some((item) => !item)) return { error: 'Selection contains missing objects' };
  if (located.some((item) => item.shape.kind === 'group')) return { error: 'Ungroup the selection first (Ctrl+Shift+G)' };
  const parentList = located[0].siblings;
  if (located.some((item) => item.siblings !== parentList)) return { error: 'Select shapes that share the same group or layer' };
  const operands = located.map((item) => shapeToRings(item.shape));
  const rejected = operands.find((result) => !result.ok);
  if (rejected) return { error: rejected.reason };
  const stacked = located
    .map((item, index) => ({ item, rings: operands[index].rings }))
    .sort((a, b) => a.item.shapeIndex - b.item.shapeIndex);
  return { ids, located, operandRings: operands.map((result) => result.rings), stacked };
}

/** Replace all operands with the given result nodes at the topmost position. */
function replaceOperandsWithMany(ids, results, label) {
  const resultIds = results.map((result) => result.id);
  transact(label, (draft) => {
    const items = ids.map((id) => findShape(draft, id)).filter(Boolean);
    if (!items.length) return;
    const list = items[0].siblings;
    const topIndex = Math.max(...items.map((item) => item.shapeIndex));
    const removedBelow = items.filter((item) => item.shapeIndex < topIndex).length;
    for (const item of items) {
      const at = list.indexOf(item.shape);
      if (at >= 0) list.splice(at, 1);
    }
    list.splice(Math.min(Math.max(0, topIndex - removedBelow), list.length), 0, ...results);
  });
  selection.value = resultIds;
}

/** Replace all operands with one result node at the topmost operand position. */
function replaceOperandsWith(ids, result, label) {
  replaceOperandsWithMany(ids, [result], label);
}

/**
 * Run a Pathfinder Boolean operation over the selected closed shapes.
 * Only Unite, Minus Front, Intersect and Exclude are enabled; unsupported
 * geometry is rejected with a status message instead of corrupting output.
 */
export function pathfinderOp(kind) {
  const spec = PATHFINDER_OPS[kind];
  if (!spec) {
    statusText.value = `Pathfinder: unknown operation "${kind}"`;
    return false;
  }
  const ready = collectBooleanOperands(kind === 'outline' ? 1 : 2);
  if (ready.error) { statusText.value = `Pathfinder: ${ready.error}`; return false; }
  const stacked = ready.stacked; // bottom-to-top operands with their shapes
  if (spec.op === 'outline') return runOutline(ready, spec.label);
  if (spec.op === 'divide') return runDivide(ready, spec.label);
  if (spec.op === 'trim') return runTrim(ready, spec.label);
  if (spec.op === 'merge') return runMerge(ready, spec.label);
  if (spec.op === 'crop') return runCrop(ready, spec.label);
  const resultRings = combineRings(spec.op, stacked.map((entry) => entry.rings));
  if (!resultRings.length) {
    statusText.value = `${spec.label} produced empty geometry — nothing changed`;
    return false;
  }
  // Illustrator semantics: Minus Front keeps the back (bottom) artwork's
  // appearance because the subtracted front object is consumed; every other
  // Boolean operation adopts the topmost operand's appearance.
  const styleSource = spec.op === 'minus' ? stacked[0] : stacked[stacked.length - 1];
  const result = createCompound(resultRings.map((points) => ({ points, closed: true })), { ...styleSource.item.shape.style });
  result.name = spec.label;
  replaceOperandsWith(ready.ids, result, `Pathfinder ${spec.label}`);
  statusText.value = `${spec.label} applied`;
  return true;
}

/** Shape from one result ring set: a path for one ring, a compound for more. */
function ringsToShape(rings, style, name) {
  if (rings.length === 1) return createPath(rings[0], { closed: true }, { ...style });
  const shape = createCompound(rings.map((points) => ({ points, closed: true })), { ...style });
  shape.name = name;
  return shape;
}

/** Topmost operand style covering a probe point (Divide style attribution). */
function styleAtPoint(stacked, point) {
  if (!point) return { ...stacked[stacked.length - 1].item.shape.style };
  for (let i = stacked.length - 1; i >= 0; i -= 1) {
    if (pointInRings(point, stacked[i].rings)) return { ...stacked[i].item.shape.style };
  }
  return { ...stacked[stacked.length - 1].item.shape.style };
}

function runDivide(ready, label) {
  const parts = divideOperands(ready.stacked.map((entry) => entry.rings));
  if (!parts.length) {
    statusText.value = `${label} produced empty geometry — nothing changed`;
    return false;
  }
  const results = parts.map((rings) => {
    const shape = ringsToShape(rings, styleAtPoint(ready.stacked, interiorProbePoint(rings)), label);
    shape.name = label;
    return shape;
  });
  replaceOperandsWithMany(ready.ids, results, `Pathfinder ${label}`);
  statusText.value = `${label} produced ${results.length} ${results.length === 1 ? 'region' : 'regions'}`;
  return true;
}

function runTrim(ready, label) {
  const stacked = ready.stacked;
  const surviving = trimOperands(stacked.map((entry) => entry.rings));
  if (!surviving.length) {
    statusText.value = `${label} hid every operand — nothing changed`;
    return false;
  }
  const results = surviving.map((rings, index) => {
    const shape = ringsToShape(rings, stacked[index].item.shape.style, label);
    shape.name = label;
    return shape;
  });
  replaceOperandsWithMany(ready.ids, results, `Pathfinder ${label}`);
  statusText.value = `${label} applied`;
  return true;
}

function runMerge(ready, label) {
  const stacked = ready.stacked;
  const surviving = trimOperands(stacked.map((entry) => entry.rings));
  const groups = [];
  const styleKey = (style) => JSON.stringify([style.fill, style.stroke, style.strokeWidth, style.opacity]);
  surviving.forEach((rings, index) => {
    const style = stacked[index].item.shape.style;
    const existing = groups.find((group) => group.key === styleKey(style));
    if (existing) existing.rings = booleanOp('unite', existing.rings, rings);
    else groups.push({ key: styleKey(style), style, rings });
  });
  const results = groups.filter((group) => group.rings.length).map((group) => {
    const shape = ringsToShape(group.rings, group.style, label);
    shape.name = label;
    return shape;
  });
  if (!results.length) {
    statusText.value = `${label} hid every operand — nothing changed`;
    return false;
  }
  replaceOperandsWithMany(ready.ids, results, `Pathfinder ${label}`);
  statusText.value = `${label} applied`;
  return true;
}

function runCrop(ready, label) {
  const stacked = ready.stacked;
  const sets = cropOperands(stacked.map((entry) => entry.rings));
  if (!sets.length) {
    statusText.value = `${label} produced empty geometry — nothing changed`;
    return false;
  }
  const baseStyle = stacked[0].item.shape.style; // bottom artwork keeps its appearance
  const results = sets.map((rings) => {
    const shape = ringsToShape(rings, baseStyle, label);
    shape.name = label;
    return shape;
  });
  replaceOperandsWithMany(ready.ids, results, `Pathfinder ${label}`);
  statusText.value = `${label} applied`;
  return true;
}

function runOutline(ready, label) {
  const topmost = ready.stacked[ready.stacked.length - 1].item.shape.style;
  const segments = outlineSegments(ready.stacked.map((entry) => entry.rings));
  if (!segments.length) {
    statusText.value = `${label} produced empty geometry — nothing changed`;
    return false;
  }
  const stroke = topmost.stroke || topmost.fill || '#000000';
  const results = segments.map(([a, b]) => {
    const shape = createPath([a, b], { closed: false }, {
      ...topmost,
      fill: null,
      stroke,
      strokeWidth: Math.max(topmost.strokeWidth || 1, 1),
    });
    shape.name = label;
    return shape;
  });
  replaceOperandsWithMany(ready.ids, results, `Pathfinder ${label}`);
  statusText.value = `${label} produced ${results.length} ${results.length === 1 ? 'edge' : 'edges'}`;
  return true;
}

/* ------------------------------------------------------------------ */
/* Shape Builder                                                       */
/* ------------------------------------------------------------------ */

/** Bounded regions of the selected Boolean operands (Shape Builder faces). */
export function shapeBuilderRegions() {
  const ready = collectBooleanOperands(2);
  if (ready.error) return [];
  return detectRegions(ready.stacked.map((entry) => entry.rings));
}

/** Queue or dequeue one face for the pending Shape Builder merge. */
export function shapeBuilderToggle(rings) {
  const key = regionKeyOf(rings);
  const pending = shapeBuilderPending.peek();
  const exists = pending.some((entry) => entry.key === key);
  shapeBuilderPending.value = exists
    ? pending.filter((entry) => entry.key !== key)
    : [...pending, { key, rings: rings.map((ring) => ring.map((p) => ({ x: p.x, y: p.y }))) }];
  statusText.value = `Shape Builder: ${shapeBuilderPending.peek().length} region(s) queued — Enter commits, Esc cancels`;
  return !exists;
}

/** Discard queued Shape Builder regions without touching the document. */
export function shapeBuilderDiscard() {
  if (!shapeBuilderPending.peek().length) return false;
  shapeBuilderPending.value = [];
  statusText.value = 'Shape Builder: pending regions discarded';
  return true;
}

/** Commit the queued regions as one merged shape (one undoable entry). */
export function shapeBuilderCommit() {
  const pending = shapeBuilderPending.peek();
  if (!pending.length) return false;
  const ready = collectBooleanOperands(2);
  if (ready.error) {
    statusText.value = `Shape Builder: ${ready.error}`;
    return false;
  }
  const consumed = pending.map((entry) => entry.rings);
  const rings = dissolveFaces(consumed);
  if (!rings.length) {
    shapeBuilderPending.value = [];
    statusText.value = 'Shape Builder: queued regions collapse to nothing';
    return false;
  }
  const style = styleAtPoint(ready.stacked, interiorProbePoint(consumed[0]));
  const result = ringsToShape(rings, style, 'Shape Builder');
  result.name = 'Shape Builder';
  replaceOperandsWithMany(ready.ids, [...operandRemainders(ready, consumed), result], 'Shape Builder merge');
  shapeBuilderPending.value = [];
  statusText.value = `Shape Builder: merged ${pending.length} region(s)`;
  return true;
}

/**
 * What is left of each operand once `consumed` faces are taken away. Operands
 * that lose nothing are returned untouched, so their curves stay exact.
 */
function operandRemainders(ready, consumed) {
  const taken = new Set(consumed.map(regionKeyOf));
  const faces = shapeBuilderRegions().map((rings) => ({ rings, key: regionKeyOf(rings), probe: interiorProbePoint(rings) }));
  const results = [];
  for (const { item, rings } of ready.stacked) {
    const inside = faces.filter((face) => face.probe && pointInRings(face.probe, rings));
    const left = inside.filter((face) => !taken.has(face.key));
    if (left.length === inside.length) { results.push(item.shape); continue; }
    const remainder = dissolveFaces(left.map((face) => face.rings));
    if (!remainder.length) continue;
    const shape = ringsToShape(remainder, item.shape.style, item.shape.name);
    shape.name = item.shape.name;
    results.push(shape);
  }
  return results;
}

/**
 * Subtract one face: queued faces are dequeued, otherwise the region is
 * erased from the merged artwork in a single undoable step.
 */
export function shapeBuilderSubtract(rings) {
  const key = regionKeyOf(rings);
  const pending = shapeBuilderPending.peek();
  if (pending.some((entry) => entry.key === key)) {
    shapeBuilderPending.value = pending.filter((entry) => entry.key !== key);
    statusText.value = `Shape Builder: ${shapeBuilderPending.peek().length} region(s) queued`;
    return true;
  }
  const ready = collectBooleanOperands(2);
  if (ready.error) { statusText.value = `Shape Builder: ${ready.error}`; return false; }
  const results = operandRemainders(ready, [rings]);
  replaceOperandsWithMany(ready.ids, results, 'Shape Builder erase');
  statusText.value = results.length ? 'Shape Builder: region removed' : 'Shape Builder: region removed (nothing left)';
  return true;
}

const toolExitHandlers = new Set();

/** Let the interaction layer finish an unfinished gesture before a tool change. */
export function onToolExit(handler) {
  toolExitHandlers.add(handler);
  return () => toolExitHandlers.delete(handler);
}

/** Switch the active tool, committing queued Shape Builder regions first. */
export function setActiveTool(id) {
  const previous = activeTool.peek();
  if (previous !== id) for (const handler of toolExitHandlers) handler(previous, id);
  if (activeTool.peek() === 'shapeBuilder' && id !== 'shapeBuilder') {
    if (shapeBuilderPending.peek().length) shapeBuilderCommit();
    shapeBuilderDiscard(); // clean leftovers if the commit could not run
  }
  activeTool.value = id;
  return id;
}

/** Combine selected closed paths into one compound path (even-odd fill). */
export function makeCompoundPath() {
  const ready = collectBooleanOperands();
  if (ready.error) { statusText.value = `Compound path: ${ready.error}`; return false; }
  const rings = ready.operandRings.flat();
  const topmost = ready.located.reduce((best, item) => (item.shapeIndex > best.shapeIndex ? item : best), ready.located[0]);
  const result = createCompound(rings.map((points) => ({ points, closed: true })), { ...topmost.shape.style });
  result.name = 'Compound Path';
  replaceOperandsWith(ready.ids, result, 'Make compound path');
  statusText.value = 'Compound path created';
  return true;
}

/** Split a compound path back into separate editable paths. */
export function releaseCompoundPath() {
  const ids = selection.peek();
  const compounds = ids.map((id) => findShape(doc.peek(), id)).filter((item) => item?.shape.kind === 'compound');
  if (!compounds.length) {
    statusText.value = 'Select a compound path to release';
    return false;
  }
  const releasedIds = [];
  transact('Release compound path', (draft) => {
    for (const id of ids) {
      const found = findShape(draft, id);
      if (found?.shape.kind !== 'compound') continue;
      const paths = found.shape.geometry.subpaths.map((ring) => {
        const path = createPath(ring.points, { closed: ring.closed }, { ...found.shape.style });
        path.name = 'Compound element';
        return path;
      });
      paths.forEach((path) => releasedIds.push(path.id));
      found.siblings.splice(found.shapeIndex, 1, ...paths);
    }
  });
  selection.value = releasedIds;
  statusText.value = 'Compound path released';
  return true;
}

/** Group the selection with the topmost object acting as its clipping mask. */
export function makeClippingMask({ luminance = false } = {}) {
  const ids = selection.peek();
  if (ids.length < 2) { statusText.value = 'Select two or more objects (the topmost becomes the mask)'; return false; }
  const located = ids.map((id) => findShape(doc.peek(), id));
  if (located.some((item) => !item)) return false;
  const parentList = located[0].siblings;
  if (located.some((item) => item.siblings !== parentList)) {
    statusText.value = 'Clipping mask objects must share the same parent';
    return false;
  }
  const groupId = nextId('group');
  transact(luminance ? 'Make opacity mask' : 'Make clipping mask', (draft) => {
    const items = ids.map((id) => findShape(draft, id)).filter(Boolean);
    const list = items[0].siblings;
    const topIndex = Math.max(...items.map((item) => item.shapeIndex));
    const removedBelow = items.filter((item) => item.shapeIndex < topIndex).length;
    const chosen = [...items].sort((a, b) => a.shapeIndex - b.shapeIndex).map((item) => item.shape);
    for (const item of items) {
      const at = list.indexOf(item.shape);
      if (at >= 0) list.splice(at, 1);
    }
    list.splice(Math.min(Math.max(0, topIndex - removedBelow), list.length), 0, {
      id: groupId, kind: 'group', name: luminance ? 'Opacity Mask' : 'Clipping Mask', visible: true, locked: false, clip: true, ...(luminance ? { maskMode: 'luminance' } : {}), children: chosen,
    });
  });
  selection.value = [groupId];
  statusText.value = luminance ? 'Opacity mask created' : 'Clipping mask created';
  return true;
}

/** Release a clipping-mask group: mask becomes visible and children ungroup. */
export function releaseClippingMask() {
  const ids = selection.peek();
  const group = ids.length === 1 ? findShape(doc.peek(), ids[0])?.shape : null;
  if (group?.kind !== 'group' || group.clip !== true) {
    statusText.value = 'Select a clipping mask group to release';
    return false;
  }
  const childIds = (group.children || []).map((child) => child.id);
  transact('Release clipping mask', (draft) => {
    const found = findShape(draft, ids[0]);
    if (found?.shape.kind !== 'group' || found.shape.clip !== true) return;
    found.shape.clip = false;
    const children = found.shape.children || [];
    found.siblings.splice(found.shapeIndex, 1, ...children);
  });
  selection.value = childIds;
  statusText.value = 'Clipping mask released';
  return true;
}

/* ------------------------------------------------------------------ */
/* Eraser and duplication                                              */
/* ------------------------------------------------------------------ */

/** Erase the area swept by a round eraser from the selection, or from all art. */
export function eraseAlong(trail, radius) {
  if (!trail.length) return false;
  const chosen = new Set(getSelectedShapes().map((shape) => shape.id));
  const targets = selectableShapes().filter((shape) =>
    shape.kind !== 'text' && (!chosen.size || chosen.has(shape.id) || [...chosen].some((id) => findShape(doc.peek(), shape.id)?.path.includes(id))));
  const path = simplifyPoints(trail, radius / 6);
  const changes = new Map();
  for (const shape of targets) {
    const pieces = erasedPieces(shape, path, radius);
    if (pieces) changes.set(shape.id, pieces);
  }
  if (!changes.size) return false;
  const added = [];
  const removed = new Set();
  transact('Erase', (draft) => {
    for (const [id, pieces] of changes) {
      const found = findShape(draft, id);
      if (!found) continue;
      found.siblings.splice(found.shapeIndex, 1, ...pieces);
      removed.add(id);
      added.push(...pieces.map((piece) => piece.id));
    }
  });
  if (chosen.size) selection.value = [...selection.peek().filter((id) => !removed.has(id) && findShape(doc.peek(), id)), ...added];
  statusText.value = 'Erased';
  return true;
}

/** Replacement shapes for one erased object, or null when it was not touched. */
function erasedPieces(shape, trail, radius) {
  const boolean = shapeToRings(shape);
  const finish = (piece) => Object.assign(piece, { name: shape.name });
  if (boolean.ok) {
    if (!trailTouchesRings(trail, boolean.rings, radius)) return null;
    let rings = boolean.rings;
    const ends = trail.length === 1 ? [[trail[0], trail[0]]] : trail.slice(1).map((p, i) => [trail[i], p]);
    ends.forEach(([a, b], index) => {
      if (rings.length) rings = booleanOp('minus', rings, [capsule(a, b, radius, index)]);
    });
    if (!rings.length) return [];
    return ringComponents(rings).map((part) => finish(ringsToShape(part, shape.style, shape.name)));
  }
  const outline = shapeToPath(shape);
  if (!outline) return null;
  const samples = resample(flattenOutline(outline.points, false), Math.max(radius / 4, 0.5));
  const runs = [[]];
  let hit = false;
  for (const point of samples) {
    if (distanceToTrail(point, trail) <= radius) { hit = true; runs.push([]); }
    else runs[runs.length - 1].push(point);
  }
  if (!hit) return null;
  return runs.filter((run) => run.length >= 2)
    .map((run) => finish(createPath(simplifyPoints(run, 0.5), { closed: false }, { ...shape.style })));
}

/** Deep copy with fresh ids, for Alt-drag duplication. */
function freshCopy(node) {
  const copy = cloneDocument(node);
  const renumber = (item) => {
    item.id = nextId(item.kind);
    if (item.kind === 'group') item.children.forEach(renumber);
  };
  renumber(copy);
  return copy;
}

/** Add moved copies of `ids` to a draft; returns the new ids. */
export function duplicateInDraft(draft, ids, dx, dy) {
  const made = [];
  for (const id of ids) {
    const found = findShape(draft, id);
    if (!found) continue;
    const copy = freshCopy(found.shape);
    translateShape(copy, dx, dy);
    found.siblings.splice(found.shapeIndex + 1, 0, copy);
    made.push(copy.id);
  }
  return made;
}

/* ------------------------------------------------------------------ */
/* Generic edits used by the modular tools                             */
/* ------------------------------------------------------------------ */

/** Selected nodes (groups stay whole). */
export function selectedNodes() {
  return selection.peek().map((id) => findShape(doc.peek(), id)?.shape).filter(Boolean);
}

/**
 * Swap nodes and add new ones as one undo step. A replacement may be a node,
 * an array of nodes or null (delete). `select` overrides the new selection.
 */
export function applyNodes(label, { replace = new Map(), add = [], select: ids = null } = {}) {
  draftShapes.value = null;
  if (!replace.size && !add.length) return false;
  const gone = new Set();
  const made = [];
  transact(label, (draft) => {
    for (const [id, next] of replace) {
      const found = findShape(draft, id);
      if (!found) continue;
      const list = [next].flat().filter(Boolean).map((node) => cloneDocument(node));
      found.siblings.splice(found.shapeIndex, 1, ...list);
      if (!list.some((node) => node.id === id)) gone.add(id);
      made.push(...list.map((node) => node.id).filter((nodeId) => nodeId !== id));
    }
    if (add.length) {
      const requested = activeLayerId.peek();
      const layer = draft.layers.find((item) => item.id === requested && item.visible && !item.template) ||
        [...draft.layers].reverse().find((item) => item.visible && !item.template);
      layer?.shapes.push(...add.map((node) => cloneDocument(node)));
    }
  });
  const kept = selection.peek().filter((id) => !gone.has(id));
  selection.value = ids ?? [...kept, ...made, ...add.map((node) => node.id)];
  return true;
}

/** Edit document-level data (artboards, slices, guides) as one undo step. */
export function editDocument(label, mutate) {
  return transact(label, mutate);
}


/* ------------------------------------------------------------------ */
/* Drawing aids: freehand options, outline stroke, shading, Draw Inside */
/* ------------------------------------------------------------------ */

/** Options for the Pencil and Paintbrush tools. */
export const drawingOptions = snapshotState({ smoothing: 35, taper: 'none', taperAmount: 0.3, pressure: true, width: 5 });
export function setDrawingOptions(patch) {
  drawingOptions.value = { ...drawingOptions.peek(), ...patch };
}

export { BRUSH_PRESETS } from '../core/brushes.js';

/**
 * Freeform gradient: colour points (positions as 0..1 of the shape's box) become soft radial
 * blobs inside a clipping group, so colours blend smoothly across the object.
 */
export function freeformGradientSelected(points, { radius = 0.75 } = {}) {
  const pts = (points || []).filter((p) => p && /^#[0-9a-fA-F]{6}$/.test(p.color) && Number.isFinite(p.x) && Number.isFinite(p.y));
  const target = getSelectedShapes().find((shape) => ['path', 'rect', 'ellipse'].includes(shape.kind));
  if (!target || pts.length < 2) { statusText.value = 'Freeform gradient: select a shape and give 2+ colour points'; return false; }
  const box = shapeBounds(target);
  const base = pts.reduce((acc, p) => acc.map((v, i) => v + parseInt(p.color.slice(1 + i * 2, 3 + i * 2), 16) / pts.length), [0, 0, 0]);
  const baseHex = `#${base.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  const groupId = nextId('group');
  const r = Math.max(box.width, box.height) * radius;
  transact('Freeform gradient', (draft) => {
    const found = findShape(draft, target.id);
    if (!found) return;
    const maskCopy = structuredClone(found.shape);
    maskCopy.id = nextId(maskCopy.kind);
    maskCopy.name = 'Freeform mask';
    const baseCopy = structuredClone(found.shape);
    baseCopy.id = nextId(baseCopy.kind);
    baseCopy.name = 'Freeform base';
    baseCopy.style = { ...baseCopy.style, fill: baseHex, fillGradient: null, fillImage: null, fillPattern: null, stroke: null, strokeWidth: 0 };
    const blobs = pts.map((p, i) => {
      const cx = box.x + p.x * box.width, cy = box.y + p.y * box.height;
      const blob = createEllipse({ x: cx - r, y: cy - r, width: r * 2, height: r * 2 }, {
        fill: p.color, stroke: null, strokeWidth: 0, opacity: 1,
        fillGradient: { type: 'radial', angle: 0, stops: [{ offset: 0, color: p.color, opacity: 1 }, { offset: 1, color: p.color, opacity: 0 }] },
      });
      blob.name = `Gradient point ${i + 1}`;
      return blob;
    });
    const outline = { ...found.shape.style };
    maskCopy.style = { ...maskCopy.style, fill: '#000000', fillGradient: null, fillImage: null, fillPattern: null };
    found.siblings.splice(found.shapeIndex, 1, { id: groupId, kind: 'group', name: 'Freeform gradient', visible: true, locked: false, clip: true, children: [baseCopy, ...blobs, maskCopy] });
    if (outline.stroke) {
      const ring = structuredClone(found.shape); ring.id = nextId(ring.kind); ring.name = 'Freeform outline';
      ring.style = { ...outline, fill: null, fillGradient: null, fillImage: null, fillPattern: null };
      found.siblings.splice(found.shapeIndex + 1, 0, ring);
    }
  });
  selection.value = [groupId];
  statusText.value = 'Freeform gradient applied';
  return true;
}

const pointsKey = (points) => JSON.stringify(points.map((p) => [Math.round(p.x * 100), Math.round(p.y * 100)]));

/**
 * Envelope Distort (live): the warped result lives in the shape's geometry (so bounds, hit-testing and export
 * just work) while `shape.envelope` keeps the undistorted source, so type/amount can be changed again or released.
 * If the geometry was edited or moved after warping, the current geometry becomes the new source.
 */
/**
 * Build the envelope result for the current selection without committing it.
 * spec: {type, amount} for presets or {type:'mesh', rows, cols, offsets}. Returns {nodes, box, sources} or null.
 */
export function buildEnvelopeNodes(spec) {
  const targets = getSelectedShapes().filter((shape) => ['path', 'rect', 'ellipse'].includes(shape.kind) && shapeToPath(shape));
  if (!targets.length) return null;
  const sources = targets.map((shape) => {
    const outline = shapeToPath(shape);
    const live = shape.kind === 'path' && shape.envelope && shape.envelope.appliedKey === pointsKey(outline.points);
    return live ? { points: shape.envelope.source.points, closed: shape.envelope.source.closed } : { points: outline.points, closed: outline.closed };
  });
  const box = spec.box || boundsOf(sources.map((src, i) => ({ ...targets[i], kind: 'path', geometry: { points: src.points, closed: src.closed } })));
  const mesh = spec.type === 'mesh';
  const warp = mesh ? (p) => meshWarpPoint(p, box, spec.rows, spec.cols, spec.offsets) : null;
  const nodes = [];
  targets.forEach((target, i) => {
    const src = sources[i];
    const warped = envelopeDistort(src.points, src.closed, spec.type, Number(spec.amount) || 0, box, { warp });
    if (warped.length < 2) return;
    const next = createPath(warped, { closed: src.closed }, { ...target.style });
    next.id = target.id; next.name = target.name;
    next.envelope = {
      type: spec.type, amount: Number(spec.amount) || 0, source: { points: src.points.map((p) => ({ ...p })), closed: src.closed }, appliedKey: pointsKey(next.geometry.points),
      ...(mesh ? { mesh: { rows: spec.rows, cols: spec.cols, offsets: spec.offsets.map((o) => ({ ...o })), box } } : {}),
    };
    nodes.push(next);
  });
  return { nodes, box, targets };
}

function commitEnvelope(spec, label) {
  const built = buildEnvelopeNodes(spec);
  if (!built || !built.nodes.length) { statusText.value = 'Envelope distort: select paths or shapes'; return false; }
  transact(label, (draft) => {
    for (const node of built.nodes) { const found = findShape(draft, node.id); if (found) found.siblings[found.shapeIndex] = node; }
  });
  return true;
}

export function envelopeDistortSelected(type = 'arc', amount = 0.5) {
  const ok = commitEnvelope({ type, amount }, 'Envelope distort');
  if (ok) statusText.value = `Envelope distort: ${type}`;
  return ok;
}

/** Mesh envelope: a rows x cols grid of control points whose offsets bend the artwork. */
export function envelopeMeshSelected(rows, cols, offsets, box = null) {
  const r = Math.max(1, Math.min(8, Math.round(rows))), c = Math.max(1, Math.min(8, Math.round(cols)));
  const clean = offsets.slice(0, (r + 1) * (c + 1)).map((o) => ({ dx: Number(o.dx) || 0, dy: Number(o.dy) || 0 }));
  while (clean.length < (r + 1) * (c + 1)) clean.push({ dx: 0, dy: 0 });
  const ok = commitEnvelope({ type: 'mesh', rows: r, cols: c, offsets: clean, ...(box ? { box } : {}) }, 'Envelope mesh');
  if (ok) statusText.value = 'Envelope mesh applied';
  return ok;
}

let meshCells = 3;
/** Grid size (cells per side) used by the Envelope Mesh tool for new envelopes. */
export const getMeshGrid = () => meshCells;
export function setMeshGrid(n) { meshCells = Math.max(1, Math.min(8, Math.round(Number(n)) || 3)); }

/** Restore the undistorted geometry of live-envelope shapes. */
export function releaseEnvelopeSelected() {
  const targets = getSelectedShapes().filter((shape) => shape.envelope);
  if (!targets.length) { statusText.value = 'Release envelope: select a distorted shape'; return false; }
  transact('Release envelope', (draft) => {
    for (const target of targets) {
      const found = findShape(draft, target.id);
      if (!found) continue;
      found.shape.geometry = { ...found.shape.geometry, points: found.shape.envelope.source.points.map((p) => ({ ...p })), closed: found.shape.envelope.source.closed };
      delete found.shape.envelope;
    }
  });
  return true;
}

/** Keep the distorted result and drop the live envelope data. */
export function expandEnvelopeSelected() {
  const targets = getSelectedShapes().filter((shape) => shape.envelope);
  if (!targets.length) return false;
  transact('Expand envelope', (draft) => { for (const target of targets) { const found = findShape(draft, target.id); if (found) delete found.shape.envelope; } });
  return true;
}

/** Shaper: replace rough hand-drawn paths with the clean line / ellipse / rectangle / polygon they resemble. */
export function shaperConvertSelected() {
  const replacements = [];
  for (const target of getSelectedShapes().filter((shape) => shape.kind === 'path')) {
    const closed = !!target.geometry.closed;
    const flat = flattenSpine(target.geometry.points, closed);
    const hit = recognizeShape(closed ? [...flat, flat[0]] : flat);
    if (!hit) continue;
    const style = { ...target.style };
    let made = null;
    if (hit.kind === 'line') made = createPath([hit.from, hit.to], { closed: false }, style);
    else if (hit.kind === 'ellipse') made = createEllipse({ x: hit.box.x, y: hit.box.y, width: hit.box.width, height: hit.box.height }, style);
    else if (hit.kind === 'rect') made = createRect(hit.box.x, hit.box.y, hit.box.width, hit.box.height, style);
    else if (hit.kind === 'polygon') made = createPath(hit.points, { closed: true }, style);
    if (!made) continue;
    made.id = target.id; made.name = target.name;
    replacements.push(made);
  }
  if (!replacements.length) { statusText.value = 'Shaper: nothing recognisable'; return false; }
  transact('Shaper', (draft) => {
    for (const made of replacements) { const found = findShape(draft, made.id); if (found) found.siblings[found.shapeIndex] = made; }
  });
  statusText.value = `Shaper converted ${replacements.length}`;
  return true;
}

/**
 * Art / pattern brush. Select an open path (the spine) plus an artwork shape.
 * mode 'stretch': the artwork is bent along the whole path; 'tile': repeated tiles of `tileLength`.
 * The spine is consumed; the artwork stays so it can be reused.
 */
export function brushAlongPath({ mode = 'stretch', tileLength = 60, thickness = 1 } = {}) {
  const located = selection.peek().map((id) => findShape(doc.peek(), id)).filter(Boolean);
  const spineItem = located.find((f) => f.shape.kind === 'path' && !f.shape.geometry.closed);
  const art = located.find((f) => f !== spineItem && f.shape.kind !== 'group' && shapeToPath(f.shape));
  if (!spineItem || !art) { statusText.value = 'Art brush: select an open path and an artwork shape'; return false; }
  const sp = shapeToPath(spineItem.shape);
  const poly = flattenSpine(sp.points, false);
  if (poly.length < 2) return false;
  const lookup = makeSpineLookup(poly);
  const total = polylineLength(poly);
  const outline = shapeToPath(art.shape);
  const box = shapeBounds(art.shape);
  const tiles = mode === 'tile' ? Math.max(1, Math.min(200, Math.round(total / Math.max(4, tileLength)))) : 1;
  const parts = [];
  for (let i = 0; i < tiles; i += 1) {
    const pts = bendOutline(outline.points, outline.closed, box, lookup, { t0: i / tiles, t1: (i + 1) / tiles, scaleY: thickness });
    if (pts.length < 2) continue;
    const piece = createPath(pts, { closed: outline.closed }, { ...art.shape.style });
    piece.name = mode === 'tile' ? `Brush tile ${i + 1}` : 'Art brush';
    parts.push(piece);
  }
  if (!parts.length) return false;
  const groupId = nextId('group');
  transact('Brush along path', (draft) => {
    const f = findShape(draft, spineItem.shape.id);
    if (!f) return;
    f.siblings.splice(f.shapeIndex, 1, { id: groupId, kind: 'group', name: mode === 'tile' ? 'Pattern brush' : 'Art brush', visible: true, locked: false, children: parts });
  });
  selection.value = [groupId];
  statusText.value = mode === 'tile' ? `Pattern brush: ${parts.length} tiles` : 'Art brush applied';
  return true;
}

/**
 * Bristle brush: replace the selected open path with many fine, slightly wobbling strokes in its colour.
 * Increase `dryness` for a dry-brush look with gaps.
 */
export function bristleBrushSelected({ bristles = 24, width = 24, wobble = 0.5, dryness = 0.3, seed = 7 } = {}) {
  const target = getSelectedShapes().find((shape) => shape.kind === 'path' && !shape.geometry.closed);
  if (!target) { statusText.value = 'Bristle brush: select an open path'; return false; }
  const poly = flattenSpine(target.geometry.points, false);
  const rand = mulberry32(seed);
  const strokes = generateBristles(poly, { bristles, width, wobble, dryness, seed }, rand);
  if (!strokes.length) return false;
  const color = target.style.stroke || target.style.fill || '#222222';
  const parts = strokes.map((stroke, i) => {
    const piece = createPath(stroke.points, { closed: false }, {
      fill: null, stroke: toneColor(color, stroke.tone * 0.25), strokeWidth: stroke.width, strokeLinecap: 'round', strokeLinejoin: 'round', opacity: stroke.opacity,
    });
    piece.name = `Bristle ${i + 1}`;
    return piece;
  });
  const groupId = nextId('group');
  transact('Bristle brush', (draft) => {
    const found = findShape(draft, target.id);
    if (!found) return;
    found.siblings.splice(found.shapeIndex, 1, { id: groupId, kind: 'group', name: 'Bristle brush', visible: true, locked: false, children: parts });
  });
  selection.value = [groupId];
  statusText.value = `Bristle brush: ${parts.length} strokes`;
  return true;
}

/** Active brush preset id (view state; drives the Paintbrush/Pencil options). */
export const activeBrush = stateOf('round');

/** Apply a brush preset: freehand options, current style, and any selected stroked paths. */
export function applyBrush(id, { toSelection = true } = {}) {
  const brush = brushById(id);
  if (!brush) return false;
  activeBrush.value = id;
  setDrawingOptions({ width: brush.width, taper: brush.taper, taperAmount: brush.taperAmount ?? 0.3, pressure: brush.pressure, smoothing: brush.smoothing });
  setCurrentStyle({ strokeWidth: brush.width, ...brush.style });
  if (toSelection) {
    const ids = selection.peek().filter((sid) => { const f = findShape(doc.peek(), sid); return f && f.shape.kind !== 'group' && f.shape.style?.stroke; });
    if (ids.length) transact(`Brush ${brush.name}`, (draft) => {
      for (const sid of ids) { const f = findShape(draft, sid); if (f) f.shape.style = { ...f.shape.style, strokeWidth: brush.width, ...brush.style }; }
    });
  }
  statusText.value = `Brush: ${brush.name}`;
  return true;
}

/**
 * Scatter brush: stamp copies of a shape (a selected symbol/shape) or dots along the selected path.
 * Select the path only for dots, or a path plus another shape (the stamp, the topmost) to scatter that.
 */
export function scatterAlongPath({ spacing = 24, size = 8, sizeJitter = 0.4, rotate = true, seed = 7 } = {}) {
  const located = selection.peek().map((id) => findShape(doc.peek(), id)).filter(Boolean);
  const spineItem = located.find((f) => f.shape.kind === 'path' && !f.shape.geometry.closed) || located.find((f) => f.shape.kind === 'path');
  if (!spineItem) { statusText.value = 'Scatter: select a path'; return false; }
  const stamp = located.find((f) => f !== spineItem && f.shape.kind !== 'group');
  const path = shapeToPath(spineItem.shape);
  const poly = flattenSpine(path.points, path.closed);
  if (poly.length < 2) return false;
  const samples = sampleBySpacing(poly, spacing);
  let state = seed >>> 0;
  const rand = () => { state = (state + 0x6D2B79F5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const fill = spineItem.shape.style.stroke || spineItem.shape.style.fill || '#1f2937';
  const items = [];
  for (const sample of samples) {
    const r = Math.max(0.5, (size / 2) * (1 + (rand() * 2 - 1) * sizeJitter));
    let made;
    if (stamp) {
      const b = shapeBounds(stamp.shape);
      const outline = shapeToPath(stamp.shape);
      if (!outline) continue;
      const scale = (r * 2) / Math.max(1, Math.max(b.width, b.height));
      const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
      const rad = rotate ? sample.angle : 0, cos = Math.cos(rad), sin = Math.sin(rad);
      const move = (q) => { const dx = (q.x - cx) * scale, dy = (q.y - cy) * scale; return { x: sample.x + dx * cos - dy * sin, y: sample.y + dx * sin + dy * cos }; };
      made = createPath(mapAnchorPoints(outline.points, move), { closed: outline.closed }, { ...stamp.shape.style });
      made.name = 'Scatter item';
    } else {
      made = createEllipse({ x: sample.x - r, y: sample.y - r, width: r * 2, height: r * 2 }, { fill, stroke: null, strokeWidth: 0, opacity: 1 });
      made.name = 'Scatter dot';
    }
    if (made) items.push(made);
  }
  if (!items.length) return false;
  const groupId = nextId('group');
  transact('Scatter along path', (draft) => {
    const f = findShape(draft, spineItem.shape.id);
    if (!f) return;
    f.siblings.splice(f.shapeIndex + 1, 0, { id: groupId, kind: 'group', name: 'Scatter', visible: true, locked: false, children: items });
  });
  selection.value = [groupId];
  statusText.value = `Scattered ${items.length} items`;
  return true;
}

/** Split the selection's bounds into a grid of rectangles (Object > Path > Split into Grid). */
export function splitIntoGrid({ rows = 2, cols = 2, rowGutter = 0, colGutter = 0 } = {}) {
  const shapes = getSelectedShapes();
  if (!shapes.length) { statusText.value = 'Split into Grid: select an object'; return false; }
  const r = Math.max(1, Math.min(50, Math.round(rows))), c = Math.max(1, Math.min(50, Math.round(cols)));
  const box = boundsOf(shapes);
  const gw = Math.max(0, Number(colGutter) || 0), gh = Math.max(0, Number(rowGutter) || 0);
  const cellW = (box.width - gw * (c - 1)) / c, cellH = (box.height - gh * (r - 1)) / r;
  if (!(cellW > 0.5 && cellH > 0.5)) { statusText.value = 'Split into Grid: gutters are too large'; return false; }
  const source = shapes[0];
  const style = { ...source.style };
  const cells = [];
  for (let row = 0; row < r; row += 1) for (let col = 0; col < c; col += 1) {
    const cell = createRect(box.x + col * (cellW + gw), box.y + row * (cellH + gh), cellW, cellH, { ...style });
    cell.name = `Grid ${row + 1}-${col + 1}`;
    cells.push(cell);
  }
  const groupId = nextId('group');
  const ids = shapes.map((shape) => shape.id);
  transact('Split into grid', (draft) => {
    const first = findShape(draft, ids[0]);
    if (!first) return;
    const list = first.siblings, at = first.shapeIndex;
    for (const id of ids) { const f = findShape(draft, id); if (f) { const i = f.siblings.indexOf(f.shape); if (i >= 0) f.siblings.splice(i, 1); } }
    list.splice(Math.min(at, list.length), 0, { id: groupId, kind: 'group', name: 'Grid', visible: true, locked: false, children: cells });
  });
  selection.value = [groupId];
  statusText.value = `Split into ${cells.length} cells`;
  return true;
}

const EFFECT_KEYS = ['shadow', 'glow'];

/**
 * Expand Appearance: turn live appearance into plain objects. A stroke becomes an outlined shape next to the fill,
 * and drop shadow / glow become separate blurred copies behind the artwork.
 */
export function expandAppearanceSelected() {
  const expandLeaf = (leaf) => {
    if (leaf.kind === 'group' || leaf.kind === 'text') return null;
    const s = leaf.style || {};
    const pieces = [];
    const base = shapeToPath(leaf);
    if (s.glow?.radius > 0 && base) {
      const glow = createPath(base.points, { closed: base.closed }, { fill: s.glow.color || '#ffffff', stroke: null, strokeWidth: 0, opacity: s.glow.opacity ?? 0.8, blur: s.glow.radius / 1.5 });
      glow.name = `${leaf.name || 'Shape'} glow`; pieces.push(glow);
    }
    if (s.shadow && (s.shadow.dx || s.shadow.dy || s.shadow.blur) && base) {
      const shadow = createPath(base.points, { closed: base.closed }, { fill: s.shadow.color || '#000000', stroke: null, strokeWidth: 0, opacity: s.shadow.opacity ?? 0.5, blur: (s.shadow.blur || 0) / 2 });
      translateShape(shadow, s.shadow.dx || 0, s.shadow.dy || 0);
      shadow.name = `${leaf.name || 'Shape'} shadow`; pieces.push(shadow);
    }
    const main = structuredClone(leaf);
    main.id = leaf.id;
    for (const key of EFFECT_KEYS) delete main.style[key];
    const hasStroke = s.stroke && s.strokeWidth > 0;
    const hasFill = s.fill || s.fillGradient || s.fillPattern || s.fillImage;
    if (hasStroke && hasFill && base) {
      const fillOnly = createPath(base.points, { closed: base.closed }, { ...main.style, stroke: null, strokeWidth: 0 });
      fillOnly.id = leaf.id; fillOnly.name = `${leaf.name || 'Shape'} fill`;
      const asPath = createPath(base.points, { closed: base.closed }, { ...main.style, fill: null });
      if (leaf.geometry?.widths) asPath.geometry.widths = leaf.geometry.widths;
      const outlined = outlineStroke(asPath);
      pieces.push(fillOnly);
      if (outlined) pieces.push(outlined);
    } else pieces.push(main);
    return pieces.length === 1 && pieces[0] === main && !EFFECT_KEYS.some((key) => s[key]) ? null : pieces;
  };
  let changed = 0;
  const wrap = (node, pieces) => (pieces.length === 1 ? pieces[0] : { id: nextId('group'), kind: 'group', name: `${node.name || 'Shape'} (expanded)`, visible: true, locked: false, children: pieces });
  const expandChildren = (list) => {
    for (let i = 0; i < list.length; i += 1) {
      const node = list[i];
      if (node.kind === 'group') { expandChildren(node.children); continue; }
      const pieces = expandLeaf(node);
      if (pieces) { list[i] = wrap(node, pieces); changed += 1; }
    }
  };
  const ids = [...selection.peek()];
  transact('Expand appearance', (draft) => {
    for (const id of ids) {
      const found = findShape(draft, id);
      if (!found) continue;
      if (found.shape.kind === 'group') { expandChildren(found.shape.children); continue; }
      const pieces = expandLeaf(found.shape);
      if (pieces) { found.siblings[found.shapeIndex] = wrap(found.shape, pieces); changed += 1; }
    }
  });
  if (!changed) { statusText.value = 'Expand Appearance: nothing to expand'; return false; }
  statusText.value = `Expanded appearance of ${changed} object${changed === 1 ? '' : 's'}`;
  return true;
}

/** Convert the selected stroked paths into filled shapes (Object > Outline Stroke). */
export function outlineSelectedStrokes() {
  const ids = selection.peek();
  const made = [];
  transact('Outline stroke', (draft) => {
    for (const id of ids) {
      const found = findShape(draft, id);
      if (!found || found.shape.kind !== 'path') continue;
      const filled = outlineStroke(found.shape);
      if (!filled) continue;
      found.siblings.splice(found.shapeIndex, 1, filled);
      made.push(filled.id);
    }
  });
  if (!made.length) { statusText.value = 'Outline Stroke: select a path with a stroke'; return false; }
  selection.value = made;
  statusText.value = 'Stroke converted to a filled shape';
  return true;
}

const shade = (hex, factor) => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#000000';
  const n = parseInt(m[1], 16);
  const part = (shift) => Math.round(((n >> shift) & 255) * factor).toString(16).padStart(2, '0');
  return `#${part(16)}${part(8)}${part(0)}`;
};

/** Add a shadow crescent inside each selected filled shape (offset toward the lower right by default). */
export function shadeSelected({ dx = 0, dy = 0, amount = 0.25, layerId = null, mode = 'shade', feather = 0 } = {}) {
  const shapes = getSelectedShapes().filter((shape) => shape.kind !== 'group' && shape.kind !== 'text');
  if (!shapes.length) { statusText.value = 'Shade: select a filled shape'; return false; }
  const added = [];
  transact('Add shading', (draft) => {
    for (const shape of shapes) {
      const found = findShape(draft, shape.id);
      if (!found) continue;
      const box = shapeBounds(found.shape);
      // Highlights sit on the side opposite to where shade would fall.
      const flip = mode === 'highlight' ? -1 : 1;
      const offX = flip * (dx || -box.width * 0.18), offY = flip * (dy || -box.height * 0.1);
      const rings = shadeRings(found.shape, offX, offY);
      if (!rings) continue;
      const style = {
        fill: mode === 'highlight' ? toneColor(found.shape.style.fill, Math.min(1, amount * 3)) : shade(found.shape.style.fill, 1 - amount),
        stroke: null, strokeWidth: 0,
        ...(feather > 0 ? { blur: feather } : {}),
        ...(feather > 0 ? { blendMode: mode === 'highlight' ? 'screen' : 'multiply' } : {}),
      };
      const parts = ringComponents(rings).map((part) => (part.length === 1
        ? createPath(part[0], { closed: true }, style)
        : createCompound(part.map((points) => ({ points, closed: true })), style)));
      parts.forEach((part) => { part.name = `${found.shape.name || 'Shape'} ${mode === 'highlight' ? 'highlight' : 'shade'}`; });
      const shadeLayer = layerId && draft.layers.find((layer) => layer.id === layerId);
      if (shadeLayer) shadeLayer.shapes.push(...parts);
      else found.siblings.splice(found.shapeIndex + 1, 0, ...parts);
      added.push(...parts.map((part) => part.id));
    }
  });
  if (!added.length) { statusText.value = 'Shade: nothing to shade'; return false; }
  selection.value = added;
  statusText.value = 'Shading added';
  return true;
}

/** Draw Inside: new shapes are clipped to the target object until the mode is turned off. */
export const drawInsideTarget = stateOf(null);

export function toggleDrawInside() {
  if (drawInsideTarget.peek()) {
    drawInsideTarget.value = null;
    statusText.value = 'Draw Inside off';
    return false;
  }
  const ids = selection.peek();
  const found = ids.length === 1 ? findShape(doc.peek(), ids[0]) : null;
  if (!found || !['path', 'rect', 'ellipse', 'compound'].includes(found.shape.kind) && found.shape.clip !== true) {
    statusText.value = 'Draw Inside: select one shape or clipping group first';
    return false;
  }
  drawInsideTarget.value = ids[0];
  statusText.value = 'Draw Inside on — new shapes are clipped to the selected object';
  return true;
}

function addShapeInside(shape) {
  const targetId = drawInsideTarget.peek();
  const found = findShape(doc.peek(), targetId);
  if (!found) { drawInsideTarget.value = null; return false; }
  let groupId = targetId;
  transact(`Draw inside`, (draft) => {
    const target = findShape(draft, targetId);
    if (target.shape.kind === 'group' && target.shape.clip === true) {
      target.shape.children.splice(target.shape.children.length - 1, 0, shape);
      return;
    }
    const mask = structuredClone(target.shape);
    mask.id = nextId(mask.kind);
    mask.name = `${target.shape.name || 'Shape'} mask`;
    mask.style = { ...mask.style, fill: null, fillGradient: null, stroke: null, strokeWidth: 0 };
    groupId = nextId('group');
    target.siblings.splice(target.shapeIndex, 1, {
      id: groupId, kind: 'group', name: 'Draw inside', visible: true, locked: false, clip: true, children: [target.shape, shape, mask],
    });
  });
  drawInsideTarget.value = groupId;
  selection.value = [shape.id];
  statusText.value = `${shape.name} drawn inside`;
  return true;
}

/* ------------------------------------------------------------------ */
/* Fur                                                                  */
/* ------------------------------------------------------------------ */

export const furOptions = snapshotState({ count: 400, length: 24, width: 1.6, angle: 90, spread: 18, curl: 0.35, flow: 'uniform', seed: 1, tone: 0.35 });

export function setFurOptions(patch) {
  furOptions.value = { ...furOptions.peek(), ...patch };
}

/** Fill each selected shape with tapered hair strokes, clipped to its outline. */
export function addFurToSelected(patch = null) {
  if (patch) setFurOptions(patch);
  const o = furOptions.peek();
  const targets = getSelectedShapes().filter((shape) => ['path', 'rect', 'ellipse', 'compound'].includes(shape.kind));
  if (!targets.length) { statusText.value = 'Add fur: select a filled shape'; return false; }
  const made = [];
  transact('Add fur', (draft) => {
    targets.forEach((target, n) => {
      const found = findShape(draft, target.id);
      if (!found) return;
      const base = found.shape.style.fill || '#cccccc';
      const rings = shapeToRings(found.shape);
      if (!rings.ok) return;
      const hairs = generateHairs(rings.rings, { ...o, seed: o.seed + n });
      if (!hairs.length) return;
      const children = hairs.map((hair) => {
        const pts = autoSmooth(hair.points, false);
        const path = createPath(pts, { closed: false }, {
          fill: null, stroke: toneColor(base, hair.tone * o.tone), strokeWidth: hair.width, strokeLinecap: 'round', strokeLinejoin: 'round',
        });
        const widths = widthStopsFor({ samples: hair.points, base: hair.width, taper: 'end', taperAmount: 0.9 });
        if (widths) path.geometry.widths = widths;
        path.name = 'Hair';
        return path;
      });
      const mask = structuredClone(found.shape);
      mask.id = nextId(mask.kind);
      mask.name = `${found.shape.name || 'Shape'} mask`;
      mask.style = { ...mask.style, fill: null, fillGradient: null, stroke: null, strokeWidth: 0 };
      const groupId = nextId('group');
      found.siblings.splice(found.shapeIndex + 1, 0, {
        id: groupId, kind: 'group', name: 'Fur', visible: true, locked: false, clip: true, children: [...children, mask],
      });
      made.push(groupId);
    });
  });
  if (!made.length) { statusText.value = 'Add fur: nothing to cover'; return false; }
  selection.value = made;
  statusText.value = 'Fur added';
  return true;
}

/** Roughen: jitter the outline of each selected shape (fuzzy edges). */
export function roughenSelected({ size = 3, spacing = 8, smooth = true, seed = 1 } = {}) {
  const targets = getSelectedShapes().filter((shape) => ['path', 'rect', 'ellipse'].includes(shape.kind) && shapeToPath(shape));
  if (!targets.length) { statusText.value = 'Roughen: select a path or basic shape'; return false; }
  let changed = 0;
  transact('Roughen', (draft) => {
    targets.forEach((target, n) => {
      const found = findShape(draft, target.id);
      const outline = found && shapeToPath(found.shape);
      if (!outline) return;
      const rough = roughenPoints(outline.points, outline.closed, { size, spacing, seed: seed + n });
      if (!rough) return;
      const points = smooth ? autoSmooth(rough, outline.closed) : rough;
      found.shape.kind = 'path';
      found.shape.geometry = { closed: outline.closed, points: normalizePathPoints(points) };
      changed += 1;
    });
  });
  statusText.value = changed ? 'Roughened' : 'Roughen: nothing changed';
  return changed > 0;
}

/** Blend: N interpolated shapes between two selected closed shapes, grouped with them. */
export function makeBlend(steps = 5) {
  const count = Math.max(1, Math.min(100, Math.round(Number(steps)) || 1));
  const allLocated = selection.peek().map((id) => findShape(doc.peek(), id));
  const isClosedShape = (item) => item && ['path', 'rect', 'ellipse'].includes(item.shape.kind) && shapeToPath(item.shape)?.closed;
  // A third, open path selected alongside the two shapes is the spine to blend along.
  const spineItem = allLocated.length === 3 ? allLocated.find((item) => item?.shape.kind === 'path' && !item.shape.geometry.closed) : null;
  const located = spineItem ? allLocated.filter((item) => item !== spineItem) : allLocated;
  const ok = located.length === 2 && located.every(isClosedShape);
  if (!ok) { statusText.value = 'Blend: select exactly two closed shapes (plus an optional open path as spine)'; return false; }
  if (located[0].siblings !== located[1].siblings) { statusText.value = 'Blend: both shapes must share the same parent'; return false; }
  const [first, second] = [...located].sort((a, b) => a.shapeIndex - b.shapeIndex);
  const a = shapeToPath(first.shape), b = shapeToPath(second.shape);
  let rings = blendOutlines(a.points, b.points, count);
  const centroid = (pts) => ({ x: pts.reduce((m, p) => m + p.x, 0) / pts.length, y: pts.reduce((m, p) => m + p.y, 0) / pts.length });
  let endShift = null;
  if (spineItem) {
    const sp = shapeToPath(spineItem.shape);
    const spine = sampleSpine(flattenSpine(sp.points, false), count + 2);
    const ca = centroid(flattenSpine(a.points, true)), cb = centroid(flattenSpine(b.points, true));
    rings = rings.map((ring, i) => {
      const c = centroid(ring), at = spine[i + 1];
      return ring.map((p) => ({ x: p.x - c.x + at.x, y: p.y - c.y + at.y }));
    });
    endShift = [{ x: spine[0].x - ca.x, y: spine[0].y - ca.y }, { x: spine.at(-1).x - cb.x, y: spine.at(-1).y - cb.y }];
  }
  const sa = first.shape.style, sb = second.shape.style;
  const mid = (x, y, t) => (Number.isFinite(x) && Number.isFinite(y) ? x + (y - x) * t : (t < 0.5 ? x : y));
  const groupId = nextId('group');
  transact('Make blend', (draft) => {
    const fa = findShape(draft, first.shape.id), fb = findShape(draft, second.shape.id);
    if (!fa || !fb) return;
    const list = fa.siblings;
    const made = rings.map((ring, i) => {
      const t = (i + 1) / (count + 1);
      const shape = createPath(ring, { closed: true }, {
        ...sa,
        fill: sa.fillGradient || sb.fillGradient ? (t < 0.5 ? sa.fill : sb.fill) : (sa.fill && sb.fill ? lerpHex(sa.fill, sb.fill, t) : (t < 0.5 ? sa.fill : sb.fill)),
        fillGradient: null,
        stroke: sa.stroke && sb.stroke ? lerpHex(sa.stroke, sb.stroke, t) : (t < 0.5 ? sa.stroke : sb.stroke),
        strokeWidth: mid(sa.strokeWidth, sb.strokeWidth, t),
        opacity: mid(sa.opacity ?? 1, sb.opacity ?? 1, t),
      });
      shape.name = `Blend step ${i + 1}`;
      return shape;
    });
    if (endShift) { translateShape(fa.shape, endShift[0].x, endShift[0].y); translateShape(fb.shape, endShift[1].x, endShift[1].y); }
    const members = [fa.shape, ...made, fb.shape];
    for (const item of [fa, fb]) { const at = list.indexOf(item.shape); if (at >= 0) list.splice(at, 1); }
    const insertAt = Math.min(Math.max(0, first.shapeIndex), list.length);
    if (spineItem) { const fs = findShape(draft, spineItem.shape.id); if (fs) { const at = fs.siblings.indexOf(fs.shape); if (at >= 0) fs.siblings.splice(at, 1); } }
    list.splice(Math.min(insertAt, list.length), 0, { id: groupId, kind: 'group', name: spineItem ? 'Blend (spine)' : 'Blend', visible: true, locked: false, children: members });
  });
  selection.value = [groupId];
  statusText.value = `Blend made with ${count} steps`;
  return true;
}

/** A group produced by Make Blend: first shape, "Blend step N" shapes, last shape. */
export const isBlendGroup = (shape) => shape?.kind === 'group' && /^Blend/.test(shape.name || '') && (shape.children || []).some((child) => /^Blend step /.test(child.name || ''));

/** Release Blend: drop the generated steps and leave the two original shapes in place. */
export function releaseBlendSelected() {
  const groups = getSelectedShapes().filter(isBlendGroup);
  if (!groups.length) { statusText.value = 'Release Blend: select a blend'; return false; }
  const released = [];
  transact('Release blend', (draft) => {
    for (const group of groups) {
      const found = findShape(draft, group.id);
      if (!found) continue;
      const keep = found.shape.children.filter((child) => !/^Blend step /.test(child.name || ''));
      found.siblings.splice(found.shapeIndex, 1, ...keep);
      released.push(...keep.map((child) => child.id));
    }
  });
  selection.value = released;
  statusText.value = 'Blend released';
  return true;
}

/** Move the selection by an exact offset (Transform ▸ Move…). */
export function moveSelectedBy(dx, dy) {
  return nudgeSelected(dx, dy);
}

/**
 * Gradient shade: a multiply-blended copy of each selected shape filled with a
 * transparent-to-dark linear gradient. Gives broad volume (a lit side and a
 * shadow side) in one step; works on concave shapes where crescents look blotchy.
 */
export function gradientShadeSelected({ angle = 0, amount = 0.45, mode = 'shade' } = {}) {
  const targets = getSelectedShapes().filter((shape) => ['path', 'rect', 'ellipse', 'compound'].includes(shape.kind));
  if (!targets.length) { statusText.value = 'Gradient shade: select a shape'; return false; }
  const made = [];
  transact('Gradient shade', (draft) => {
    for (const target of targets) {
      const found = findShape(draft, target.id);
      if (!found) continue;
      const base = found.shape.style.fill || '#808080';
      const dark = mode === 'highlight' ? toneColor(base, Math.min(1, amount * 1.4)) : shade(base, 1 - amount);
      const copy = structuredClone(found.shape);
      copy.id = nextId(copy.kind);
      copy.name = `${found.shape.name || 'Shape'} gradient ${mode}`;
      copy.style = {
        ...copy.style, fill: dark, stroke: null, strokeWidth: 0, blur: 0,
        blendMode: mode === 'highlight' ? 'screen' : 'multiply',
        fillGradient: { type: 'linear', angle, stops: [{ offset: 0, color: dark, opacity: 0 }, { offset: 1, color: dark, opacity: 1 }] },
      };
      found.siblings.splice(found.shapeIndex + 1, 0, copy);
      made.push(copy.id);
    }
  });
  if (made.length) { selection.value = made; statusText.value = 'Gradient shade added'; }
  return made.length > 0;
}

/* ------------------------------------------------------------------ */
/* Place image (embedded raster fill)                                   */
/* ------------------------------------------------------------------ */

/**
 * Place an embedded raster. With a shape selected (and `intoSelection`) the image
 * becomes that shape's fill, so any outline acts as a crop mask; otherwise a new
 * rectangle sized to the picture is added, centred in the first artboard.
 * `image` is `{ href: 'data:image/...;base64,...', width, height, name }`.
 */
export function placeImage(image, { intoSelection = false, at = null } = {}) {
  if (!image?.href || !(image.width > 0) || !(image.height > 0)) { statusText.value = 'Place: invalid image'; return false; }
  const fillImage = { href: image.href, width: image.width, height: image.height, fit: 'cover' };
  const targets = intoSelection ? getSelectedShapes().filter((shape) => ['path', 'rect', 'ellipse', 'compound'].includes(shape.kind)) : [];
  if (targets.length) {
    transact('Place image into shape', (draft) => {
      for (const target of targets) {
        const found = findShape(draft, target.id);
        if (found) found.shape.style = { ...found.shape.style, fillImage, fillGradient: null, fill: found.shape.style.fill || '#ffffff' };
      }
    });
    statusText.value = 'Image placed into the selected shape';
    return true;
  }
  const board = doc.peek().artboards?.[0] || { x: 0, y: 0, width: doc.peek().width, height: doc.peek().height };
  const scale = Math.min(1, (board.width * 0.8) / image.width, (board.height * 0.8) / image.height);
  const width = Math.round(image.width * scale), height = Math.round(image.height * scale);
  const cx = at?.x ?? board.x + board.width / 2, cy = at?.y ?? board.y + board.height / 2;
  const rect = createRect(Math.round(cx - width / 2), Math.round(cy - height / 2), width, height, { fill: '#ffffff', stroke: null, strokeWidth: 0, fillImage });
  rect.name = image.name || 'Image';
  addShape(rect);
  statusText.value = `Placed ${rect.name}`;
  return true;
}

/** Set how the image fills its shape: cover (crop), contain (letterbox) or stretch. */
export function setImageFit(fit) {
  if (!['cover', 'contain', 'stretch'].includes(fit)) return false;
  const ids = selection.peek().filter((id) => findShape(doc.peek(), id)?.shape.style?.fillImage);
  if (!ids.length) { statusText.value = 'Image fit: select an image'; return false; }
  transact('Image fit', (draft) => {
    for (const id of ids) { const found = findShape(draft, id); if (found) found.shape.style = { ...found.shape.style, fillImage: { ...found.shape.style.fillImage, fit } }; }
  });
  return true;
}

/** Apply (or with null remove) a procedural pattern fill on the selection. */
export function setPatternFill(spec) {
  const ids = selection.peek().filter((id) => { const f = findShape(doc.peek(), id); return f && f.shape.kind !== 'group'; });
  if (!ids.length) { statusText.value = 'Pattern: select a shape'; return false; }
  const value = spec ? normalizePattern(spec) : null;
  transact(value ? 'Pattern fill' : 'Remove pattern', (draft) => {
    for (const id of ids) {
      const found = findShape(draft, id);
      if (!found) continue;
      const style = { ...found.shape.style };
      if (value) { style.fillPattern = value; delete style.fillImage; } else delete style.fillPattern;
      found.shape.style = style;
    }
  });
  return true;
}

/**
 * Make Pattern: turn the selected artwork into a tile and fill every other
 * (or a new rectangle beside the art) with it. The artwork's bounds define the tile.
 */
export function makePatternFromSelection({ padding = 0, apply = 'new' } = {}) {
  const nodes = selectedNodes();
  if (!nodes.length) { statusText.value = 'Make Pattern: select artwork first'; return false; }
  const box = boundsOf(nodes);
  if (!box || box.width < 1 || box.height < 1) return false;
  const pad = Math.max(0, Number(padding) || 0);
  const strip = (node) => {
    if (node.style?.fillPattern?.type === 'tile') { node.style = { ...node.style }; delete node.style.fillPattern; }
    node.children?.forEach(strip);
    return node;
  };
  const shapes = nodes.map((node) => {
    const copy = strip(reId(structuredClone(node)));
    translateShape(copy, -box.x + pad, -box.y + pad);
    copy.visible = true; copy.locked = false;
    return copy;
  });
  const tile = { type: 'tile', width: Math.round((box.width + pad * 2) * 100) / 100, height: Math.round((box.height + pad * 2) * 100) / 100, shapes, angle: 0 };
  const ids = selection.peek();
  if (apply === 'new') {
    const rect = createRect(box.x + box.width + 40, box.y, box.width * 3, box.height * 3, { ...DEFAULT_STYLE, stroke: '#1f2937', strokeWidth: 1, fill: '#ffffff' });
    rect.style.fillPattern = tile;
    rect.name = 'Pattern swatch';
    transact('Make pattern', (draft) => {
      const found = findShape(draft, ids[0]);
      (found?.siblings || draft.layers[0].shapes).push(rect);
    });
    select([rect.id]);
  } else {
    transact('Make pattern', (draft) => {
      for (const id of ids) {
        const found = findShape(draft, id);
        if (found && found.shape.kind !== 'group') found.shape.style = { ...found.shape.style, fillPattern: tile };
      }
    });
  }
  statusText.value = 'Pattern created';
  return true;
}

/* ------------------------------------------------------------------ */
/* Rulers and guides                                                    */
/* ------------------------------------------------------------------ */

/** View state (not part of the artwork). */
export const showRulers = stateOf(false);
export const showGuides = stateOf(true);
export const lockGuides = stateOf(false);
/** Guide being dragged out of a ruler or moved: `{ id|null, axis, position, remove? }`. */
export const guidePreview = stateOf(null);

export const documentGuides = () => doc.peek().guides ?? [];

/* Ruler origin: a user-set world point, or the active artboard's corner (per-artboard rulers). */
let rulerOriginPoint = { x: 0, y: 0 };
let rulerPerArtboard = false;
export function setRulerOrigin(x, y) { rulerOriginPoint = { x: Number(x) || 0, y: Number(y) || 0 }; rulerPerArtboard = false; statusText.value = 'Ruler origin set'; }
export function resetRulerOrigin() { rulerOriginPoint = { x: 0, y: 0 }; statusText.value = 'Ruler origin reset'; }
export function toggleArtboardRulers() { rulerPerArtboard = !rulerPerArtboard; statusText.value = rulerPerArtboard ? 'Rulers relative to active artboard' : 'Rulers use global origin'; return rulerPerArtboard; }
export function getRulerOrigin() {
  if (!rulerPerArtboard) return { ...rulerOriginPoint };
  const boards = artboardsOf(doc.peek());
  const board = boards[Math.min(activeArtboard.peek(), boards.length - 1)] || { x: 0, y: 0 };
  return { x: board.x, y: board.y };
}
export function isArtboardRulers() { return rulerPerArtboard; }
/** Document colour mode: 'cmyk' turns on soft proof and out-of-gamut warnings (colours stay stored as RGB). */
export const colorMode = stateOf('rgb');
export function toggleColorMode() {
  colorMode.value = colorMode.peek() === 'cmyk' ? 'rgb' : 'cmyk';
  statusText.value = colorMode.peek() === 'cmyk' ? 'CMYK mode: soft proof on, ⚠ marks out-of-gamut colours' : 'RGB mode';
  return colorMode.peek();
}
export function toggleRulers() { showRulers.value = !showRulers.peek(); statusText.value = showRulers.peek() ? 'Rulers shown' : 'Rulers hidden'; }
export function toggleGuides() { showGuides.value = !showGuides.peek(); statusText.value = showGuides.peek() ? 'Guides shown' : 'Guides hidden'; }
export function toggleLockGuides() { lockGuides.value = !lockGuides.peek(); statusText.value = lockGuides.peek() ? 'Guides locked' : 'Guides unlocked'; }

export function addGuide(axis, position) {
  if (!['x', 'y'].includes(axis) || !Number.isFinite(position)) return null;
  const id = nextId('guide');
  transact('Add guide', (draft) => { draft.guides = [...(draft.guides ?? []), { id, axis, position: Math.round(position * 100) / 100 }]; });
  showGuides.value = true;
  return id;
}

export function moveGuide(id, position) {
  if (!Number.isFinite(position) || !documentGuides().some((g) => g.id === id)) return false;
  transact('Move guide', (draft) => { const g = (draft.guides ?? []).find((item) => item.id === id); if (g) g.position = Math.round(position * 100) / 100; });
  return true;
}

export function removeGuide(id) {
  if (!documentGuides().some((g) => g.id === id)) return false;
  transact('Delete guide', (draft) => { draft.guides = (draft.guides ?? []).filter((g) => g.id !== id); });
  return true;
}

export function clearGuides() {
  if (!documentGuides().length) return false;
  transact('Clear guides', (draft) => { draft.guides = []; });
  return true;
}

/** Make a guide from each selected object's edges (Object > Guides > Make Guides, simplified). */
export function guidesFromSelection() {
  const shapes = getSelectedShapes();
  if (!shapes.length) return false;
  const boxes = shapes.map(shapeBounds);
  const x1 = Math.min(...boxes.map((b) => b.x)), y1 = Math.min(...boxes.map((b) => b.y));
  const x2 = Math.max(...boxes.map((b) => b.x + b.width)), y2 = Math.max(...boxes.map((b) => b.y + b.height));
  transact('Make guides', (draft) => {
    draft.guides = [...(draft.guides ?? []),
      ...[['x', x1], ['x', x2], ['y', y1], ['y', y2]].map(([axis, position]) => ({ id: nextId('guide'), axis, position: Math.round(position * 100) / 100 }))];
  });
  showGuides.value = true;
  return true;
}

/* ------------------------------------------------------------------ */
/* Graphic styles and symbols (document-independent libraries)          */
/* ------------------------------------------------------------------ */

const APPEARANCE_KEYS = ['fill', 'fillGradient', 'fillImage', 'stroke', 'strokeWidth', 'strokeLinecap', 'strokeLinejoin', 'strokeMiterLimit', 'strokeDasharray', 'strokeAlign', 'opacity', 'blendMode', 'blur', 'shadow'];

/** Named appearances: `{ id, name, style }`. Persisted by the UI layer. */
export const graphicStyles = snapshotState(/** @type {{id:string,name:string,style:object}[]} */ ([]));
export function setGraphicStyles(list) { graphicStyles.value = Array.isArray(list) ? list.filter((item) => item && item.id && item.name && item.style) : []; }

export function addGraphicStyleFromSelection(name = '') {
  const [first] = getSelectedShapes();
  if (!first) { statusText.value = 'Graphic style: select an object first'; return null; }
  const style = {};
  for (const key of APPEARANCE_KEYS) if (first.style?.[key] !== undefined) style[key] = structuredClone(first.style[key]);
  const entry = { id: nextId('gstyle'), name: name.trim() || `Style ${graphicStyles.peek().length + 1}`, style };
  graphicStyles.value = [...graphicStyles.peek(), entry];
  statusText.value = `Saved graphic style "${entry.name}"`;
  return entry.id;
}

export function applyGraphicStyle(id) {
  const entry = graphicStyles.peek().find((item) => item.id === id);
  if (!entry) return false;
  if (!selection.peek().length) { setCurrentStyle(entry.style); statusText.value = `Current style: ${entry.name}`; return true; }
  // Keys the style does not mention are reset, so applying a style replaces the appearance.
  const patch = {};
  for (const key of APPEARANCE_KEYS) patch[key] = entry.style[key] === undefined ? (key === 'opacity' ? 1 : key === 'blendMode' ? 'normal' : key === 'strokeWidth' ? 0 : key === 'blur' ? 0 : null) : structuredClone(entry.style[key]);
  patchSelectedStyle(patch);
  statusText.value = `Applied "${entry.name}"`;
  return true;
}

/* Text styles: character (font, size, weight, tracking, decoration) + paragraph (alignment) + colour. */
const TEXT_STYLE_KEYS = ['fontFamily', 'fontSize', 'fontWeight', 'letterSpacing', 'anchor', 'fontStyle', 'textDecoration'];
export const textStyles = snapshotState(/** @type {{id:string,name:string,geometry:object,fill:string|null}[]} */ ([]));
export function setTextStyles(list) { textStyles.value = Array.isArray(list) ? list.filter((item) => item && item.id && item.name && item.geometry) : []; }
const textStyleFrom = (shape) => {
  const geometry = {};
  for (const key of TEXT_STYLE_KEYS) if (shape.geometry[key] !== undefined) geometry[key] = shape.geometry[key];
  return { geometry, fill: shape.style?.fill ?? null };
};
const firstText = () => {
  const visit = (node) => (node.kind === 'text' ? node : node.kind === 'group' ? (node.children || []).map(visit).find(Boolean) : null);
  return selectedNodes().map(visit).find(Boolean) || null;
};
export function addTextStyleFromSelection(name = '') {
  const text = firstText();
  if (!text) { statusText.value = 'Text style: select a text object first'; return null; }
  const entry = { id: nextId('tstyle'), name: name.trim() || `Text style ${textStyles.peek().length + 1}`, ...textStyleFrom(text) };
  textStyles.value = [...textStyles.peek(), entry];
  statusText.value = `Saved text style "${entry.name}"`;
  return entry.id;
}
export function applyTextStyle(id) {
  const entry = textStyles.peek().find((item) => item.id === id);
  const ids = selection.peek();
  if (!entry || !ids.length) return false;
  let changed = 0;
  transact(`Apply text style "${entry.name}"`, (draft) => {
    const apply = (node) => {
      if (node.kind === 'group') { node.children.forEach(apply); return; }
      if (node.kind !== 'text') return;
      Object.assign(node.geometry, structuredClone(entry.geometry));
      delete node.geometry.measuredWidth;
      if (entry.fill) node.style = { ...node.style, fill: entry.fill };
      changed++;
    };
    for (const sid of ids) { const found = findShape(draft, sid); if (found) apply(found.shape); }
  });
  statusText.value = changed ? `Applied text style "${entry.name}"` : 'Text style: select text objects';
  return changed > 0;
}
export function redefineTextStyle(id) {
  const text = firstText();
  if (!text) return false;
  textStyles.value = textStyles.peek().map((item) => (item.id === id ? { ...item, ...textStyleFrom(text) } : item));
  return true;
}
export function removeTextStyle(id) { textStyles.value = textStyles.peek().filter((item) => item.id !== id); }

export function removeGraphicStyle(id) { graphicStyles.value = graphicStyles.peek().filter((item) => item.id !== id); }
export function renameGraphicStyle(id, name) { graphicStyles.value = graphicStyles.peek().map((item) => (item.id === id && name.trim() ? { ...item, name: name.trim() } : item)); }

/** Reusable art: `{ id, name, node }` where node is a shape or group. */
export const symbols = snapshotState(/** @type {{id:string,name:string,node:object}[]} */ ([]));
export function setSymbols(list) { symbols.value = Array.isArray(list) ? list.filter((item) => item && item.id && item.name && item.node) : []; }

const reId = (node) => {
  node.id = nextId(node.kind);
  if (node.children) node.children.forEach(reId);
  return node;
};
const centerOf = (node) => { const b = shapeBounds(node); return { x: b.x + b.width / 2, y: b.y + b.height / 2, box: b }; };

export function makeSymbol(name = '') {
  const shapes = getSelectedShapes();
  if (!shapes.length) { statusText.value = 'Symbol: select artwork first'; return null; }
  const node = shapes.length === 1 ? structuredClone(shapes[0]) : { id: 'tmp', kind: 'group', name: 'Symbol', visible: true, locked: false, children: shapes.map((shape) => structuredClone(shape)) };
  const entry = { id: nextId('symbol'), name: name.trim() || shapes[0].name || `Symbol ${symbols.peek().length + 1}`, node };
  symbols.value = [...symbols.peek(), entry];
  statusText.value = `Symbol "${entry.name}" defined`;
  return entry.id;
}

/** Place an instance (a group tagged with its symbol) centred at `at` or the view centre. */
export function placeSymbol(id, at = null) {
  const entry = symbols.peek().find((item) => item.id === id);
  if (!entry) return null;
  const copy = reId(structuredClone(entry.node));
  const group = copy.kind === 'group' ? copy : { id: nextId('group'), kind: 'group', name: entry.name, visible: true, locked: false, children: [copy] };
  group.name = entry.name;
  group.symbolId = id;
  const board = doc.peek().artboards?.[0] || { x: 0, y: 0, width: doc.peek().width, height: doc.peek().height };
  const c = centerOf(group);
  const target = at || { x: board.x + board.width / 2, y: board.y + board.height / 2 };
  const moved = translateShape(group, target.x - c.x, target.y - c.y);
  addShape(moved);
  return moved.id;
}

/** Replace the artwork of every instance with the current selection (Redefine Symbol). */
export function redefineSymbol(id) {
  const entry = symbols.peek().find((item) => item.id === id);
  const shapes = getSelectedShapes();
  if (!entry || !shapes.length) { statusText.value = 'Redefine: select the new artwork'; return false; }
  const node = shapes.length === 1 ? structuredClone(shapes[0]) : { id: 'tmp', kind: 'group', name: 'Symbol', visible: true, locked: false, children: shapes.map((shape) => structuredClone(shape)) };
  symbols.value = symbols.peek().map((item) => (item.id === id ? { ...item, node } : item));
  let count = 0;
  transact('Redefine symbol', (draft) => {
    const visit = (nodes) => {
      for (let i = 0; i < nodes.length; i += 1) {
        const n = nodes[i];
        if (n.symbolId === id) {
          const old = centerOf(n);
          const fresh = reId(structuredClone(node));
          const group = fresh.kind === 'group' ? fresh : { id: nextId('group'), kind: 'group', name: entry.name, visible: true, locked: false, children: [fresh] };
          group.name = n.name; group.symbolId = id;
          const nc = centerOf(group);
          nodes[i] = translateShape(group, old.x - nc.x, old.y - nc.y);
          count += 1;
        } else if (n.children) visit(n.children);
      }
    };
    for (const layer of draft.layers) visit(layer.shapes);
  });
  statusText.value = `Redefined "${entry.name}" (${count} instances)`;
  return count;
}

export function removeSymbol(id) { symbols.value = symbols.peek().filter((item) => item.id !== id); }
/** Break the link of selected instances so they become ordinary groups. */
export function breakSymbolLink() {
  const ids = selection.peek().filter((id) => findShape(doc.peek(), id)?.shape.symbolId);
  if (!ids.length) return false;
  transact('Break symbol link', (draft) => { for (const id of ids) delete findShape(draft, id).shape.symbolId; });
  return true;
}

/* ------------------------------------------------------------------ */
/* Recolor Artwork                                                      */
/* ------------------------------------------------------------------ */

/** Distinct colours of the selection, or of the whole document when nothing is selected. */
export function artworkColors() {
  const picked = getSelectedShapes();
  return collectColors(picked.length ? picked : doc.peek().layers.flatMap((layer) => layer.shapes));
}

/**
 * Recolor the selection (or the whole document): `map` replaces colours one by one
 * (`{'#ff0000':'#00ff00'}`), then hue/saturation/lightness shifts apply to all.
 */
export function recolorArtwork({ map = {}, hue = 0, saturation = 0, lightness = 0 } = {}) {
  const ids = selection.peek();
  const lower = Object.fromEntries(Object.entries(map).map(([from, to]) => [from.toLowerCase(), String(to).toLowerCase()]));
  const fn = (hex) => adjustColor(lower[hex] ?? hex, { hue, saturation, lightness });
  transact('Recolor artwork', (draft) => {
    if (ids.length) { for (const id of ids) { const found = findShape(draft, id); if (found) mapColors([found.shape], fn); } }
    else for (const layer of draft.layers) mapColors(layer.shapes, fn);
  });
  if (ids.length) setCurrentStyle({});
  statusText.value = 'Recolored artwork';
  return true;
}

/** Apply a swatch to the selection (target 'fill' | 'stroke'); global swatches stay linked by id. */
export function applySwatchToSelection(swatch, target = 'fill') {
  const ids = selection.peek().filter((id) => { const f = findShape(doc.peek(), id); return f && f.shape.kind !== 'group'; });
  const link = `${target}Swatch`;
  if (!ids.length) { setCurrentStyle({ [target]: swatch.color }); return false; }
  transact(`Apply swatch ${swatch.name}`, (draft) => {
    for (const id of ids) {
      const found = findShape(draft, id);
      if (!found) continue;
      const style = { ...found.shape.style, [target]: swatch.color };
      if (target === 'stroke' && !(style.strokeWidth > 0)) style.strokeWidth = 1;
      if (swatch.global) style[link] = swatch.id; else delete style[link];
      if (target === 'fill') { delete style.fillGradient; delete style.fillPattern; delete style.fillImage; }
      found.shape.style = style;
    }
  });
  return true;
}

/** Change a global swatch's colour everywhere it is linked. Returns how many shapes changed. */
export function updateGlobalSwatch(id, color) {
  let count = 0;
  const visit = (nodes, apply) => { for (const n of nodes || []) { if (n.style) apply(n.style); if (n.children) visit(n.children, apply); } };
  transact('Edit global swatch', (draft) => {
    for (const layer of draft.layers) visit(layer.shapes, (style) => {
      if (style.fillSwatch === id) { style.fill = color; count += 1; }
      if (style.strokeSwatch === id) { style.stroke = color; count += 1; }
    });
  });
  statusText.value = `Global swatch updated (${count})`;
  return count;
}

/** Colour-harmony swatches for the Color Guide. */
export function colorGuide(base, rule = 'complementary') { return harmony(base, rule); }

/** Opacity mask: the topmost object's luminance (and alpha) hides or reveals the rest. */
export function makeOpacityMask() { return makeClippingMask({ luminance: true }); }

/** Invert the luminance of an opacity mask group. */
export function invertOpacityMask() {
  const ids = selection.peek().filter((id) => findShape(doc.peek(), id)?.shape.maskMode === 'luminance');
  if (!ids.length) { statusText.value = 'Select an opacity mask group'; return false; }
  transact('Invert opacity mask', (draft) => { for (const id of ids) { const g = findShape(draft, id).shape; g.maskInvert = !g.maskInvert; } });
  return true;
}
