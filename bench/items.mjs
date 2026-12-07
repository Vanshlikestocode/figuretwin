// What a reader would see for one paper: pairs, except that four or more panels that all look alike count as one thing to check.
export function items(hits) { // hits: {i, j} of one paper
  const up = {}, top = (k) => (up[k] === undefined || up[k] === k ? (up[k] = k) : (up[k] = top(up[k])));
  for (const h of hits) up[top(h.i)] = top(h.j);
  const set = {}, n = {}; for (const k of Object.keys(up)) (set[top(+k)] ??= new Set()).add(+k); for (const h of hits) n[top(h.i)] = (n[top(h.i)] ?? 0) + 1;
  let alerts = 0; const crowd = new Set(); for (const [k, s] of Object.entries(set)) if (s.size >= 4) { alerts++; s.forEach((v) => crowd.add(v)); } else alerts += n[k];
  return { alerts, crowd };
}
export const byPaper = (l) => Object.values(Object.groupBy(l, (x) => x.paper));
