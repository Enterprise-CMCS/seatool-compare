const DAY_MS = 86400000;
const easternDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function dateNumber(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error("Invalid submission date");
  }
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  if (
    !Number.isFinite(timestamp) ||
    new Date(timestamp).toISOString().slice(0, 10) !== value
  ) {
    throw new Error("Invalid submission date");
  }
  return timestamp;
}

function normalizeId(value) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error("Invalid SPA number");
  }
  return value.trim().toUpperCase();
}

function compare(appian, seatool, now) {
  if (!Array.isArray(appian) || !Array.isArray(seatool))
    throw new Error("Invalid source results");
  const today = dateNumber(easternDate.format(now));
  const present = new Set(seatool.filter((id) => id !== null).map(normalizeId));
  const missing = new Map();
  for (const record of appian) {
    if (!record || typeof record !== "object")
      throw new Error("Invalid Appian row");
    for (const field of [
      "CRNT_STUS",
      "IS_CRNT_VRSN",
      "SBMSSN_TYPE",
      "SPA_PCKG_ID",
    ]) {
      if (record[field] !== null && typeof record[field] !== "string") {
        throw new Error("Invalid Appian eligibility field");
      }
    }
    if (
      record.CRNT_STUS !== "Submitted" ||
      record.IS_CRNT_VRSN !== "Y" ||
      typeof record.SBMSSN_TYPE !== "string" ||
      record.SBMSSN_TYPE.toLowerCase() !== "official" ||
      typeof record.SPA_PCKG_ID !== "string" ||
      !record.SPA_PCKG_ID.toLowerCase().endsWith("o")
    )
      continue;
    const spa = normalizeId(record.SPA_ID);
    const submitted = dateNumber(record.SBMSSN_DATE);
    if (submitted > today) throw new Error("Future submission date");
    if (present.has(spa)) continue;
    const previous = missing.get(spa);
    if (!previous || submitted < previous.submitted) {
      missing.set(spa, {
        spa,
        date: record.SBMSSN_DATE,
        days: (today - submitted) / DAY_MS,
        submitted,
      });
    }
  }
  return [...missing.values()]
    .sort((a, b) => a.spa.localeCompare(b.spa))
    .map(({ spa, date, days }) => ({ spa, date, days }));
}

function csvCell(value) {
  let text = String(value);
  if (/^[\s]*[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function formatCsv(rows) {
  const lines = ["SPA number,Submitted date,Days awaiting SEA Tool"];
  for (const row of rows)
    lines.push([row.spa, row.date, row.days].map(csvCell).join(","));
  return `${lines.join("\r\n")}\r\n`;
}

async function run({ load, reserve, send, now }) {
  const { appian, seatool } = await load();
  const instant = now();
  const day = easternDate.format(instant);
  const csv = formatCsv(compare(appian, seatool, instant));
  if (!(await reserve(day))) return "already-reserved";
  await send(day, csv);
  return "sent";
}

module.exports = { compare, formatCsv, run };
