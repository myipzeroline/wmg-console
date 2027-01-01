import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The back office's font list (globals.css --font-sans). A var() in a font-family list with no fallback voids the
 * whole list when that variable is missing (a page drawn without the root layout's font class, a renamed variable):
 * the browser then draws every page in its default serif. With a fallback, the list only loses that one font.
 */
const css = readFileSync(join(process.cwd(), "src", "app", "globals.css"), "utf8");
const fontSans = /--font-sans:\s*([^;]+);/.exec(css)?.[1] ?? "";

describe("the back office font list", () => {
  it("is set in globals.css", () => {
    expect(fontSans).not.toBe("");
  });

  it("gives every variable in it a fallback, so a missing one never voids the list", () => {
    const vars = [...fontSans.matchAll(/var\(\s*(--[\w-]+)\s*(,\s*[^)]*\S)?\s*\)/g)];
    expect(vars.length).toBeGreaterThan(0);
    expect(vars.filter((m) => !m[2]).map((m) => m[1])).toEqual([]);
  });
});
