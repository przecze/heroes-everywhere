// What the plan remembers between calls lives with its game (plan/memo.ts perGame, or a WeakMap keyed by the game's
// state or world), never in the module: one process plays many games (the server's rooms, the checks' cases one after
// another), and a cache keyed by ids or days alone hands one game's numbers to the next. The forecast's growth cache was
// such a one until 2026-11-26: every building dilemma, each a first day for the same seat, was judged on the growth of
// the first town played in its process.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const dirs = ["../src/adventure/plan", "../src/adventure/kingdom"].map((d) => join(import.meta.dirname, d));

test("the plan keeps no cache of its own in a module: no Map, Set or array made at the top of a file, no top-level let", () => {
  const found: string[] = [];
  for (const dir of dirs)
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".ts")))
      readFileSync(join(dir, file), "utf8")
        .split("\n")
        .forEach((line, k) => {
          if (/^(export )?const \w+( *:[^=]+)? = (new (Map|Set)\b|\[\];?$)/.test(line) || /^(export )?let /.test(line)) found.push(`${file}:${k + 1}: ${line.trim()}`);
        });
  assert.deepEqual(found, [], "keep it with the game: perGame(w, name, make) in plan/memo.ts");
});
