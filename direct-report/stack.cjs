const path = require("node:path");
const cdk = require("aws-cdk-lib");
const iam = require("aws-cdk-lib/aws-iam");
const lambda = require("aws-cdk-lib/aws-lambda");
const logs = require("aws-cdk-lib/aws-logs");
const s3 = require("aws-cdk-lib/aws-s3");
const sns = require("aws-cdk-lib/aws-sns");
const cloudwatch = require("aws-cdk-lib/aws-cloudwatch");
const actions = require("aws-cdk-lib/aws-cloudwatch-actions");
const scheduler = require("aws-cdk-lib/aws-scheduler");

const stages = {
  master: {
    account: "677829493285",
    schema: "MACPROTEST1",
    appianSecret: "appian/master/dbInfo", // pragma: allowlist secret
    seatoolSecret: "seatool/default/dbInfo", // pragma: allowlist secret
    subnets: [
      "subnet-078c2a277bd53f882",
      "subnet-0a233e589a6c82311",
      "subnet-069c26eb4fda15bf4",
    ],
    securityGroups: ["sg-089b7a95cc5bc8c09", "sg-0dd912b7b605b58fe"],
  },
  val: {
    account: "088925538735",
    schema: "MACPROVAL0",
    appianSecret: "appian/val/dbInfo", // pragma: allowlist secret
    seatoolSecret: "seatool/val/dbInfo", // pragma: allowlist secret
    subnets: [
      "subnet-0248f0afd01e642d5",
      "subnet-08475447991c7a47f",
      "subnet-0db5987771480a965",
    ],
    securityGroups: ["sg-0bcc58785305d6fbf", "sg-00e5e4e3b9dedff65"],
  },
};

class DirectReportStack extends cdk.Stack {
  constructor(scope, id, props) {
    const config = stages[props.stage];
    if (!config) throw new Error("Only master and val are supported");
    super(scope, id, {
      ...props,
      env: { account: config.account, region: "us-east-1" },
      synthesizer: new cdk.DefaultStackSynthesizer({ qualifier: "one" }),
    });
    const boundary = iam.ManagedPolicy.fromManagedPolicyArn(
      this,
      "Boundary",
      `arn:aws:iam::${config.account}:policy/cms-cloud-admin/developer-boundary-policy`
    );
    const roleOptions = {
      path: "/delegatedadmin/developer/",
      permissionsBoundary: boundary,
    };
    const role = new iam.Role(this, "ReportRole", {
      ...roleOptions,
      assumedBy: new iam.ServicePrincipal("lambda.amazonaws.com"),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName(
          "service-role/AWSLambdaVPCAccessExecutionRole"
        ),
      ],
    });
    const bucket = new s3.Bucket(this, "Reservations", {
      bucketName: `seatool-direct-reservations-${config.account}-${props.stage}-us-east-1`,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      versioned: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    bucket.grantPut(role, "reservations/*");
    const observerSecret = `compare/${props.stage}/direct-report-observer`; // pragma: allowlist secret
    role.addToPolicy(
      new iam.PolicyStatement({
        actions: ["secretsmanager:GetSecretValue"],
        resources: [
          config.appianSecret,
          config.seatoolSecret,
          observerSecret,
        ].map(
          (name) =>
            `arn:aws:secretsmanager:us-east-1:${config.account}:secret:${name}-??????`
        ),
      })
    );
    role.addToPolicy(
      new iam.PolicyStatement({
        actions: ["ses:SendRawEmail"],
        resources: [`arn:aws:ses:us-east-1:${config.account}:identity/*`],
      })
    );
    const fn = new lambda.Function(this, "Report", {
      runtime: lambda.Runtime.NODEJS_22_X,
      handler: "index.handler",
      code:
        props.code ||
        lambda.Code.fromAsset(path.join(__dirname, "runtime"), {
          exclude: ["test", "package-lock.json"],
        }),
      role,
      timeout: cdk.Duration.minutes(15),
      memorySize: 1024,
      reservedConcurrentExecutions: 1,
      environment: {
        APPIAN_SECRET: config.appianSecret,
        SEATOOL_SECRET: config.seatoolSecret,
        OBSERVER_SECRET: observerSecret,
        APPIAN_SCHEMA: config.schema,
        RESERVATION_BUCKET: bucket.bucketName,
        SENDING_ENABLED: "false",
        NODE_EXTRA_CA_CERTS: "/var/runtime/ca-cert.pem",
      },
    });
    const cfnFunction = fn.node.defaultChild;
    cfnFunction.vpcConfig = {
      subnetIds: config.subnets,
      securityGroupIds: config.securityGroups,
    };
    new logs.LogGroup(this, "ReportLogs", {
      logGroupName: `/aws/lambda/${fn.functionName}`,
      retention: logs.RetentionDays.THREE_MONTHS,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    new lambda.EventInvokeConfig(this, "InvokeConfig", {
      function: fn,
      retryAttempts: 0,
      maxEventAge: cdk.Duration.minutes(1),
    });
    const schedulerRole = new iam.Role(this, "SchedulerRole", {
      ...roleOptions,
      assumedBy: new iam.ServicePrincipal("scheduler.amazonaws.com"),
    });
    fn.grantInvoke(schedulerRole);
    new scheduler.CfnSchedule(this, "DailySchedule", {
      state: "DISABLED",
      scheduleExpression: "cron(30 8 * * ? *)",
      scheduleExpressionTimezone: "America/New_York",
      flexibleTimeWindow: { mode: "OFF" },
      target: {
        arn: fn.functionArn,
        roleArn: schedulerRole.roleArn,
        input: "{}",
        retryPolicy: { maximumEventAgeInSeconds: 60, maximumRetryAttempts: 0 },
      },
    });
    const topic = new sns.Topic(this, "Failures");
    const alarm = new cloudwatch.Alarm(this, "ReportErrors", {
      metric: fn.metricErrors({ period: cdk.Duration.minutes(5) }),
      threshold: 1,
      evaluationPeriods: 1,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    alarm.addAlarmAction(new actions.SnsAction(topic));
    new cdk.CfnOutput(this, "FailureTopicArn", { value: topic.topicArn });
  }
}

module.exports = { DirectReportStack };
