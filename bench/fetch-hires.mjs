// Submission-resolution set: PLOS publishes the authors' full-size figures, all CC BY. Split by paper.
import { mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
const N = +(process.argv[2] ?? 100);
const DIR = new URL("./data/hires/", import.meta.url).pathname;
await mkdir(DIR, { recursive: true });
const J = { "PLoS One": "plosone", "PLoS Pathog": "plospathogens", "PLoS Genet": "plosgenetics", "PLoS Biol": "plosbiology", "PLoS Negl Trop Dis": "plosntds" };
const getJson = async (u) => { for (let k = 0; k < 5; k++) { const t = await (await fetch(u)).text(); try { return JSON.parse(t); } catch { await new Promise((s) => setTimeout(s, 4000)); } } throw new Error("no JSON"); };
const pools = [];
for (const [name, slug] of Object.entries(J)) for (const year of [2019, 2022]) {
  const q = `JOURNAL:"${name}" AND LICENSE:"CC BY" AND OPEN_ACCESS:y AND "western blot" AND (immunofluorescence OR microscopy) AND FIRST_PDATE:${year} NOT PUB_TYPE:"Retracted Publication"`;
  const r = await getJson(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(q)}&format=json&pageSize=40`);
  pools.push(r.resultList.result.filter((x) => x.doi?.startsWith("10.1371")).map((x) => ({ pmcid: x.pmcid, doi: x.doi, title: x.title, slug })));
}
const papers = [];
for (let i = 0; papers.length < N && i < 40; i++) for (const pool of pools) {
  const c = pool[i]; if (!c || papers.length >= N) continue;
  const files = [];
  for (let g = 1; g <= 7; g++) {
    const id = `${c.doi}.g00${g}`, name = id.replace(/\W/g, "_") + ".png";
    if (!existsSync(DIR + name)) {
      const r = await fetch(`https://journals.plos.org/${c.slug}/article/file?type=large&id=${id}`).catch(() => null);
      if (!r?.ok) break;
      await writeFile(DIR + name, Buffer.from(await r.arrayBuffer()));
    }
    files.push(name);
  }
  if (files.length < 2) continue;
  papers.push({ ...c, files, split: papers.length % 2 ? "test" : "train" });
}
await writeFile(DIR + "../papers-hires.json", JSON.stringify(papers, null, 1));
console.log(papers.length, "papers", papers.reduce((s, p) => s + p.files.length, 0), "figures");
