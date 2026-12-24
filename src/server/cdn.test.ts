import { afterEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { cdnConfig, cdnDestroy, cdnSignature } = await import("./cdn");

describe("the image CDN", () => {
  test("reads Cloudinary's API environment variable", () => {
    expect(cdnConfig({ CLOUDINARY_URL: "cloudinary://123456789012345:abcdEFGH_ij@my-cloud" })).toEqual({ cloud: "my-cloud", key: "123456789012345", secret: "abcdEFGH_ij", folder: "wmg" });
    expect(cdnConfig({ CLOUDINARY_URL: "cloudinary://k:s@c", CLOUDINARY_FOLDER: "site-a" })?.folder).toBe("site-a");
    expect(cdnConfig({})).toBeNull();
    expect(cdnConfig({ CLOUDINARY_URL: "https://k:s@c" })).toBeNull();
    expect(cdnConfig({ CLOUDINARY_URL: "cloudinary://@c" })).toBeNull();
  });

  test("or its three parts, which wait for the cloud name before anything goes there", () => {
    const parts = { CLOUDINARY_API_KEY: "123456789012345", CLOUDINARY_API_SECRET: "abcdEFGH_ij" };
    expect(cdnConfig(parts)).toBeNull();
    expect(cdnConfig({ ...parts, CLOUDINARY_CLOUD_NAME: "my-cloud" })).toEqual({ cloud: "my-cloud", key: "123456789012345", secret: "abcdEFGH_ij", folder: "wmg" });
    expect(cdnConfig({ ...parts, CLOUDINARY_CLOUD_NAME: "bad name!" })).toBeNull();
  });

  describe("deleting a picture", () => {
    const saved = { ...process.env };
    afterEach(() => {
      process.env = { ...saved };
      vi.unstubAllGlobals();
    });
    const sent = () => {
      const fetch = vi.fn(async () => new Response(JSON.stringify({ result: "ok" }), { status: 200 }));
      vi.stubGlobal("fetch", fetch);
      return fetch;
    };
    const address = (folder: string) => `https://res.cloudinary.com/my-cloud/image/upload/v1712345678/${folder}/banner-3-ab12cd34ef56ab78.webp`;

    test("leaves another site's files alone when two sites share a Cloudinary account", async () => {
      process.env = { ...saved, CLOUDINARY_URL: "cloudinary://123456789012345:abcdEFGH_ij@my-cloud", CLOUDINARY_FOLDER: "" };
      const fetch = sent();
      await cdnDestroy(address("pussymobi"));
      expect(fetch).not.toHaveBeenCalled();
    });

    test("deletes its own", async () => {
      process.env = { ...saved, CLOUDINARY_URL: "cloudinary://123456789012345:abcdEFGH_ij@my-cloud", CLOUDINARY_FOLDER: "" };
      const fetch = sent();
      await cdnDestroy(address("wmg"));
      expect(fetch).toHaveBeenCalledTimes(1);
      const body = (fetch.mock.calls[0] as unknown as [string, { body: FormData }])[1].body;
      expect(body.get("public_id")).toBe("wmg/banner-3-ab12cd34ef56ab78");
    });
  });

  test("signs requests the way Cloudinary documents it", () => {
    // Example from Cloudinary's "Generating authentication signatures" guide.
    expect(cdnSignature({ eager: "w_400,h_300,c_pad|w_260,h_200,c_crop", public_id: "sample_image", timestamp: 1315060510 }, "abcd")).toBe("bfd09f95f331f558cbd1320e67aa8d488770583e");
  });
});
