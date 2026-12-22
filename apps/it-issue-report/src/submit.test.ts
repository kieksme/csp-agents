import { beforeEach, describe, expect, it, vi } from "vitest";
import { type IssueInput, resetSubmitState, submitIssue } from "./submit.js";

const ENV = {
  ISSUE_WEBHOOK_URL: "https://it.example.test/api/issues",
  ISSUE_WEBHOOK_AUTH_TOKEN: "test-token",
} as NodeJS.ProcessEnv;

const base: IssueInput = {
  submissionId: "11111111-1111-4111-8111-111111111111",
  category: "Sonstiges",
  categoryDetail: "Teams",
  subject: "Teams-Team anlegen",
  urgency: "Medium",
  description: "Bitte ein Teams-Team anlegen.",
};

const ok = () => new Response(null, { status: 200 });
const log = vi.fn();

function deps(fetchImpl: typeof fetch, env = ENV) {
  return { env, fetchImpl, log, now: () => 1_700_000_000_000 };
}

beforeEach(() => {
  resetSubmitState();
  log.mockClear();
});

describe("submitIssue", () => {
  it("POSTs JSON with auth + idempotency headers", async () => {
    const fetchImpl = vi.fn(async () => ok());
    const result = await submitIssue(base, deps(fetchImpl));

    expect(result).toMatchObject({ success: true, status: 200 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe(ENV.ISSUE_WEBHOOK_URL);
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      Authorization: "Bearer test-token",
      "Idempotency-Key": base.submissionId,
    });
    expect(JSON.parse(init.body as string)).toMatchObject({
      id: base.submissionId,
      subject: base.subject,
      source: "chatgpt-mcp-app",
      submittedAt: "2023-11-14T22:13:20.000Z",
    });
  });

  it("fails without a valid endpoint", async () => {
    const fetchImpl = vi.fn();
    for (const url of [undefined, "", "ftp://x.test", "not a url"]) {
      const result = await submitIssue(
        base,
        deps(
          fetchImpl as unknown as typeof fetch,
          {
            ISSUE_WEBHOOK_URL: url,
          } as NodeJS.ProcessEnv,
        ),
      );
      expect(result.success).toBe(false);
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("does not send the same submissionId twice", async () => {
    const fetchImpl = vi.fn(async () => ok());
    await submitIssue(base, deps(fetchImpl));
    const second = await submitIssue(base, deps(fetchImpl));

    expect(second).toMatchObject({ success: true, duplicate: true });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("does not treat a failed submission as sent", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 400 }))
      .mockResolvedValueOnce(ok());
    const first = await submitIssue(base, deps(fetchImpl));
    const second = await submitIssue(base, deps(fetchImpl));

    expect(first).toMatchObject({ success: false, status: 400 });
    expect(second).toMatchObject({ success: true });
    expect(second.duplicate).toBeUndefined();
  });

  it("retries once on 5xx, but not on 4xx", async () => {
    const retried = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(ok());
    expect(await submitIssue(base, deps(retried))).toMatchObject({
      success: true,
    });
    expect(retried).toHaveBeenCalledTimes(2);

    resetSubmitState();
    const final = vi.fn(async () => new Response(null, { status: 422 }));
    expect(await submitIssue(base, deps(final))).toMatchObject({
      success: false,
      status: 422,
    });
    expect(final).toHaveBeenCalledTimes(1);
  });

  it("retries once on network errors, then reports unreachable", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const result = await submitIssue(base, deps(fetchImpl));

    expect(result).toMatchObject({ success: false });
    expect(result.message).toContain("nicht erreichbar");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("does not retry timeouts (first attempt may have arrived)", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new DOMException("timed out", "TimeoutError");
    });
    const result = await submitIssue(base, deps(fetchImpl));

    expect(result.message).toContain("Zeitüberschreitung");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rate limits submissions", async () => {
    const fetchImpl = vi.fn(async () => ok());
    const env = { ...ENV, ISSUE_RATE_LIMIT_PER_MINUTE: "2" } as NodeJS.ProcessEnv;
    const id = (n: number) => `11111111-1111-4111-8111-00000000000${n}`;

    const results = [];
    for (const n of [1, 2, 3]) {
      results.push(await submitIssue({ ...base, submissionId: id(n) }, deps(fetchImpl, env)));
    }

    expect(results.map((r) => r.success)).toEqual([true, true, false]);
    expect(results[2]?.message).toContain("Zu viele");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("sendet den Reporter aus dem Token im Payload, aber nicht im Log", async () => {
    const fetchImpl = vi.fn(async () => ok());
    await submitIssue(
      {
        ...base,
        reporter: { id: "oid-1", name: "Test Person", username: "test.person@example.test" },
      },
      deps(fetchImpl),
    );
    const [, init] = fetchImpl.mock.calls[0] as unknown as [URL, RequestInit];
    expect(JSON.parse(init.body as string).reporter).toEqual({
      id: "oid-1",
      name: "Test Person",
      username: "test.person@example.test",
    });
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).not.toContain("Test Person");
    expect(logged).not.toContain("test.person@example.test");
  });

  it("never logs ticket content", async () => {
    await submitIssue(
      { ...base, contact: "secret.person@example.test" },
      deps(vi.fn(async () => ok())),
    );
    const logged = JSON.stringify(log.mock.calls);

    expect(logged).toContain("it-issue.sent");
    expect(logged).not.toContain(base.subject);
    expect(logged).not.toContain(base.description);
    expect(logged).not.toContain("secret.person");
    expect(logged).not.toContain("test-token");
  });
});
