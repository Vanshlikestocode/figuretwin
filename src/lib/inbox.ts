// Files dropped on the landing page wait here (in memory only) until the checker page opens.
let held: File[] = [];
export const inbox = { put: (f: File[]) => { held = f; }, take: () => { const f = held; held = []; return f; } };
