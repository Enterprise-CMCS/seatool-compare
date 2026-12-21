const { run } = require("./report.cjs");

function createHandler(deps) {
  return async () => {
    if (!deps.enabled) throw new Error("Direct report sending is disabled");
    let phase = "loading sources";
    try {
      return await run({
        now: deps.now,
        load: deps.load,
        reserve: async (day) => {
          phase = "reserving report";
          return deps.reserve(day);
        },
        send: async (day, csv) => {
          phase = "sending report";
          return deps.send(day, csv);
        },
      });
    } catch {
      console.error(`Direct report failed while ${phase}`);
      throw new Error("Direct report failed");
    }
  };
}

module.exports = { createHandler };
