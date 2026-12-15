import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./_core/auth", async importOriginal => {
  const mod = await importOriginal<typeof import("./_core/auth")>();
  return { ...mod, authenticateRequest: vi.fn() };
});
vi.mock("./db", async importOriginal => {
  const mod = await importOriginal<typeof import("./db")>();
  return {
    ...mod,
    getUserSpecialtyIds: vi.fn(),
    getBadgeImage: vi.fn(),
    hasBadgeAward: vi.fn(),
  };
});

import type { Request, Response } from "express";
import { authenticateRequest } from "./_core/auth";
import { badgeImageHandler, parseBadgePng } from "./badgeImage";
import * as db from "./db";
import { fakePng, pngDataUrl } from "./pngFixture";

describe("rozet şəkli — yoxlama", () => {
  it("düzgün PNG qəbul olunur və xam bayt qaytarır", () => {
    const png = fakePng();
    expect(parseBadgePng(pngDataUrl(png))?.equals(png)).toBe(true);
  });

  it.each([
    ["JPEG", `data:image/jpeg;base64,${fakePng().toString("base64")}`],
    [
      "SVG",
      `data:image/svg+xml;base64,${Buffer.from("<svg onload=x>").toString("base64")}`,
    ],
    ["data olmayan", "javascript:alert(1)"],
    ["PNG adı ilə mətn", pngDataUrl(Buffer.from("salam dünya"))],
    ["boş", "data:image/png;base64,"],
    ["base64 olmayan", "data:image/png;base64,@@@@"],
    ["çox geniş", pngDataUrl(fakePng(600, 256))],
    ["çox hündür", pngDataUrl(fakePng(256, 600))],
    ["sıfır ölçü", pngDataUrl(fakePng(0, 0))],
    ["çox böyük fayl", pngDataUrl(fakePng(256, 256, 160_000))],
  ])("%s rədd edilir", (_label, value) => {
    expect(parseBadgePng(value)).toBeNull();
  });

  it("150 KB-a qədər olan fayl qəbul olunur", () => {
    expect(
      parseBadgePng(pngDataUrl(fakePng(256, 256, 100_000)))
    ).not.toBeNull();
  });
});

type Res = {
  statusCode: number;
  headers: Record<string, string>;
  body?: Buffer;
};
function run(id: string) {
  const out: Res = { statusCode: 200, headers: {} };
  const res = {
    status(code: number) {
      out.statusCode = code;
      return res;
    },
    set(h: Record<string, string>) {
      Object.assign(out.headers, h);
      return res;
    },
    end(body?: Buffer) {
      out.body = body;
      return res;
    },
  };
  return badgeImageHandler(
    { params: { id } } as unknown as Request,
    res as unknown as Response
  ).then(() => out);
}

const IMAGE = fakePng().toString("base64");
const as = (role: string, id = 2) =>
  vi.mocked(authenticateRequest).mockResolvedValue({ id, role } as never);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.getBadgeImage).mockResolvedValue({
    id: 4,
    specialtyId: 7,
    imageData: IMAGE,
  });
  vi.mocked(db.hasBadgeAward).mockResolvedValue(true);
  vi.mocked(db.getUserSpecialtyIds).mockResolvedValue([7]);
});

describe("rozet şəkli — ünvan", () => {
  it("girişsiz 401 verir", async () => {
    vi.mocked(authenticateRequest).mockRejectedValue(new Error("no"));
    expect((await run("4")).statusCode).toBe(401);
  });

  it("rozeti olan tələbəyə PNG, saxlama və təhlükəsizlik başlıqları ilə verilir", async () => {
    as("student");
    const out = await run("4");
    expect(out.statusCode).toBe(200);
    expect(out.body?.equals(fakePng())).toBe(true);
    expect(out.headers["Content-Type"]).toBe("image/png");
    expect(out.headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(out.headers["Cache-Control"]).toContain("private");
    expect(db.hasBadgeAward).toHaveBeenCalledWith(2, 4);
  });

  it("rozeti olmayan tələbə üçün 404", async () => {
    as("student");
    vi.mocked(db.hasBadgeAward).mockResolvedValue(false);
    expect((await run("4")).statusCode).toBe(404);
  });

  it("mentor öz ixtisasındakı və ümumi rozetin şəklini görür", async () => {
    as("mentor", 3);
    expect((await run("4")).statusCode).toBe(200);
    vi.mocked(db.getBadgeImage).mockResolvedValue({
      id: 4,
      specialtyId: null,
      imageData: IMAGE,
    });
    expect((await run("4")).statusCode).toBe(200);
  });

  it("başqa ixtisasın mentoru üçün 404", async () => {
    as("mentor", 3);
    vi.mocked(db.getUserSpecialtyIds).mockResolvedValue([8]);
    expect((await run("4")).statusCode).toBe(404);
  });

  it("admin hamısını görür", async () => {
    as("admin", 1);
    vi.mocked(db.getUserSpecialtyIds).mockResolvedValue([]);
    expect((await run("4")).statusCode).toBe(200);
  });

  it("şəkli olmayan rozet və səhv nömrə üçün 404", async () => {
    as("admin", 1);
    vi.mocked(db.getBadgeImage).mockResolvedValue({
      id: 4,
      specialtyId: 7,
      imageData: null,
    });
    expect((await run("4")).statusCode).toBe(404);
    expect((await run("abc")).statusCode).toBe(404);
    expect((await run("-3")).statusCode).toBe(404);
  });
});
