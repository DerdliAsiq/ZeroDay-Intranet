import { describe, expect, it } from "vitest";
import { createLatestQueue } from "../client/src/lib/latestQueue";

// Hər göndərməni əl ilə bitirmək üçün: cavablar istənilən anda "gəlir".
function manualSender() {
  const sent: string[] = [];
  const finish: (() => void)[] = [];
  const send = (key: string, value: string) => {
    sent.push(`${key}=${value}`);
    return new Promise<void>((resolve, reject) => {
      finish.push(value === "xeta" ? () => reject(new Error("x")) : resolve);
    });
  };
  return { sent, finish, send };
}
const tick = () => new Promise(r => setTimeout(r, 0));

describe("createLatestQueue", () => {
  it("bir açar üçün eyni anda tək sorğu gedir və yalnız son dəyər göndərilir", async () => {
    const { sent, finish, send } = manualSender();
    const q = createLatestQueue(send);
    q.push("q1", "A");
    q.push("q1", "B");
    q.push("q1", "C");
    q.push("q2", "X"); // başqa sual gözləmir
    expect(sent).toEqual(["q1=A", "q2=X"]);
    expect(q.pending("q1")).toBe(true);
    finish[0]();
    await tick();
    expect(sent).toEqual(["q1=A", "q2=X", "q1=C"]);
    expect(q.pending("q1")).toBe(false);
  });

  it("idle bütün növbə boşalanda bitir; xəta növbəni dayandırmır", async () => {
    const { sent, finish, send } = manualSender();
    const q = createLatestQueue(send);
    q.push("q1", "xeta");
    q.push("q1", "B");
    let idle = false;
    void q.idle().then(() => (idle = true));
    finish[0]();
    await tick();
    expect(sent).toEqual(["q1=xeta", "q1=B"]);
    expect(idle).toBe(false);
    finish[1]();
    await tick();
    expect(idle).toBe(true);
  });
});
