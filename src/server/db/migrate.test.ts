// src/server/db/migrate.test.ts
import { describe, expect, it } from "vitest";
import { hasTestDb } from "@/test/db";
import { q1 } from "@/server/db";
import { migrate, schemaVersion } from "@/server/db/migrate";

describe.skipIf(!hasTestDb)("admin migrations", () => {
  it("creates the employee tables and is safe to run twice", async () => {
    await migrate();
    expect(await migrate()).toBe(0);
    expect(await schemaVersion()).toBeGreaterThanOrEqual(1);
    for (const t of ["employees", "employee_roles", "employee_sessions", "employee_session_ends", "employee_login_challenges", "employee_login_attempts", "employee_auth_log"]) {
      expect(await q1("SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?", t), t).toBeTruthy();
    }
  });
});

describe.skipIf(!hasTestDb)("migration 46: a deposit made from a staff top-up given its promotion late", () => {
  it("adds deposits.topup_tx, unique, so a top-up turns into one deposit at most", async () => {
    await migrate();
    const c = await q1<{ IS_NULLABLE: string; COLUMN_KEY: string }>(
      "SELECT IS_NULLABLE, COLUMN_KEY FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'deposits' AND COLUMN_NAME = 'topup_tx'",
    );
    expect(c).toEqual({ IS_NULLABLE: "YES", COLUMN_KEY: "UNI" });
  });
});

describe.skipIf(!hasTestDb)("migration 45: a promotion's most deposit", () => {
  it("adds promotions.max_deposit, defaulting to none", async () => {
    await migrate();
    const c = await q1<{ COLUMN_DEFAULT: string | null }>(
      "SELECT COLUMN_DEFAULT FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'promotions' AND COLUMN_NAME = 'max_deposit'",
    );
    expect(c?.COLUMN_DEFAULT).toBe("0");
  });
});

describe.skipIf(!hasTestDb)("migration 44: a promotion's fixed withdrawal most and first deposit only", () => {
  it("adds both, defaulting to none", async () => {
    await migrate();
    for (const column of ["withdraw_cap_max", "first_deposit_only"]) {
      const c = await q1<{ COLUMN_DEFAULT: string | null }>(
        "SELECT COLUMN_DEFAULT FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'promotions' AND COLUMN_NAME = ?",
        column,
      );
      expect(c?.COLUMN_DEFAULT, column).toBe("0");
    }
  });
});

describe.skipIf(!hasTestDb)("migration 43: a deposit staff credited by hand keeps their note", () => {
  it("adds deposits.staff_note", async () => {
    await migrate();
    expect(await q1("SELECT 1 AS x FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'deposits' AND COLUMN_NAME = 'staff_note'")).toBeTruthy();
  });
});

describe.skipIf(!hasTestDb)("migration 42: withdrawal caps", () => {
  it("adds the cap multiples, the condition's cap and what a withdrawal cut", async () => {
    await migrate();
    const columns: [string, string][] = [
      ["promotions", "withdraw_cap_x"],
      ["vouchers", "withdraw_cap_x"],
      ["users", "condition_cap"],
      ["member_conditions", "cap"],
      ["withdrawals", "cap_cut"],
    ];
    for (const [table, column] of columns) {
      const c = await q1<{ IS_NULLABLE: string; COLUMN_DEFAULT: string | null }>(
        "SELECT IS_NULLABLE, COLUMN_DEFAULT FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
        table,
        column,
      );
      expect(c, `${table}.${column}`).toBeTruthy();
      // A multiple defaults to 0 (no cap); the amounts are empty until a cap or a cut exists.
      if (column === "withdraw_cap_x") expect(c!.COLUMN_DEFAULT).toBe("0");
      else expect(c!.IS_NULLABLE).toBe("YES");
    }
  });
});
