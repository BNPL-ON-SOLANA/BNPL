import { readFileSync } from "node:fs";
import { compareIdl } from "../src/chain/idl-check.js";

const file = process.argv[2];
if (!file) {
  console.error("Usage: npx tsx scripts/check-idl.ts path/to/bnpl_program.json");
  process.exitCode = 1;
} else {
  const differences = compareIdl(JSON.parse(readFileSync(file, "utf8")));
  if (differences.length) { console.log(differences.join("\n")); process.exitCode = 1; } else console.log("IDL matches the backend contract metadata");
}
