import { describe, expect, test } from "vitest";
import { audienceKey, BROADCAST_LINKS, broadcastMessage, cleanBroadcast, parseAudience, pushLang, pushMessage, pushRetryDelay } from "./push";

describe("what a member's phone says", () => {
  test("money in, in credits, with the bonus when there is one, opening the home page to play", () => {
    expect(pushMessage("deposit_ok", { amount: 150000, bonus: 0 }, "km")).toEqual({
      title: "ប្រាក់ចូលហើយ 1,500 ក្រេឌីត",
      body: "ក្រេឌីតចូលរួចរាល់ ត្រៀមលេងគ្រប់ក្រុមហ៊ុន",
      url: "/",
      tag: "deposit",
    });
    expect(pushMessage("deposit_ok", { amount: 50050, bonus: 15000 }, "en").body).toBe("It's in your credit, with a 150 credits bonus. Time to play!");
    expect(pushMessage("deposit_ok", { amount: 50050 }, "en").title).toBe("Deposit credited: 500.50 credits");
  });

  test("a deposit held for a member under a condition says so, with the line their credit must fall under", () => {
    expect(pushMessage("deposit_held", { amount: 150000, line: 1_000 }, "km")).toEqual({
      title: "ប្រាក់ចូលហើយ 1,500 ក្រេឌីត (ក្រេឌីតរង់ចាំបញ្ចូល)",
      body: "អ្នកកំពុងជាប់លក្ខខណ្ឌ បញ្ចូលក្រេឌីតបាននៅទំព័រដើម ពេលក្រេឌីតនៅសល់តិចជាង 10 ក្រេឌីត",
      url: "/",
      tag: "deposit",
    });
    expect(pushMessage("deposit_held", { amount: 150000, line: 1_000 }, "en").body).toBe("You're under a condition. Top it up on the home page once your credit is under 10 credits.");
  });

  test("a deposit credited without its bonus because it didn't meet the promotion's terms says so", () => {
    expect(pushMessage("deposit_nopromo", { amount: 19_70 }, "en")).toEqual({
      title: "Deposit credited: 19.70 credits (no bonus)",
      body: "It didn't meet the promotion's terms when it arrived, so the bonus wasn't added. Contact us if this is wrong.",
      url: "/en",
      tag: "deposit",
    });
    expect(pushMessage("deposit_nopromo", { amount: 20_00 }, "km").title).toBe("ប្រាក់ចូលហើយ 20 ក្រេឌីត (គ្មានប្រាក់រង្វាន់)");
  });

  test("a bonus staff give a credited deposit later says what it is and for which deposit", () => {
    expect(pushMessage("deposit_bonus", { amount: 20_00, bonus: 10_00 }, "en")).toEqual({
      title: "Bonus added: 10 credits",
      body: "The promotion's bonus for your deposit of 20 credits is in your credit.",
      url: "/en",
      tag: "deposit",
    });
    expect(pushMessage("deposit_bonus", { amount: 20_00, bonus: 10_00 }, "km").title).toBe("បានបន្ថែមប្រាក់រង្វាន់ 10 ក្រេឌីត");
  });

  test("a deposit credited without its promotion's bonus says why: the credit was at or above the line when it arrived", () => {
    expect(pushMessage("deposit_nobonus", { amount: 150000, line: 300 }, "en")).toEqual({
      title: "Deposit credited: 1,500 credits (no bonus)",
      body: "Your credit was 3 credits or more when it arrived, so the promotion's bonus wasn't added.",
      url: "/en",
      tag: "deposit",
    });
    expect(pushMessage("deposit_nobonus", { amount: 150000, line: 300 }, "km")).toMatchObject({
      title: "ប្រាក់ចូលហើយ 1,500 ក្រេឌីត (គ្មានប្រាក់រង្វាន់)",
      body: "ក្រេឌីតរបស់អ្នកមាន 3 ក្រេឌីត ឬច្រើនជាងនេះ ពេលប្រាក់ចូល ដូច្នេះមិនបានបន្ថែមប្រាក់រង្វាន់ប្រូម៉ូសិនទេ",
      url: "/",
      tag: "deposit",
    });
  });

  test("a deposit credited without its bonus because the games' credit could not be read says so, not that the credit was too high", () => {
    expect(pushMessage("deposit_nocheck", { amount: 150000 }, "en")).toEqual({
      title: "Deposit credited: 1,500 credits (no bonus)",
      body: "We couldn't check your Pussy888 / 918Kiss credit when it arrived, so the promotion's bonus wasn't added. Contact us if this is wrong.",
      url: "/en",
      tag: "deposit",
    });
    expect(pushMessage("deposit_nocheck", { amount: 150000 }, "km").body).toBe(
      "មិនអាចពិនិត្យក្រេឌីត Pussy888 / 918Kiss របស់អ្នកបានពេលប្រាក់ចូល ដូច្នេះមិនបានបន្ថែមប្រាក់រង្វាន់ប្រូម៉ូសិនទេ សូមទាក់ទងយើង បើមិនត្រឹមត្រូវ",
    );
  });

  test("withdrawals paid or turned down, and deposits turned down, open the wallet in the member's language", () => {
    expect(pushMessage("withdraw_ok", { amount: 200000 }, "en")).toMatchObject({ title: "Withdrawal paid: 2,000 credits", url: "/en/wallet" });
    expect(pushMessage("deposit_no", { amount: 30000 }, "km")).toMatchObject({ title: "ការដាក់ប្រាក់ 300 ក្រេឌីត មិនបានសម្រេច", url: "/wallet" });
    for (const lang of ["km", "en"] as const)
      for (const kind of ["deposit_ok", "deposit_held", "deposit_nobonus", "deposit_nocheck", "deposit_no", "withdraw_ok", "withdraw_no"] as const) {
        const m = pushMessage(kind, { amount: 100 }, lang);
        expect(m.title.length, `${kind} ${lang}`).toBeGreaterThan(3);
        expect(m.body.length, `${kind} ${lang}`).toBeGreaterThan(3);
        expect(m.title + m.body).not.toMatch(/[{}]/);
      }
  });

  test("the site speaks Khmer and English: any other device language (Thai and Lao it once spoke too) gets Khmer", () => {
    expect(pushLang("en")).toBe("en");
    expect(pushLang("km")).toBe("km");
    expect(pushLang("th")).toBe("km");
    expect(pushLang("lo")).toBe("km");
    expect(pushLang(null)).toBe("km");
  });
});

