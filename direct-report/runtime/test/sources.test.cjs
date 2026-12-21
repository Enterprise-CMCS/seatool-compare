const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadSources } = require("../sources.cjs");

const config = {
  appian: {
    ip: "oracle.example",
    port: 1521,
    db: "ORCL",
    schema: "MACPROTEST1",
    user: "reader",
    password: "secret", // pragma: allowlist secret
  },
  seatool: {
    ip: "sql.example",
    port: 1433,
    user: "reader",
    password: "secret", // pragma: allowlist secret
  },
};

test("reads every Oracle result batch and SQL Server IDs with verified TLS", async () => {
  let fetches = 0;
  let oracleClosed = false;
  let sqlClosed = false;
  let sqlConfig;
  const resultSet = {
    getRows: async () => (++fetches === 1 ? [{ SPA_ID: "a" }] : []),
    close: async () => {},
  };
  const oracle = {
    OUT_FORMAT_OBJECT: 1,
    getConnection: async () => ({
      execute: async (query) => {
        assert.match(query, /^SELECT /);
        assert.match(query, /MACPROTEST1\.MCP_SPA_PCKG/);
        return { resultSet };
      },
      close: async () => {
        oracleClosed = true;
      },
    }),
  };
  class ConnectionPool {
    constructor(options) {
      sqlConfig = options;
    }
    async connect() {}
    request() {
      return {
        query: async (query) => {
          assert.equal(query, "SELECT ID_NUMBER FROM dbo.State_Plan");
          return { recordset: [{ ID_NUMBER: "a" }] };
        },
      };
    }
    async close() {
      sqlClosed = true;
    }
  }
  assert.deepEqual(await loadSources(config, oracle, { ConnectionPool }), {
    appian: [{ SPA_ID: "a" }],
    seatool: ["a"],
  });
  assert.equal(sqlConfig.options.encrypt, true);
  assert.equal(sqlConfig.options.trustServerCertificate, false);
  assert.equal(oracleClosed, true);
  assert.equal(sqlClosed, true);
});

test("propagates source failures and closes the connection", async () => {
  let closed = false;
  const oracle = {
    getConnection: async () => ({
      execute: async () => {
        throw new Error("source failure");
      },
      close: async () => {
        closed = true;
      },
    }),
  };
  await assert.rejects(loadSources(config, oracle, {}), /source failure/);
  assert.equal(closed, true);
});

test("rejects unapproved Oracle schemas before connecting", async () => {
  await assert.rejects(
    loadSources(
      {
        ...config,
        appian: { ...config.appian, schema: "X; DELETE FROM X" },
      },
      {},
      {}
    )
  );
});
