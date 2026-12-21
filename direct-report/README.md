# Direct Appian / SEA Tool observer

This independent, nonproduction-only CDK service reads the source databases
directly. It does not use Kafka or a comparison database and does not change
the existing individual reminders. Its pipeline validates on relevant pushes;
deployment is a separate manual workflow. Both the schedule and sending are
hard-disabled. Do not enable either or send a report without separate approval.
Production is not supported by this stack or workflow.

The report includes current-version, Submitted, Official Appian packages whose
package ID ends in `o`, case-insensitively, and whose SPA number is absent
from SEA Tool. There is no 201-day cutoff and no minimum waiting period.
SPA numbers are trimmed, compared case-insensitively and deduplicated; the
oldest eligible submission date is used. Days are Eastern calendar days. A
successful empty comparison produces a header-only CSV. Invalid eligible dates
or source errors fail the run rather than producing a misleading empty report.
The source queries run sequentially, not in a cross-database snapshot; changes
between reads can affect the result. Review completeness before enabling.

## Security and operations

* The read-only connector secrets are `appian/master/dbInfo` and
  `seatool/default/dbInfo` in dev, and `appian/val/dbInfo` and
  `seatool/val/dbInfo` in val. Credentials are fetched at runtime.
* SEA Tool uses encrypted SQL Server connections with certificate validation
  and Lambda's Amazon CA bundle. Direct dev and val reads were verified from
  the developer environment; Lambda networking and its CA bundle still need
  separate validation after an approved deployment.
* Appian uses the existing Oracle connector endpoint and non-TLS port. Its
  inspected option groups did not require TLS or native network encryption.
  **This connection is not verified encrypted:** credentials and data may be
  exposed in transit. No Appian database or network setting is changed here.
* The Lambda attaches the existing connector security groups and private
  subnets without changing their rules. Reachability, IAM boundaries, AWS
  service endpoints and the CDK bootstrap deployment role still need
  verification in the deployed environment.
* Configure a separate Secrets Manager secret named
  `compare/<master|val>/direct-report-observer` with `sourceEmail` and `to`
  (an array of observer email addresses). Use a verified SES sender, approved
  recipients and the default Secrets Manager KMS key. Do not use the legacy
  reminder recipient list. Creating this secret and activating reporting are
  separate operational actions, not performed by this pipeline.
* The failure SNS topic has no subscriptions by default. Subscribe an
  appropriate operator and test alerting before activation. Lambda errors
  trigger a CloudWatch alarm; scheduler delivery and missed daily completion
  also require operational monitoring. Logs contain only generic failure
  phases, not credentials, SQL results or package data.

The schedule is 8:30 a.m. `America/New_York`, including daylight-saving time.
Before SES is called, a conditional S3 write reserves that Eastern date.
Reservations are durable, contain no package data, and are not automatically
deleted. The retained bucket has a stable name; after stack deletion it must
be imported rather than silently replaced. SES retries are disabled. This is
**at-most-once**, not exactly-once:
a crash or ambiguous SES response can leave a reserved day without a known
delivery. Investigate SES and alarm evidence before any manual recovery; never
automatically delete a reservation or retry an ambiguous send. An operator must
obtain approval before any report email, including a recovery send.

## Validate and deploy

Using Node 22:

```sh
npm ci --ignore-scripts --prefix direct-report
npm ci --ignore-scripts --prefix direct-report/runtime
npm test --prefix direct-report
npm run synth --prefix direct-report -- --context stage=master --quiet
npm run synth --prefix direct-report -- --context stage=val --quiet
```

The `Direct discrepancy report` GitHub workflow can be manually dispatched
from `master` to deploy the selected nonproduction stack, still disabled. It
uses the existing environment OIDC role and the existing `one` CDK bootstrap
qualifier. A normal push does not deploy this stack. The repository's separate
legacy master deployment and val release-PR workflows are unaffected.