describe("who a broadcast goes to", () => {
  test("everyone with notifications on, or members away at least some days", () => {
    expect(parseAudience("all")).toEqual({ kind: "all" });
    expect(parseAudience("away:14")).toEqual({ kind: "away", days: 14 });
    expect(audienceKey({ kind: "away", days: 7 })).toBe("away:7");
    for (const bad of ["away:0", "away:-3", "away:x", "away:400", "everyone", ""]) expect(parseAudience(bad), bad).toBeNull();
  });

  test("or a group: never deposited, near the next VIP level, points enough, birthday this month, welcome missions", () => {
    expect(parseAudience("nodeposit:0")).toEqual({ kind: "nodeposit", days: 0 });
    expect(parseAudience("vipnear:80")).toEqual({ kind: "vipnear", pct: 80 });
    expect(parseAudience("points:150")).toEqual({ kind: "points", min: 150 });
    expect(parseAudience("birthday")).toEqual({ kind: "birthday" });
    expect(parseAudience("welcome")).toEqual({ kind: "welcome" });
    for (const a of ["nodeposit:3", "vipnear:90", "points:500", "birthday", "welcome", "all", "away:30"]) expect(audienceKey(parseAudience(a)!), a).toBe(a);
    for (const bad of ["vipnear:40", "vipnear:100", "points:0", "nodeposit:366", "birthday:1", "vip"]) expect(parseAudience(bad), bad).toBeNull();
  });
});

describe("a broadcast staff write", () => {
  const input = {
    texts: { km: { title: "  ប្រូម៉ូសិនថ្មី  ", body: "ដាក់ប្រាក់ថ្ងៃនេះ ទទួលប្រាក់រង្វាន់ 20%\n" }, en: { title: "", body: "" }, th: { title: "x", body: "y" } },
    link: "/promotions",
    audience: "away:14",
  };

  test("keeps the Khmer text (required), English with both lines, one of the site's own pages, and the audience", () => {
    expect(cleanBroadcast(input)).toEqual({
      ok: true,
      texts: { km: { title: "ប្រូម៉ូសិនថ្មី", body: "ដាក់ប្រាក់ថ្ងៃនេះ ទទួលប្រាក់រង្វាន់ 20%" } },
      link: "/promotions",
      audience: { kind: "away", days: 14 },
    });
  });

  test("refuses one without Khmer, a page outside the list, or an unknown audience", () => {
    expect(cleanBroadcast({ ...input, texts: { en: { title: "a", body: "b" } } })).toEqual({ ok: false, error: "text" });
    expect(cleanBroadcast({ ...input, link: "https://evil.example" })).toEqual({ ok: false, error: "link" });
    expect(cleanBroadcast({ ...input, audience: "vip" })).toEqual({ ok: false, error: "audience" });
    expect(BROADCAST_LINKS).toContain("/");
  });

  test("cuts lines to what a phone shows", () => {
    const r = cleanBroadcast({ ...input, texts: { km: { title: "ក".repeat(200), body: "ខ".repeat(500) } } });
    expect(r.ok && [r.texts.km!.title.length, r.texts.km!.body.length]).toEqual([60, 180]);
  });
});

test("a broadcast reaches each device in its language, Khmer where English was left empty, on the page in that language", () => {
  const texts = { km: { title: "ប្រូម៉ូសិនថ្មី", body: "ទទួលប្រាក់រង្វាន់" }, en: { title: "New deal", body: "Get a bonus" } };
  expect(broadcastMessage(3, texts, "/wallet#deposit", "km")).toEqual({ title: "ប្រូម៉ូសិនថ្មី", body: "ទទួលប្រាក់រង្វាន់", url: "/wallet#deposit", tag: "b3" });
  expect(broadcastMessage(3, texts, "/#activities", "en")).toEqual({ title: "New deal", body: "Get a bonus", url: "/en#activities", tag: "b3" });
  expect(broadcastMessage(3, { km: texts.km }, "/", "en").title).toBe("ប្រូម៉ូសិនថ្មី");
  // One written before the site spoke Khmer first still goes out, in its Thai.
  expect(broadcastMessage(3, { th: { title: "โปรใหม่", body: "รับโบนัส" } } as never, "/", "km").title).toBe("โปรใหม่");
});

test("a message the push service won't take now waits longer each time", () => {
  expect(pushRetryDelay(1)).toBeLessThan(pushRetryDelay(3));
  expect(pushRetryDelay(20)).toBeLessThanOrEqual(60 * 60_000);
});
