/**
 * "Magnet" snapping for dragged objects: edges and centres of the moving
 * bounding box are pulled onto the edges and centres of other objects.
 */

const anchors = (box) => [box.x, box.x + box.width / 2, box.x + box.width];
const anchorsY = (box) => [box.y, box.y + box.height / 2, box.y + box.height];

function bestOffset(moving, targets) {
  let best = null;
  for (const m of moving) {
    for (const t of targets) {
      const offset = t - m;
      if (best === null || Math.abs(offset) < Math.abs(best.offset)) best = { offset, at: t };
    }
  }
  return best;
}

/**
 * @param {{x:number,y:number,width:number,height:number}} box   Moving box at its start position.
 * @param {{x:number,y:number}} delta                          Requested move.
 * @param {{x:number,y:number,width:number,height:number}[]} others Boxes to attach to.
 * @param {number} threshold                                    Pull distance in world units.
 * @returns {{ dx:number, dy:number, guides:{start:{x:number,y:number},end:{x:number,y:number}}[] }}
 */
export function magnetMove(box, delta, others, threshold) {
  const moved = { ...box, x: box.x + delta.x, y: box.y + delta.y };
  let snapX = null;
  let snapY = null;
  for (const other of others) {
    const x = bestOffset(anchors(moved), anchors(other));
    if (x && Math.abs(x.offset) <= threshold && (!snapX || Math.abs(x.offset) < Math.abs(snapX.offset))) snapX = { ...x, other };
    const y = bestOffset(anchorsY(moved), anchorsY(other));
    if (y && Math.abs(y.offset) <= threshold && (!snapY || Math.abs(y.offset) < Math.abs(snapY.offset))) snapY = { ...y, other };
  }
  const dx = delta.x + (snapX ? snapX.offset : 0);
  const dy = delta.y + (snapY ? snapY.offset : 0);
  const final = { ...box, x: box.x + dx, y: box.y + dy };
  const guides = [];
  if (snapX) {
    const o = snapX.other;
    guides.push({ start: { x: snapX.at, y: Math.min(final.y, o.y) }, end: { x: snapX.at, y: Math.max(final.y + final.height, o.y + o.height) } });
  }
  if (snapY) {
    const o = snapY.other;
    guides.push({ start: { x: Math.min(final.x, o.x), y: snapY.at }, end: { x: Math.max(final.x + final.width, o.x + o.width), y: snapY.at } });
  }
  return { dx, dy, guides };
}
