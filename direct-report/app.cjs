const cdk = require("aws-cdk-lib");
const { DirectReportStack } = require("./stack.cjs");

const app = new cdk.App();
const stage = app.node.tryGetContext("stage") || "master";
new DirectReportStack(app, `seatool-direct-report-${stage}`, { stage });
