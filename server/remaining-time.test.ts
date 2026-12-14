import { describe, expect, it } from "vitest";
import { remainingMs } from "../client/src/lib/dates";

describe("remainingMs", () => {
  const server = new Date("2026-12-14T12:00:00Z");
  const deadline = new Date("2026-12-14T13:00:00Z");

  it("brauzer saatı səhv olsa da qalan vaxt server saatına görə hesablanır", () => {
    const received = server.getTime() + 4 * 3600_000; // saat 4 saat irəlidədir
    expect(remainingMs(deadline, server, received, received)).toBe(3600_000);
    expect(remainingMs(deadline, server, received, received + 60_000)).toBe(
      3540_000
    );
  });

  it("cavabdan əvvəlki 'now' vaxtı artırmır", () => {
    const received = server.getTime();
    expect(remainingMs(deadline, server, received, received - 5_000)).toBe(
      3600_000
    );
  });
});
