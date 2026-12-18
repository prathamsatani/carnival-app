// One stack for the whole party app (SPEC section 11): `npm run deploy` builds it, `npm run destroy` tears it down
// (RDS takes a final snapshot on the way out).
import path from "node:path";
import {
  App, CfnOutput, Duration, RemovalPolicy, Stack, type StackProps,
  aws_certificatemanager as acm, aws_cloudwatch as cw, aws_cloudwatch_actions as cwActions, aws_ec2 as ec2,
  aws_ecs as ecs, aws_ecs_patterns as patterns, aws_elasticloadbalancingv2 as elbv2, aws_logs as logs, aws_rds as rds,
  aws_route53 as route53, aws_secretsmanager as sm, aws_sns as sns, aws_sns_subscriptions as subs, aws_budgets as budgets,
} from "aws-cdk-lib";
import { Platform } from "aws-cdk-lib/aws-ecr-assets";
import type { Construct } from "constructs";

type Config = {
  domainName: string;       // e.g. party.example.com
  hostedZoneId: string;     // the existing Route 53 zone the domain sits in
  hostedZoneName: string;   // e.g. example.com
  sparshUrl?: string;
  sparshEventId?: string;
  alertEmail?: string;      // alarms and the $50 budget alert go here
};

class PartyStack extends Stack {
  constructor(scope: Construct, id: string, cfg: Config, props?: StackProps) {
    super(scope, id, props);

    // Public subnets for the tasks (no NAT gateway to pay for), isolated subnets for the database.
    const vpc = new ec2.Vpc(this, "Vpc", {
      maxAzs: 2, natGateways: 0,
      subnetConfiguration: [
        { name: "public", subnetType: ec2.SubnetType.PUBLIC },
        { name: "db", subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      ],
    });

    const db = new rds.DatabaseInstance(this, "Db", {
      engine: rds.DatabaseInstanceEngine.postgres({ version: rds.PostgresEngineVersion.VER_17 }),
      instanceType: ec2.InstanceType.of(ec2.InstanceClass.BURSTABLE4_GRAVITON, ec2.InstanceSize.SMALL),
      vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      multiAz: true,
      allocatedStorage: 20, storageType: rds.StorageType.GP3, storageEncrypted: true,
      databaseName: "party",
      credentials: rds.Credentials.fromGeneratedSecret("party"),
      backupRetention: Duration.days(7),
      // `cdk destroy` after the party leaves a final snapshot; delete it once the data-deletion rule applies.
      removalPolicy: RemovalPolicy.SNAPSHOT,
      deletionProtection: false,
    });

    // Filled in once by hand after the first deploy (SPARSH_GRANT); ADMIN_PASSWORD is generated.
    const appSecret = new sm.Secret(this, "AppSecrets", {
      description: "Party app: first admin password and the Sparsh response access grant",
      generateSecretString: {
        secretStringTemplate: JSON.stringify({ SPARSH_GRANT: "" }),
        generateStringKey: "ADMIN_PASSWORD", excludePunctuation: true, passwordLength: 20,
      },
    });

    const zone = route53.HostedZone.fromHostedZoneAttributes(this, "Zone", { hostedZoneId: cfg.hostedZoneId, zoneName: cfg.hostedZoneName });
    const certificate = new acm.Certificate(this, "Cert", { domainName: cfg.domainName, validation: acm.CertificateValidation.fromDns(zone) });

    const app = new patterns.ApplicationLoadBalancedFargateService(this, "App", {
      cluster: new ecs.Cluster(this, "Cluster", { vpc }),
      desiredCount: 2, cpu: 512, memoryLimitMiB: 1024, // two tasks: a crash or a deploy never takes the app down
      runtimePlatform: { cpuArchitecture: ecs.CpuArchitecture.ARM64, operatingSystemFamily: ecs.OperatingSystemFamily.LINUX },
      taskSubnets: { subnetType: ec2.SubnetType.PUBLIC }, assignPublicIp: true,
      publicLoadBalancer: true, protocol: elbv2.ApplicationProtocol.HTTPS, redirectHTTP: true,
      certificate, domainName: cfg.domainName, domainZone: zone,
      minHealthyPercent: 100, maxHealthyPercent: 200, circuitBreaker: { rollback: true },
      taskImageOptions: {
        image: ecs.ContainerImage.fromAsset(path.join(import.meta.dirname, "..", ".."), { platform: Platform.LINUX_ARM64 }),
        containerPort: 5000,
        environment: {
          PUBLIC_URL: `https://${cfg.domainName}`,
          ADMIN_USERNAME: "admin",
          SPARSH_URL: cfg.sparshUrl ?? "",
          SPARSH_EVENT_ID: cfg.sparshEventId ?? "",
        },
        secrets: {
          PGHOST: ecs.Secret.fromSecretsManager(db.secret!, "host"),
          PGPORT: ecs.Secret.fromSecretsManager(db.secret!, "port"),
          PGUSER: ecs.Secret.fromSecretsManager(db.secret!, "username"),
          PGPASSWORD: ecs.Secret.fromSecretsManager(db.secret!, "password"),
          PGDATABASE: ecs.Secret.fromSecretsManager(db.secret!, "dbname"),
          ADMIN_PASSWORD: ecs.Secret.fromSecretsManager(appSecret, "ADMIN_PASSWORD"),
          SPARSH_GRANT: ecs.Secret.fromSecretsManager(appSecret, "SPARSH_GRANT"),
        },
        logDriver: ecs.LogDrivers.awsLogs({ streamPrefix: "app", logRetention: logs.RetentionDays.ONE_MONTH }),
      },
    });
    // WebSockets: the app pings every 30 s, well inside a 300 s idle timeout.
    app.loadBalancer.setAttribute("idle_timeout.timeout_seconds", "300");
    app.targetGroup.configureHealthCheck({ path: "/api/health", healthyHttpCodes: "200", interval: Duration.seconds(15) });
    app.targetGroup.setAttribute("deregistration_delay.timeout_seconds", "15");
    db.connections.allowDefaultPortFrom(app.service, "App tasks only");

    // Alarms: 5xx rate, unhealthy tasks, database CPU.
    const topic = new sns.Topic(this, "Alerts");
    if (cfg.alertEmail) topic.addSubscription(new subs.EmailSubscription(cfg.alertEmail));
    const alarms = [
      new cw.Alarm(this, "Errors5xx", {
        metric: app.loadBalancer.metrics.httpCodeTarget(elbv2.HttpCodeTarget.TARGET_5XX_COUNT, { period: Duration.minutes(5), statistic: "Sum" }),
        threshold: 10, evaluationPeriods: 1, treatMissingData: cw.TreatMissingData.NOT_BREACHING,
        alarmDescription: "More than 10 server errors in 5 minutes",
      }),
      new cw.Alarm(this, "UnhealthyTasks", {
        metric: app.targetGroup.metrics.unhealthyHostCount({ period: Duration.minutes(1), statistic: "Maximum" }),
        threshold: 1, evaluationPeriods: 2, alarmDescription: "A task is failing health checks",
      }),
      new cw.Alarm(this, "DbCpu", {
        metric: db.metricCPUUtilization({ period: Duration.minutes(5) }),
        threshold: 80, evaluationPeriods: 3, alarmDescription: "Database CPU above 80% for 15 minutes",
      }),
    ];
    alarms.forEach((a) => a.addAlarmAction(new cwActions.SnsAction(topic)));

    // Catches a forgotten resource early: alert at $50 against $150 of credits.
    if (cfg.alertEmail) new budgets.CfnBudget(this, "Budget", {
      budget: { budgetType: "COST", timeUnit: "MONTHLY", budgetLimit: { amount: 50, unit: "USD" } },
      notificationsWithSubscribers: [{
        notification: { notificationType: "ACTUAL", comparisonOperator: "GREATER_THAN", threshold: 100, thresholdType: "PERCENTAGE" },
        subscribers: [{ subscriptionType: "EMAIL", address: cfg.alertEmail }],
      }],
    });

    new CfnOutput(this, "Url", { value: `https://${cfg.domainName}` });
    new CfnOutput(this, "AppSecretName", { value: appSecret.secretName, description: "Set SPARSH_GRANT here; read ADMIN_PASSWORD here" });
  }
}

const app = new App();
const ctx = (k: string) => app.node.tryGetContext(k) as string | undefined;
const need = (k: string) => ctx(k) ?? (() => { throw new Error(`Pass -c ${k}=... (see README)`); })();
new PartyStack(app, "PartyApp", {
  domainName: need("domainName"), hostedZoneId: need("hostedZoneId"), hostedZoneName: need("hostedZoneName"),
  sparshUrl: ctx("sparshUrl"), sparshEventId: ctx("sparshEventId"), alertEmail: ctx("alertEmail"),
}, { env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION } });
