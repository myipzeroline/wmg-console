import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ambAllowUnsigned, ambBetLimits, ambCallbackUrl, ambGames, ambHidden, ambLogin, ambPrefix, ambProducts, ambReady, ambReplay, ambStatus, creditOf } from "./amb";

const KEY = "secret-key-123";
const fetch = vi.fn();
const ok = (data: unknown) => Response.json({ code: 0, data });

describe("AMB client", () => {
  beforeEach(() => {
    fetch.mockReset();
    vi.stubGlobal("fetch", fetch);
    vi.stubEnv("AMB_API_URL", "https://amb.test/");
    vi.stubEnv("AMB_AGENT", "agent");
    vi.stubEnv("AMB_API_KEY", KEY);
    vi.stubEnv("AMB_SIGNATURE_KEY", "");
    vi.stubEnv("AMB_USER_PREFIX", "");
    vi.stubEnv("AMB_CURRENCY", "thb");
    vi.stubEnv("AMB_CALLBACK_IPS", "");
    vi.stubEnv("AMB_ALLOW_UNSIGNED", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  test("is ready only with URL, agent and key, and reports no secrets", () => {
    expect(ambStatus()).toEqual({ ready: true, host: "amb.test", prefix: "gz", currency: "THB", signed: false });
    vi.stubEnv("AMB_API_KEY", "");
    expect(ambReady()).toBe(false);
  });

  test("the player prefix is lower-case letters and digits, at most 8", () => {
    vi.stubEnv("AMB_USER_PREFIX", "GZ-x_9 long prefix");
    expect(ambPrefix()).toBe("gzx9long");
  });

  test("hides the agent and both keys from staff screens", () => {
    vi.stubEnv("AMB_SIGNATURE_KEY", "sig-key-456");
    expect(ambHidden()).toEqual(["agent", KEY, "sig-key-456"]);
  });

  test("unsigned callbacks are allowed only together with an address list", () => {
    vi.stubEnv("AMB_ALLOW_UNSIGNED", "1");
    expect(ambAllowUnsigned()).toBe(false);
    vi.stubEnv("AMB_CALLBACK_IPS", "203.0.113.10");
    expect(ambAllowUnsigned()).toBe(true);
  });

  test("signs in with basic auth and keeps only well formed product ids", async () => {
    fetch.mockResolvedValue(ok(["PGSOFT", "bad id", 5]));
    expect(await ambProducts()).toEqual(["PGSOFT"]);
    expect(fetch.mock.calls[0][0]).toBe("https://amb.test/seamless/products");
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe(`Basic ${Buffer.from(`agent:${KEY}`).toString("base64")}`);
  });

  test("reads games from data.games or a bare list", async () => {
    fetch.mockResolvedValueOnce(ok({ games: [{ code: "g1" }, { name: "no code" }, { code: "" }] }));
    expect(await ambGames("PGSOFT")).toEqual([{ code: "g1" }]);
    fetch.mockResolvedValueOnce(ok([{ code: "g2" }]));
    expect(await ambGames("PGSOFT")).toEqual([{ code: "g2" }]);
    expect(fetch.mock.calls[0][0]).toBe("https://amb.test/seamless/games?productId=PGSOFT");
  });

  test("never puts the key or the answer in an error", async () => {
    fetch.mockResolvedValue(Response.json({ code: 401, message: `Invalid API key: ${KEY}` }, { status: 401 }));
    const error = await ambGames("PGSOFT").catch((e: Error) => e);
    expect(String(error)).toContain("HTTP 401");
    expect(String(error)).not.toContain(KEY);
    expect(String(error)).not.toContain("Invalid");
  });

  test("keeps the aggregator's request id for support, and only a well formed one", async () => {
    fetch.mockResolvedValueOnce(Response.json({ reqId: "bcf4a1d9-2374-460d", code: 401, message: KEY }, { status: 401 }));
    expect(String(await ambGames("PGSOFT").catch((e: Error) => e))).toContain("reqId bcf4a1d9-2374-460d");
    fetch.mockResolvedValueOnce(Response.json({ reqId: `x ${KEY}`, code: 401 }, { status: 401 }));
    expect(String(await ambGames("PGSOFT").catch((e: Error) => e))).not.toContain("reqId");
    fetch.mockResolvedValueOnce(Response.json({ reqId: KEY, code: 401 }, { status: 401 }));
    expect(String(await ambGames("PGSOFT").catch((e: Error) => e))).not.toContain(KEY);
  });

  test("a refusal of this server's address names it, so staff know what to add at AMB", async () => {
    const refusal = { reqId: "509ec10e-8d53", code: 401, message: { statusCode: 401, message: "Unauthorized. Invalid IP: 203.0.113.9" } };
    fetch.mockResolvedValueOnce(Response.json(refusal, { status: 401 }));
    const error = await ambGames("PGSOFT").catch((e: Error) => e);
    expect(error).toMatchObject({ name: "AmbError", refusedIp: "203.0.113.9" });
    expect(String(error)).toContain("IP 203.0.113.9 not on the agent's list");
    fetch.mockResolvedValueOnce(Response.json({ code: 401, message: `Invalid API key: ${KEY}` }, { status: 401 }));
    expect(await ambGames("PGSOFT").catch((e: Error) => e)).toMatchObject({ refusedIp: null });
  });

  test("an unreachable aggregator is an AmbError naming only the path", async () => {
    fetch.mockRejectedValue(Object.assign(new Error(`connect failed ${KEY}`), { name: "TypeError" }));
    const error = await ambProducts().catch((e: Error) => e);
    expect(error).toMatchObject({ name: "AmbError" });
    expect(String(error)).toContain("/seamless/products unreachable");
    expect(String(error)).not.toContain(KEY);
  });

  test("gives the callback URL of the member site", () => {
    expect(ambCallbackUrl("https://example.com/")).toBe("https://example.com/api/amb");
    expect([ambCallbackUrl(""), ambCallbackUrl(undefined), ambCallbackUrl("not a url"), ambCallbackUrl("ftp://x")]).toEqual([null, null, null, null]);
  });

  test("accepts only an https game URL", async () => {
    const input = { username: "gz000001", productId: "PGSOFT", gameCode: "g", isMobileLogin: false, sessionToken: "t", language: "th" };
    fetch.mockResolvedValueOnce(ok({ url: "https://game.test/x" })).mockResolvedValueOnce(ok({ url: "http://game.test/x" }));
    expect(await ambLogin(input)).toBe("https://game.test/x");
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body).toMatchObject({ username: "gz000001", currency: "THB", betLimit: [] });
    expect(body).not.toHaveProperty("limit");
    await expect(ambLogin(input)).rejects.toThrow("no game URL");
  });

  test("opens a game with the provider's bet limit: a live casino's group, a sports product's amounts", async () => {
    const input = { username: "gz000001", gameCode: "g", isMobileLogin: true, sessionToken: "t", language: "th" };
    fetch.mockImplementation(async () => ok({ url: "https://game.test/x" }));
    await ambLogin({ ...input, productId: "SAGAME", limit: 3, betLimit: [] });
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ productId: "SAGAME", limit: 3, betLimit: [] });
    const row = { min_bet: 30, max_bet: 10000 };
    await ambLogin({ ...input, productId: "UFABET", betLimit: [row] });
    const body = JSON.parse(fetch.mock.calls[1][1].body);
    expect(body).toMatchObject({ productId: "UFABET", betLimit: [row] });
    expect(body).not.toHaveProperty("limit");
  });

  test("reads a live casino's limit groups in the documented shape, lowest first", async () => {
    fetch.mockResolvedValueOnce(
      ok([
        {
          productId: "PRETTY",
          BetLimit: [
            { limit: 2, Min: 50, Max: 5000 },
            { limit: 1, Min: 5, Max: 2000 },
            { limit: 0, Min: 1, Max: 1 },
            { limit: "x", Min: 1, Max: 1 },
            { limit: 1, Min: 5, Max: 2000 },
          ],
        },
        { productId: "OTHER", BetLimit: [{ limit: 9, Min: 1, Max: 2 }] },
      ]),
    );
    expect(await ambBetLimits("PRETTY")).toEqual([
      { limit: 1, min: 5, max: 2000 },
      { limit: 2, min: 50, max: 5000 },
    ]);
    expect(fetch.mock.calls[0][0]).toBe("https://amb.test/seamless/betLimitsV2?productId=PRETTY");
  });

  test("also reads the OpenAPI file's shape, and a group without amounts", async () => {
    fetch.mockResolvedValueOnce(ok({ limits: [{ id: 3, name: "VIP", minBet: 0.5, maxBet: 1000 }, { id: 4 }] }));
    expect(await ambBetLimits("SAGAME")).toEqual([
      { limit: 3, min: 0.5, max: 1000 },
      { limit: 4, min: null, max: null },
    ]);
    fetch.mockResolvedValueOnce(ok(null));
    expect(await ambBetLimits("SAGAME")).toEqual([]);
  });
  test("asks for a bet's replay with the product, the player and the bet, and PG Soft's round and game when given", async () => {
    fetch.mockImplementation(async () => ok({ url: "https://replay.test/r?t=1" }));
    expect(await ambReplay({ productId: "SEXY", username: "gz000001", betId: "B 1&2" })).toBe("https://replay.test/r?t=1");
    expect(fetch.mock.calls[0][0]).toBe("https://amb.test/seamless/betTransactionReplay?productId=SEXY&username=gz000001&betId=B+1%262");
    expect(fetch.mock.calls[0][1].method).toBe("GET");
    await ambReplay({ productId: "PGSOFT", username: "gz000001", betId: "9", parentBetId: "1a2b-3c4d-106-0", gameCode: "lucky-neko" });
    expect(fetch.mock.calls[1][0]).toBe(
      "https://amb.test/seamless/betTransactionReplay?productId=PGSOFT&username=gz000001&betId=9&parentBetId=1a2b-3c4d-106-0&gameCode=lucky-neko",
    );
  });

  test("takes only a web link as the replay, and never puts the bet or the player in an error", async () => {
    fetch.mockResolvedValueOnce(ok({ url: "http://replay.test/r" }));
    expect(await ambReplay({ productId: "SEXY", username: "gz000001", betId: "1" })).toBe("http://replay.test/r");
    for (const url of ["javascript:alert(1)", "", null, "replay.test/r"]) {
      fetch.mockResolvedValueOnce(ok({ url }));
      await expect(ambReplay({ productId: "SEXY", username: "gz000001", betId: "1" })).rejects.toThrow("no replay link");
    }
    fetch.mockResolvedValueOnce(Response.json({ code: 1004, message: "bet not found" }));
    const error = await ambReplay({ productId: "SEXY", username: "gz000777", betId: "bet-555" }).catch((e: Error) => e);
    expect(error).toMatchObject({ name: "AmbError" });
    expect(String(error)).toContain("/seamless/betTransactionReplay failed");
    expect(String(error)).not.toMatch(/gz000777|bet-555/);
  });
});

describe("the agent's credit at AMB (/seamless/getAgentCredit)", () => {
  test("read whatever shape the answer has: a number, a number in text, or under a credit-like name", () => {
    expect(creditOf(12345.67)).toBe(12345.67);
    expect(creditOf("9800.5")).toBe(9800.5);
    expect(creditOf({ credit: 1500 })).toBe(1500);
    expect(creditOf({ agentCredit: "250.25", currency: "THB" })).toBe(250.25);
    expect(creditOf({ Balance: 99 })).toBe(99);
    expect(creditOf({ agent: { username: "x", credit: 42 } })).toBe(42);
  });

  test("none when the answer holds no credit", () => {
    expect(creditOf(null)).toBeNull();
    expect(creditOf({ username: "x" })).toBeNull();
    expect(creditOf("abc")).toBeNull();
    expect(creditOf([1, 2])).toBeNull();
  });
});
