/** The nine graph tools: drag a frame and enter data; click a graph to edit it. */

import { findShape, shapeBounds } from '../../core/document.js';
import { makeGraph, parseData } from '../../core/graphs.js';
import { boxFromCorners } from '../../utils/geometry.js';
import { hitLeaf } from './shared.js';

const SAMPLE = '30, 55, 40, 70; 20, 35, 60, 45';

/** The graph group containing the clicked shape, if any. */
function graphAt(ctx, p) {
  const hit = hitLeaf(ctx, p);
  if (!hit) return null;
  const doc = ctx.store.doc.peek();
  return findShape(doc, hit.id).path.map((id) => findShape(doc, id).shape).find((node) => node.graph) || null;
}

function request(ctx, type, initial) {
  const hint = type === 'scatter' ? 'x:y pairs, e.g. 1:4, 2:7; 1:2, 3:5' : 'values by ",", series by ";"';
  const answer = ctx.ask(`Graph data (${hint})`, initial || (type === 'scatter' ? '1:4, 2:7, 3:5; 1:2, 2:3, 3:8' : SAMPLE));
  if (answer == null) return null;
  if (!parseData(answer, type)) { ctx.status('Graph: that data could not be read'); return null; }
  return answer;
}

/** Keep the graph where it is now, even if it was moved after it was made. */
function currentBox(node) {
  const made = makeGraph(node.graph.type, node.graph.data, node.graph.box);
  const was = shapeBounds(made), now = shapeBounds(node), { box } = node.graph;
  const sx = now.width / was.width, sy = now.height / was.height;
  return { x: now.x + (box.x - was.x) * sx, y: now.y + (box.y - was.y) * sy, width: box.width * sx, height: box.height * sy };
}

function graphTool(type, hotkey) {
  return {
    hotkey,
    down(ctx, start) {
      let box = null;
      return {
        move(p) { box = boxFromCorners(start, p); ctx.overlay([{ type: 'rect', box, cls: 'dashed' }]); },
        up() {
          ctx.overlay([]);
          const existing = !box && graphAt(ctx, start);
          if (existing) {
            const data = request(ctx, type, existing.graph.type === 'scatter' === (type === 'scatter') ? existing.graph.data : '');
            if (data == null) return;
            const next = { ...makeGraph(type, data, currentBox(existing)), id: existing.id };
            ctx.store.applyNodes('Edit graph', { replace: new Map([[existing.id, next]]), select: [existing.id] });
            return;
          }
          const frame = box && box.width > 30 && box.height > 30 ? box : { x: start.x, y: start.y, width: 320, height: 200 };
          const data = request(ctx, type);
          if (data == null) return;
          const graph = makeGraph(type, data, frame);
          ctx.store.applyNodes('Add graph', { add: [graph], select: [graph.id] });
        },
        cancel: () => ctx.overlay([]),
      };
    },
  };
}

export const graphTools = {
  columnGraph: graphTool('column', 'j'),
  stackedColumnGraph: graphTool('stackedColumn'),
  barGraph: graphTool('bar'),
  stackedBarGraph: graphTool('stackedBar'),
  lineGraph: graphTool('line'),
  areaGraph: graphTool('area'),
  scatterGraph: graphTool('scatter'),
  pieGraph: graphTool('pie'),
  radarGraph: graphTool('radar'),
};
