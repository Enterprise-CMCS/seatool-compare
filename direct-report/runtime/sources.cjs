function requiredString(value) {
  if (typeof value !== "string" || !value.trim())
    throw new Error("Invalid source configuration");
  return value;
}

function portNumber(value) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Invalid source configuration");
  return port;
}

async function loadSources(config, oracle, sql) {
  const a = config.appian;
  const s = config.seatool;
  if (!["MACPROTEST1", "MACPROVAL0"].includes(a.schema))
    throw new Error("Invalid Appian schema");
  const host = requiredString(a.ip);
  const sid = requiredString(a.db);
  if (!/^[\w.-]+$/.test(host) || !/^[\w.-]+$/.test(sid))
    throw new Error("Invalid source configuration");
  const port = portNumber(a.port);
  const connection = await oracle.getConnection({
    user: requiredString(a.user),
    password: requiredString(a.password),
    connectString: `(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=${host})(PORT=${port}))(CONNECT_DATA=(SID=${sid})))`,
  });
  let appian;
  try {
    const result = await connection.execute(
      `SELECT SPA_ID, SPA_PCKG_ID, CRNT_STUS, IS_CRNT_VRSN, SBMSSN_TYPE, TO_CHAR(SBMSSN_DATE, 'YYYY-MM-DD') AS SBMSSN_DATE FROM ${a.schema}.MCP_SPA_PCKG`,
      [],
      { resultSet: true, outFormat: oracle.OUT_FORMAT_OBJECT }
    );
    try {
      appian = [];
      for (;;) {
        const batch = await result.resultSet.getRows(1000);
        if (!batch.length) break;
        appian.push(...batch);
      }
    } finally {
      await result.resultSet.close();
    }
  } finally {
    await connection.close();
  }
  const pool = new sql.ConnectionPool({
    server: requiredString(s.ip),
    port: portNumber(s.port),
    user: requiredString(s.user),
    password: requiredString(s.password),
    database: "SEA",
    connectionTimeout: 30000,
    requestTimeout: 120000,
    options: { encrypt: true, trustServerCertificate: false },
  });
  try {
    await pool.connect();
    const result = await pool
      .request()
      .query("SELECT ID_NUMBER FROM dbo.State_Plan");
    if (!Array.isArray(result.recordset))
      throw new Error("Invalid SEA Tool result");
    return { appian, seatool: result.recordset.map((row) => row.ID_NUMBER) };
  } finally {
    await pool.close();
  }
}

module.exports = { loadSources };
