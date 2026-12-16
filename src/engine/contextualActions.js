/**
 * Selection-aware contextual taskbar model.
 *
 * buildContextualActions derives the action strip from the current selection,
 * the active tool and object prerequisites. Every action carries an explicit
 * `enabled` flag and, when its prerequisites are unmet, a human-readable
 * `reason` so the UI can render disabled buttons with an explanation instead
 * of silently hiding or failing commands.
 */

/**
 * @typedef {Object} ContextualAction
 * @property {string} id      Command id routed through the editor command table.
 * @property {string} label   Visible button label.
 * @property {boolean} enabled
 * @property {string} reason  Why the action is unavailable ('' when enabled).
 */

const action = (id, label, enabled, reason = '') => ({ id, label, enabled, reason });

/**
 * @param {Object} context
 * @param {number} context.selectionCount    Number of selected objects.
 * @param {string[]} [context.selectedKinds] Document kind of each selected object.
 * @param {boolean} [context.canGroup]       Selection shares one parent container.
 * @param {string} [context.groupBlockReason] Override for the group block reason.
 * @param {boolean} [context.hasOpenPath]    Selection contains an editable open path.
 * @param {string} [context.activeTool]      Active tool id.
 * @returns {ContextualAction[]}
 */
export function buildContextualActions(context) {
  const {
    selectionCount = 0,
    selectedKinds = [],
    canGroup = false,
    groupBlockReason = '',
    hasOpenPath = false,
    activeTool = 'select',
  } = context;

  const actions = [];

  if (selectionCount > 0) {
    const allGroups = selectedKinds.length > 0 && selectedKinds.every((kind) => kind === 'group' || kind === 'compound');
    const hasPath = selectedKinds.includes('path');

    const groupEnabled = selectionCount >= 2 && canGroup;
    const groupReason = selectionCount < 2
      ? 'Select two or more objects to group'
      : (groupBlockReason || 'Selected objects must share the same parent');
    actions.push(action('group', 'Group', groupEnabled, groupEnabled ? '' : groupReason));

    actions.push(action('ungroup', 'Ungroup', allGroups, 'Select a group or compound path to ungroup'));

    if (hasPath) {
      actions.push(action('smooth', 'Smooth path', hasOpenPath, 'Select an open path with 3+ anchors to smooth'));
    }

    if (selectionCount >= 2) {
      actions.push(action('align-left', 'Align left', true));
    }

    actions.push(
      action('duplicate', 'Duplicate', true),
      action('front', 'Bring to front', true),
      action('back', 'Send to back', true),
      action('delete', 'Delete', true),
    );
  } else {
    actions.push(
      action('select-all', 'Select all', true),
      action('duplicate', 'Duplicate', false, 'Select objects to duplicate'),
      action('delete', 'Delete', false, 'Select objects to delete'),
    );
  }

  // Tool-scoped actions: the taskbar also adapts to the active tool, surfacing
  // navigation commands while a navigation tool is in use.
  if (activeTool === 'zoom') {
    actions.push(action('zoom-in', 'Zoom in', true), action('zoom-out', 'Zoom out', true), action('fit', 'Fit artboard', true));
  } else if (activeTool === 'hand') {
    actions.push(action('fit', 'Fit artboard', true));
  }

  return actions;
}

/**
 * Human-readable selection descriptor for the taskbar summary.
 * @param {{selectionCount:number, selectedKinds?:string[]}} context
 */
export function selectionDescriptor({ selectionCount, selectedKinds = [] }) {
  if (selectionCount === 0) return '';
  if (selectionCount === 1) {
    const kind = selectedKinds[0] || 'object';
    return kind.charAt(0).toUpperCase() + kind.slice(1);
  }
  const uniqueKinds = new Set(selectedKinds);
  if (uniqueKinds.size > 1) return 'Mixed selection';
  if (uniqueKinds.has('group')) return 'Group selection';
  return 'Multiple selection';
}
