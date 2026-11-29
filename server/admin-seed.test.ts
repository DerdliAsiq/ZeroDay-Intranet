import { describe, expect, it } from "vitest";
import { adminSeedPasswordProblem } from "./_core/password";

describe("admin seed password", () => {
  it("rejects the .env.example placeholder", () => {
    expect(adminSeedPasswordProblem("degistir-bunu-123")).not.toBeNull();
  });
  it("rejects passwords that fail the policy", () => {
    expect(adminSeedPasswordProblem("short")).not.toBeNull();
    expect(adminSeedPasswordProblem("alllowercase123@")).not.toBeNull();
  });
  it("accepts a strong password", () => {
    expect(adminSeedPasswordProblem("Str0ng#AdminPass")).toBeNull();
  });
});
