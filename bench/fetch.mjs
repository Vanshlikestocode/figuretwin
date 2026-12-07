// Downloads figures from CC BY, non-retracted papers (PMC open-access bucket). Split by paper, seeded.
// The paper list stays in bench/data (git-ignored): nobody's paper is published next to a "flagged" count.
import { mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
const N = +(process.argv[2] ?? 120);
const S3 = "https://pmc-oa-opendata.s3.amazonaws.com/";
const DIR = new URL("./data/figs/", import.meta.url).pathname;
await mkdir(DIR, { recursive: true });
const getJson = async (u) => { for (let k = 0; k < 4; k++) { const r = await fetch(u); const t = await r.text(); try { return JSON.parse(t); } catch { console.log(r.status, "retrying"); await new Promise((s) => setTimeout(s, 4000)); } } throw new Error("no JSON from " + u); };
const ids = [];
for (const year of [2021, 2022, 2023, 2024]) {
  const q = `LICENSE:"CC BY" AND OPEN_ACCESS:y AND "western blot" AND (immunofluorescence OR histology) AND FIRST_PDATE:${year}`;
  const r = await getJson(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(q)}&format=json&pageSize=200`);
  ids.push(r.resultList.result.filter((x) => x.pmcid).map((x) => ({ pmcid: x.pmcid, journal: x.journalTitle ?? x.journalInfo?.journal?.title ?? "" })));
}
// interleave years; at most 8 papers a journal, so no publisher's house style dominates
const perJournal = {}, papers = [];
for (let i = 0; papers.length < N && i < 200; i++) for (const y of ids) {
  const c = y[i]; if (!c || papers.length >= N || (perJournal[c.journal] ?? 0) >= 8) continue;
  let meta; try { meta = await (await fetch(`${S3}${c.pmcid}.1/${c.pmcid}.1.json`)).json(); } catch { continue; }
  if (meta.license_code !== "CC BY" || meta.is_retracted) continue;
  const figs = meta.media_urls.map((u) => u.split("?")[0].replace("s3://pmc-oa-opendata/", "")).filter((u) => /\.jpe?g$/i.test(u)).slice(0, 8);
  if (figs.length < 3) continue;
  const files = [];
  for (const f of figs) {
    const name = `${c.pmcid}__${f.split("/").pop()}`;
    if (!existsSync(DIR + name)) { const r = await fetch(S3 + f); if (!r.ok) continue; await writeFile(DIR + name, Buffer.from(await r.arrayBuffer())); }
    files.push(name);
  }
  perJournal[c.journal] = (perJournal[c.journal] ?? 0) + 1;
  papers.push({ ...c, title: meta.title, citation: meta.citation, files, split: papers.length % 2 ? "test" : "train" });
}
await writeFile(DIR + "../papers.json", JSON.stringify(papers, null, 1));
console.log(papers.length, "papers", papers.reduce((s, p) => s + p.files.length, 0), "figures", Object.keys(perJournal).length, "journals");
