const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createDelivery } = require("../delivery.cjs");

class Command {
  constructor(input) {
    this.input = input;
  }
}

test("reserves atomically and treats only a precondition failure as an existing reservation", async () => {
  let command;
  const delivery = createDelivery({
    s3: {
      send: async (value) => {
        command = value;
      },
    },
    PutObjectCommand: Command,
    bucket: "reservations",
  });
  assert.equal(await delivery.reserve("2026-12-17"), true);
  assert.equal(command.input.IfNoneMatch, "*");
  assert.equal(command.input.Key, "reservations/2026-12-17");
  const duplicate = createDelivery({
    s3: {
      send: async () => {
        throw { $metadata: { httpStatusCode: 412 } };
      },
    },
    PutObjectCommand: Command,
  });
  assert.equal(await duplicate.reserve("2026-12-17"), false);
  const failure = createDelivery({
    s3: {
      send: async () => {
        throw new Error("unavailable");
      },
    },
    PutObjectCommand: Command,
  });
  await assert.rejects(failure.reserve("2026-12-17"));
});
