import * as store from '../../src/store/editorStore.js';
import { resetIdCounter } from '../../src/core/id.js';

/**
 * Isolated facade over the real editor store for Node-based tests.
 *
 * The store is a module singleton, so tests using this context must remain
 * sequential (the default behavior of node:test). Calling this factory resets
 * the document, selection, history, active layer, and generated ID sequence.
 */
export function createEditorTestContext() {
  resetIdCounter();
  store.newDocument();
  store.resetClipboard();
  store.activeTool.value = 'select';
  store.gridSize.value = 0;
  store.dragPreview.value = null;
  store.resizePreview.value = null;
  store.rotationPreview.value = null;
  store.isGesturing.value = false;
  store.setDrawingOptions({ smoothing: 0, taper: 'none', taperAmount: 0.3, pressure: true, width: 5 });
  store.drawInsideTarget.value = null;

  return {
    store,
    get document() {
      return store.doc.peek();
    },
    get selection() {
      return store.selection.peek().slice();
    },
    get selectedShapes() {
      return store.getSelectedShapes();
    },
    addShape(shape, layerId) {
      store.addShape(shape, layerId);
      return shape;
    },
    addShapes(shapes, layerId) {
      store.addShapes(shapes, layerId);
      return shapes;
    },
    select(ids, options) {
      store.select(Array.isArray(ids) ? ids : [ids], options);
    },
    clearSelection() {
      store.clearSelection();
    },
    snapshot() {
      return structuredClone(store.doc.peek());
    },
    undo() {
      store.undo();
      return store.doc.peek();
    },
    redo() {
      store.redo();
      return store.doc.peek();
    },
  };
}
