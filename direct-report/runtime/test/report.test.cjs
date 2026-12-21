const { test } = require("node:test");
const assert = require("node:assert/strict");
const { compare, formatCsv, run } = require("../report.cjs");

const row = (spa, date, overrides = {}) => ({
  SPA_ID: spa,
  SBMSSN_DATE: date,
  CRNT_STUS: "Submitted",
  IS_CRNT_VRSN: "Y",
  SBMSSN_TYPE: "Official",
  SPA_PCKG_ID: `${spa}O`,
  ...overrides,
});

test("compares all ages, deduplicates SPAs and uses Eastern calendar days", () => {
  const rows = [
    row(" ca-23-001 ", "2025-01-01"),
    row("CA-23-001", "2025-01-05"),
    row("NY-23-002", "2026-12-16"),
    row("PA-23-003", "2026-12-16"),
    row("MD-23-004", "2026-12-16", { IS_CRNT_VRSN: "N" }),
    row("VA-23-005", "2026-12-16", { SBMSSN_TYPE: "draft" }),
    row("FL-23-006", "2026-12-16", { SPA_PCKG_ID: "FL-23-006D" }),
    row("TX-23-007", "2026-12-16", { CRNT_STUS: "Draft" }),
  ];
  assert.deepEqual(
    compare(rows, ["ny-23-002"], new Date("2026-12-17T13:30:00Z")),
    [
      { spa: "CA-23-001", date: "2025-01-01", days: 715 },
      { spa: "PA-23-003", date: "2026-12-16", days: 1 },
    ]
  );
});

test("rejects malformed or future dates for otherwise eligible rows", () => {
  for (const date of [null, "2026-02-30", "2026-12-18"]) {
    assert.throws(() =>
      compare([row("CA-1", date)], [], new Date("2026-12-17T13:30:00Z"))
    );
  }
});

test("rejects malformed eligibility fields rather than producing a false empty report", () => {
  for (const overrides of [
    { CRNT_STUS: undefined },
    { IS_CRNT_VRSN: 1 },
    { SBMSSN_TYPE: {} },
    { SPA_PCKG_ID: 123 },
  ]) {
    assert.throws(() =>
      compare(
        [row("CA-1", "2026-12-16", overrides)],
        [],
        new Date("2026-12-17T13:30:00Z")
      )
    );
  }
});

test("produces a valid CSV with formula-safe fields", () => {
  assert.equal(
    formatCsv([{ spa: '=x,"y"', date: "2026-12-16", days: 1 }]),
    'SPA number,Submitted date,Days awaiting SEA Tool\r\n"\'=x,""y""",2026-12-16,1\r\n'
  );
  assert.equal(
    formatCsv([]),
    "SPA number,Submitted date,Days awaiting SEA Tool\r\n"
  );
});

test("query failure does not reserve or send", async () => {
  let reserved = false;
  await assert.rejects(
    run({
      now: () => new Date("2026-12-17T13:30:00Z"),
      load: async () => {
        throw new Error("query failed");
      },
      reserve: async () => {
        reserved = true;
      },
      send: async () => assert.fail("must not send"),
    })
  );
  assert.equal(reserved, false);
});

test("reservation prevents repeated sends, including after an ambiguous send failure", async () => {
  let reserved = false;
  let sends = 0;
  const deps = {
    now: () => new Date("2026-12-17T13:30:00Z"),
    load: async () => ({ appian: [], seatool: [] }),
    reserve: async () => {
      if (reserved) return false;
      reserved = true;
      return true;
    },
    send: async () => {
      sends++;
      throw new Error("unknown outcome");
    },
  };
  await assert.rejects(run(deps));
  assert.equal(await run(deps), "already-reserved");
  assert.equal(sends, 1);
});

test("sends a healthy empty report only after both source queries succeed", async () => {
  let output;
  const result = await run({
    now: () => new Date("2026-12-17T13:30:00Z"),
    load: async () => ({ appian: [], seatool: [] }),
    reserve: async () => true,
    send: async (day, csv) => {
      output = { day, csv };
    },
  });
  assert.equal(result, "sent");
  assert.deepEqual(output, {
    day: "2026-12-17",
    csv: "SPA number,Submitted date,Days awaiting SEA Tool\r\n",
  });
});
