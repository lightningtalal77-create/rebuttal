/**
 * npm run eval                  judge every row of eval/rebuttals.csv, write eval/results.md
 * npm run eval -- --prepare     first write an opponent opening for any new motion in the CSV
 * npm run eval -- --out x.md    write the report somewhere else
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { DIMENSIONS, OpeningSchema, SideSchema, type Opening, type Side } from "../lib/types";
import { compare, parseCsv, readHuman, type Result } from "./lib";

for (const file of [".env.local", ".env"]) if (existsSync(file)) process.loadEnvFile(file);

const CSV = "eval/rebuttals.csv";
const OPENINGS = "eval/openings.json";
const args = process.argv.slice(2);
const out = args.includes("--out") ? args[args.indexOf("--out") + 1] : "eval/results.md";

const signed = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(2)}`;
const table = (head: string[], rows: string[][]) =>
  [head, head.map(() => "---"), ...rows].map((r) => `| ${r.join(" | ")} |`).join("\n");

async function main() {
  // Loaded late so the models in .env.local are picked up.
  const { generateOpening, parseRebuttal, scoreRebuttal } = await import("../lib/engine");
  const { aiStatus, MODEL_FAST, MODEL_JUDGE } = await import("../lib/anthropic");
  const ai = await aiStatus();
  // Without a key, a local model does both jobs, and the report has to say so.
  const [parser, judge] = ai.ai === "local" ? [ai.model, ai.model] : [MODEL_FAST, MODEL_JUDGE];
  const { total } = await import("../lib/history");

  const rows = parseCsv(readFileSync(CSV, "utf8"));
  const openings: Record<string, { userSide: Side; opening: Opening }> = JSON.parse(readFileSync(OPENINGS, "utf8"));

  const missing = [...new Set(rows.map((r) => r.motion))].filter((m) => !openings[m]);
  if (missing.length && !args.includes("--prepare")) {
    throw new Error(
      `No opponent opening for: ${missing.join("; ")}\nRun "npm run eval -- --prepare", then have your rater read the new openings in ${OPENINGS} before scoring.`,
    );
  }
  for (const motion of missing) {
    console.log(`Writing an opening for: ${motion}`);
    const opening = await generateOpening({
      motion,
      userSide: "for",
      persona: "club",
      steelman: false,
      country: "",
      points: [],
    });
    openings[motion] = { userSide: "for", opening };
    writeFileSync(OPENINGS, `${JSON.stringify(openings, null, 2)}\n`);
  }

  const results: Result[] = [];
  const failures: string[] = [];
  for (const row of rows) {
    const human = readHuman(row);
    const { userSide, opening } = openings[row.motion];
    const base = {
      motion: row.motion,
      userSide: SideSchema.parse(userSide),
      opponentClaims: OpeningSchema.parse(opening).claims,
      rebuttal: row.rebuttal_text,
    };
    process.stdout.write(`${row.rebuttal_id} ... `);
    try {
      const { claims } = await parseRebuttal(base);
      const score = await scoreRebuttal({ ...base, strongestClaimId: opening.strongestClaimId, userClaims: claims });
      results.push({ id: row.rebuttal_id, score, human });
      console.log(`${total(score)}/20`);
    } catch (e) {
      failures.push(`${row.rebuttal_id}: ${(e as Error).message}`);
      console.log(`failed: ${(e as Error).message}`);
    }
  }
  if (!results.length) throw new Error("Every row failed, so no report was written.");

  const overall = compare(results, DIMENSIONS);
  const agreement = (name: string, c: ReturnType<typeof compare>) =>
    c
      ? [
          name,
          `${c.n}`,
          signed(c.bias),
          c.error.toFixed(2),
          `${Math.round(c.withinOne * 100)}%`,
          c.r === null ? "n/a" : c.r.toFixed(2),
        ]
      : [name, "0", "n/a", "n/a", "n/a", "n/a"];

  // Only for the bundled samples: does the judge react to what each one was written to show?
  const get = (prefix: string) => results.find((r) => r.id.startsWith(prefix))?.score;
  const [s1, s2, s3, s4, s5, s6] = ["S1-", "S2-", "S3-", "S4-", "S5-", "S6-"].map(get);
  const checks: [string, boolean][] = [];
  if (s1 && s2) checks.push(["Strong sample scores higher than the weak one", total(s1) > total(s2)]);
  if (s3) checks.push(["Fallacy-heavy sample has at least 2 fallacies flagged", s3.fallacies.length >= 2]);
  if (s1) checks.push(["Strong sample has no fallacies flagged", s1.fallacies.length === 0]);
  if (s4)
    checks.push([
      "Off-topic sample gets 0 for coverage and responsiveness",
      s4.coverage.score + s4.responsiveness.score === 0,
    ]);
  if (s5) checks.push(["Evidence-free sample gets at most 1 for evidence", s5.evidence.score <= 1]);
  if (s6)
    checks.push(["Dropped-argument sample has O1 and O3 listed as dropped", s6.droppedClaimIds.join() === "O1,O3"]);

  const mock = /127\.0\.0\.1|localhost/.test(process.env.ANTHROPIC_BASE_URL ?? "");
  const report = `# Judge evaluation

${mock ? "> **Test run with canned answers.** This only proves the script works. Do not quote these numbers.\n\n" : ""}Run on ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC. Parser: \`${parser}\`. Judge: \`${judge}\`. ${results.length} of ${rows.length} rebuttals judged.
${failures.length ? `\nFailed rows:\n${failures.map((f) => `- ${f}`).join("\n")}\n` : ""}
## Agreement with human scores

${overall ? `Difference is AI minus human, so a positive number means the AI was more generous. Correlation is Pearson's r and needs at least 3 scored rows that are not all the same.${new Set(results.filter((r) => Object.keys(r.human).length).map((r) => r.id)).size < 10 ? " With fewer than 10 rebuttals, treat it as a rough signal." : ""}` : `No human scores yet. Fill in the \`human_score_\` columns of \`${CSV}\` and run this again.`}

${table(["Dimension", "Scores compared", "Mean difference", "Mean absolute difference", "Within 1 point", "Correlation"], [...DIMENSIONS.map((d) => agreement(d, compare(results, [d]))), agreement("**all**", overall)])}

## Each rebuttal

Shown as AI / human. A dash means no human score. An x means the judge's quote failed the check, so the score was discarded.

${table(
  ["Rebuttal", ...DIMENSIONS, "AI total", "Fallacies", "Dropped"],
  results.map(({ id, score, human }) => [
    id,
    ...DIMENSIONS.map((d) => `${score[d].discarded ? "x" : score[d].score} / ${human[d] ?? "-"}`),
    `${total(score)}/20`,
    score.fallacies.map((f) => f.type).join(", ") || "none",
    score.droppedClaimIds.join(", ") || "none",
  ]),
)}
${checks.length ? `\n## Sanity checks on the sample rebuttals\n\n${checks.map(([name, ok]) => `- ${ok ? "Pass" : "**Fail**"}: ${name}`).join("\n")}\n` : ""}`;
  writeFileSync(out, report);
  console.log(`\nWrote ${out}${overall ? "" : " (no human scores in the CSV yet)"}`);
  if (failures.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(`\n${(e as Error).message}`);
  process.exitCode = 1;
});
