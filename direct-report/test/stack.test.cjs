const { test } = require("node:test");
const assert = require("node:assert/strict");
const cdk = require("aws-cdk-lib");
const lambda = require("aws-cdk-lib/aws-lambda");
const { Template, Match } = require("aws-cdk-lib/assertions");
const { DirectReportStack } = require("../stack.cjs");

for (const stage of ["master", "val"]) {
  test(`${stage} stack keeps reporting disabled and uses no comparison database`, () => {
    const app = new cdk.App();
    const template = Template.fromStack(
      new DirectReportStack(app, `test-${stage}`, {
        stage,
        code: lambda.Code.fromInline("exports.handler = async () => {};"),
      })
    );
    template.hasResourceProperties("AWS::Scheduler::Schedule", {
      State: "DISABLED",
      ScheduleExpression: "cron(30 8 * * ? *)",
      ScheduleExpressionTimezone: "America/New_York",
    });
    template.hasResourceProperties("AWS::Lambda::Function", {
      Environment: {
        Variables: Match.objectLike({ SENDING_ENABLED: "false" }),
      },
      Handler: "index.handler",
      VpcConfig: {
        SecurityGroupIds: Match.arrayWith([Match.stringLikeRegexp("^sg-")]),
        SubnetIds: Match.arrayWith([Match.stringLikeRegexp("^subnet-")]),
      },
    });
    template.resourceCountIs("AWS::DynamoDB::Table", 0);
    template.resourceCountIs("AWS::RDS::DBInstance", 0);
    template.hasResourceProperties("AWS::S3::Bucket", {
      BucketName: Match.stringLikeRegexp(
        `^seatool-direct-reservations-.*-${stage}-us-east-1$`
      ),
      VersioningConfiguration: { Status: "Enabled" },
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    });
  });
}

test("production is rejected", () => {
  assert.throws(
    () => new DirectReportStack(new cdk.App(), "prod", { stage: "production" })
  );
});
