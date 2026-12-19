import { describe, expect, it } from "bun:test";
import app from "../src/index";

describe("gtu-paper-api (Hono Worker)", () => {
  it("returns health metadata with X-Backend-Id and CORS headers", async () => {
    const res = await app.request(
      "/api/health",
      { headers: { Origin: "https://gtu-paper-web.xyzsubdomain.workers.dev" } },
      { BACKEND_ID: "gtu-api-node-1" },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("x-backend-id")).toBe("gtu-api-node-1");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    const body = (await res.json()) as { status: string; backendId: string; framework: string };
    expect(body.status).toBe("ok");
    expect(body.backendId).toBe("gtu-api-node-1");
    expect(body.framework).toBe("hono");
  });

  it("rejects invalid course or subject codes with 400", async () => {
    const res = await app.request("/api/papers/INVALID/3150713");
    expect(res.status).toBe(400);
    const badSub = await app.request("/api/papers/BE/!!bad!!");
    expect(badSub.status).toBe(400);
  });

  it("rejects invalid PDF references with 400", async () => {
    const res = await app.request("/api/pdf/BE/3150713/BADSESSION");
    expect(res.status).toBe(400);
  });

  it("validates timetable query parameters", async () => {
    const res = await app.request("/api/timetable/semesters");
    expect(res.status).toBe(400);
    const res2 = await app.request("/api/timetable/search?exam=BE");
    expect(res2.status).toBe(400);
  });

  it("validates visitor UUID payload", async () => {
    const res = await app.request("/api/visitors", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ visitorId: "not-a-uuid" }),
    });
    expect(res.status).toBe(400);
  });
});
