// The first node is the root. Sibling order follows document order.
const SpaceTree = (() => {
  function childrenOf(nodes) {
    const children = new Map();
    for (const n of nodes) {
      if (!children.has(n.parent)) children.set(n.parent, []);
      children.get(n.parent).push(n);
    }
    return children;
  }

  function layout(nodes, full = false) {
    const out = [], kids = childrenOf(nodes);
    let y = 0;
    function visit(n, depth) {
      const children = kids.get(n.id) || [];
      const p = {n, x: depth * 232, y, depth, count: children.length};
      out.push(p);
      if (children.length && (full || !n.fold)) {
        const rows = children.map(c => visit(c, depth + 1));
        p.y = (rows[0].y + rows.at(-1).y) / 2;
      } else y += 102;
      return p;
    }
    if (nodes.length) visit(nodes[0], 0);
    return out;
  }

  // Validate the entire branch, including folded descendants, in linear time.
  function moveError(nodes, node, target) {
    const invalid = '不能移动根节点或形成循环';
    if (!node?.parent || !target) return invalid;
    const index = new Map(nodes.map(n => [n.id, n]));
    if (index.get(node.id) !== node || index.get(target.id) !== target) return invalid;
    let depth = 0;
    for (let p = target; p; p = index.get(p.parent)) {
      if (p === node || ++depth > nodes.length) return invalid;
    }
    const children = childrenOf(nodes), stack = [[node, depth]];
    while (stack.length) {
      const [n, d] = stack.pop();
      if (d > 500) return '分支过深';
      for (const child of children.get(n.id) || []) stack.push([child, d + 1]);
    }
    return null;
  }
  return {layout, moveError};
})();
