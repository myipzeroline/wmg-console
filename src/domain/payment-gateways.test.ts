import { describe, expect, test } from "vitest";
import { gatewayInputProblem, type GatewayInput } from "./payment-gateways";

// abateleg (ABA KHQR, matched from Telegram) is the only provider; ZeroGatePay (Thai banks only) left.
const live: GatewayInput = {
  provider: "abateleg",
  name: "ABA KHQR",
  mode: "live",
  apiKey: "mk_0123456789abcdef0123",
  apiSecret: "sk_0123456789abcdef0123456789abcdef",
  webhookSecret: "whsec_0123456789abcdef01234567",
  token: "",
  testers: "",
  minBaht: 0,
  maxBaht: 0,
  active: true,
  sort: 0,
};
const stored = { hasKey: true, hasSecret: true, hasWebhookSecret: true };

describe("gateway form", () => {
  test("accepts a complete live abateleg gateway", () => {
    expect(gatewayInputProblem(live, null)).toBeNull();
  });

  test("takes no gateway of a provider it does not know (ZeroGatePay left)", () => {
    expect(gatewayInputProblem({ ...live, provider: "zerogatepay" }, null)).toBe("provider");
    expect(gatewayInputProblem({ ...live, provider: "" }, null)).toBe("provider");
  });

  test("needs the webhook secret on a new abateleg gateway; blank keeps the stored one", () => {
    expect(gatewayInputProblem({ ...live, webhookSecret: "" }, null)).toBe("webhookSecret");
    expect(gatewayInputProblem({ ...live, webhookSecret: "short" }, null)).toBe("webhookSecret");
    expect(gatewayInputProblem({ ...live, webhookSecret: "" }, { ...stored, hasWebhookSecret: false })).toBe("webhookSecret");
    expect(gatewayInputProblem({ ...live, apiKey: "", apiSecret: "", webhookSecret: "" }, stored)).toBeNull();
  });

  test("abateleg has no sandbox keys: a sandbox gateway of it is refused", () => {
    expect(gatewayInputProblem({ ...live, mode: "sandbox", testers: "012345678" }, null)).toBe("keyMode");
  });

  test("checks the name, the mode, the keys and the limits", () => {
    expect(gatewayInputProblem({ ...live, name: "x" }, null)).toBe("name");
    expect(gatewayInputProblem({ ...live, mode: "test" }, null)).toBe("mode");
    expect(gatewayInputProblem({ ...live, apiKey: "" }, null)).toBe("key");
    expect(gatewayInputProblem({ ...live, apiSecret: "has space in it 0123" }, null)).toBe("secret");
    expect(gatewayInputProblem({ ...live, minBaht: 100, maxBaht: 10 }, null)).toBe("limits");
  });

  test("limits are dollars in whole cents: 0.10 is fine, a fraction of a cent is not", () => {
    expect(gatewayInputProblem({ ...live, minBaht: 0.1, maxBaht: 10_000 }, null)).toBeNull();
    expect(gatewayInputProblem({ ...live, minBaht: 0.29, maxBaht: 0 }, null)).toBeNull();
    expect(gatewayInputProblem({ ...live, minBaht: 0.105, maxBaht: 0 }, null)).toBe("limits");
    expect(gatewayInputProblem({ ...live, minBaht: -1, maxBaht: 0 }, null)).toBe("limits");
  });
});
