import { describe, expect, it } from "vitest";
import { validatePassword } from "./_core/password";

describe("şifrə qaydaları", () => {
  it("geniş simvol dəstini qəbul edir", () => {
    for (const pw of ["Salam12345!", "Salam12345.", "Salam12345-", "Salam12345_", "Salam12345@", "Salam12345*", "Salam12345?"]) {
      expect(validatePassword(pw), pw).toBeNull();
    }
  });

  it("simvolsuz şifrəni rədd edir; Azərbaycan hərfləri və boşluq simvol sayılmır", () => {
    expect(validatePassword("Salam123456")).toMatch(/simvol/);
    expect(validatePassword("Salamə123456")).toMatch(/simvol/);
    expect(validatePassword("Salam 123456")).toMatch(/simvol/);
  });

  it("digər qaydalar dəyişməyib", () => {
    expect(validatePassword("Sa1!")).toMatch(/10 simvol/);
    expect(validatePassword("SALAM12345!")).toMatch(/kiçik hərf/);
    expect(validatePassword("salam12345!")).toMatch(/böyük hərf/);
    expect(validatePassword("Salamsalam!")).toMatch(/rəqəm/);
  });
});
