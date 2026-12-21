const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHandler } = require("../handler-core.cjs");

test("disabled handler cannot query or send", async () => {
  const handler = createHandler({
    enabled: false,
    load: async () => assert.fail("must not query"),
    reserve: async () => assert.fail("must not reserve"),
    send: async () => assert.fail("must not send"),
  });
  await assert.rejects(handler(), /disabled/);
});

test("handler sanitizes errors that could contain credentials or package data", async () => {
  const handler = createHandler({
    enabled: true,
    now: () => new Date(),
    load: async () => {
      throw new Error("sensitive source data");
    },
  });

  await assert.rejects(handler(), (error) => {
    assert.equal(error.message, "Direct report failed");
    assert.equal(error.cause, undefined);
    return true;
  });
});

test("packaged Lambda entry point loads and is disabled by default", async () => {
  const { handler } = await import("../index.mjs");
  await assert.rejects(handler(), /disabled/);
});
