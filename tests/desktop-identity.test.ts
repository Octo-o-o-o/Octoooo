import { createHmac, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { owner, r6Gateway } from "./helpers/r6-gateway.js";

describe("local desktop identity proof", () => {
  it("proves the configured instance without sending a bearer credential", async () => {
    const fixture = await r6Gateway();
    try {
      const challenge = randomBytes(32).toString("hex");
      const response = await fetch(`${fixture.url}/v1/local/identity?challenge=${challenge}`);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      const body = await response.json() as { proof: string };
      expect(body).toEqual({ proof: createHmac("sha256", owner).update(`anyvia-desktop-v1:${challenge}`).digest("hex") });
      expect(body.proof).not.toBe(createHmac("sha256", "another-instance").update(`anyvia-desktop-v1:${challenge}`).digest("hex"));
      expect((await fetch(`${fixture.url}/v1/local/identity?challenge=short`)).status).toBe(400);
      expect((await fetch(`${fixture.url}/v1/local/identity?challenge=${challenge}`, { headers: { Origin: "https://untrusted.example" } })).status).toBe(403);
    } finally { await fixture.close(); }
  });
});
