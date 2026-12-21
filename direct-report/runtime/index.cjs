const { S3Client, PutObjectCommand } = require("@aws-sdk/client-s3");
const {
  SecretsManagerClient,
  GetSecretValueCommand,
} = require("@aws-sdk/client-secrets-manager");
const { SESClient, SendRawEmailCommand } = require("@aws-sdk/client-ses");
const nodemailer = require("nodemailer");
const oracle = require("oracledb");
const sql = require("mssql");
const { loadSources } = require("./sources.cjs");
const { createHandler } = require("./handler-core.cjs");
const { createDelivery } = require("./delivery.cjs");

const secrets = new SecretsManagerClient();
const s3 = new S3Client();
const ses = new SESClient({ maxAttempts: 1 });
let mailConfig;

async function getSecret(id) {
  const result = await secrets.send(
    new GetSecretValueCommand({ SecretId: id })
  );
  if (!result.SecretString) throw new Error("Secret is missing");
  return JSON.parse(result.SecretString);
}

function validAddress(value) {
  return (
    typeof value === "string" &&
    /^[^<>\s@,;]+@[^<>\s@,;]+\.[^<>\s@,;]+$/.test(value)
  );
}

async function load() {
  const [appian, seatool, observer] = await Promise.all([
    getSecret(process.env.APPIAN_SECRET),
    getSecret(process.env.SEATOOL_SECRET),
    getSecret(process.env.OBSERVER_SECRET),
  ]);
  if (
    typeof appian.schema !== "string" ||
    appian.schema.toUpperCase() !== process.env.APPIAN_SCHEMA ||
    !validAddress(observer.sourceEmail) ||
    !Array.isArray(observer.to) ||
    observer.to.length === 0 ||
    !observer.to.every(validAddress)
  ) {
    throw new Error("Invalid report configuration");
  }
  appian.schema = process.env.APPIAN_SCHEMA;
  mailConfig = observer;
  return loadSources({ appian, seatool }, oracle, sql);
}

async function send(day, csv) {
  const transport = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
  });
  const message = await transport.sendMail({
    from: mailConfig.sourceEmail,
    to: mailConfig.to,
    subject: `Appian and SEA Tool discrepancies - ${day}`,
    text: "The attached CSV lists submitted SPAs awaiting SEA Tool.",
    attachments: [
      {
        filename: `discrepancies-${day}.csv`,
        content: csv,
        contentType: "text/csv",
      },
    ],
  });
  await ses.send(
    new SendRawEmailCommand({ RawMessage: { Data: message.message } })
  );
}

exports.handler = createHandler({
  enabled: process.env.SENDING_ENABLED === "true",
  now: () => new Date(),
  load,
  reserve: createDelivery({
    s3,
    PutObjectCommand,
    bucket: process.env.RESERVATION_BUCKET,
  }).reserve,
  send,
});
