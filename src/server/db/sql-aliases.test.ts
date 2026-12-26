import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

/**
 * MariaDB refuses a whole statement whose column alias is a reserved word ("... AS by FROM ..." is a syntax error),
 * and nothing else catches it before the page that runs it fails. SQL here writes its keywords in capitals, so every
 * "AS name" in the code is checked against the reserved words a name is likely to collide with.
 */
const RESERVED = new Set(
  (
    "add all alter and as asc between both by call case change check column condition constraint create cross current_date " +
    "current_time current_timestamp current_user database default delete desc describe distinct div drop else exists explain " +
    "false fetch for force foreign from fulltext grant group having if ignore in index inner insert interval into is join key " +
    "keys kill leading left like limit lines load lock long match mod natural not null on option or order outer primary " +
    "range read references regexp rename repeat replace require restrict return revoke right rlike rows schema select set " +
    "show spatial sql table then to trailing trigger true union unique unlock unsigned update usage use using values when " +
    "where while with write xor"
  ).split(" "),
);

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [path] : [];
  });
}

test("no SQL column alias is a word MariaDB reserves", () => {
  const found: string[] = [];
  for (const file of sources(join(process.cwd(), "src"))) {
    for (const m of readFileSync(file, "utf8").matchAll(/\bAS\s+([A-Za-z_]+)\b/g)) {
      if (RESERVED.has(m[1].toLowerCase())) found.push(`${file.slice(process.cwd().length + 1)}: AS ${m[1]}`);
    }
  }
  expect(found).toEqual([]);
});
