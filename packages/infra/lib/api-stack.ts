import * as path from 'node:path';
import {
  Stack,
  StackProps,
  Duration,
  aws_ec2 as ec2,
  aws_rds as rds,
  aws_lambda as lambda,
  aws_apigateway as apigateway,
  aws_route53 as route53,
  aws_route53_targets as targets,
  aws_certificatemanager as acm,
  aws_ssm as ssm,
  aws_ses as ses,
  aws_events as events,
  aws_events_targets as eventsTargets,
} from 'aws-cdk-lib';
import { Construct } from 'constructs';

export const DOMAIN_NAME = 'rain-spiro-demo.click';
export const API_SUBDOMAIN = `api.${DOMAIN_NAME}`;

/**
 * ApiStack (§5 Phase 5 / ADR-003): API Gateway (proxy) → single Nest Lambda
 * (provisioned concurrency = 1 on a `live` alias), RDS Proxy + Aurora Serverless
 * v2, SES, the EventBridge nightly reconciliation cron, and — owned here — the
 * Route 53 hosted zone, ACM cert, and the api.<domain> custom domain.
 */
export class ApiStack extends Stack {
  /** Exported for FrontendStack (apex A record). */
  public readonly hostedZone: route53.IPublicHostedZone;

  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    // --- Networking + database --------------------------------------------
    const vpc = new ec2.Vpc(this, 'Vpc', { maxAzs: 2, natGateways: 1 });

    const dbCluster = new rds.DatabaseCluster(this, 'Db', {
      engine: rds.DatabaseClusterEngine.auroraPostgres({
        version: rds.AuroraPostgresEngineVersion.VER_16_4,
      }),
      vpc,
      serverlessV2MinCapacity: 0.5,
      serverlessV2MaxCapacity: 2,
      writer: rds.ClusterInstance.serverlessV2('writer'),
      defaultDatabaseName: 'rain2',
    });

    // RDS Proxy fronts Postgres to survive Lambda connection churn (ADR-001).
    const proxy = dbCluster.addProxy('Proxy', {
      vpc,
      secrets: [dbCluster.secret!],
      requireTLS: true,
    });

    // --- Config from SSM (set out-of-band; see IMPLEMENTATION_NOTES) -------
    const param = (name: string): string =>
      ssm.StringParameter.valueForStringParameter(this, name);

    // --- The Nest Lambda ---------------------------------------------------
    const fn = new lambda.Function(this, 'ApiFn', {
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'dist/lambda.handler',
      // Self-contained Lambda asset assembled by scripts/build-lambda-asset
      // (compiled dist + production node_modules + Prisma Linux engine + the
      // init migration SQL). Plain `dist` is not deployable on its own.
      code: lambda.Code.fromAsset(path.resolve(__dirname, '../../backend/lambda-pkg')),
      vpc,
      memorySize: 1024,
      timeout: Duration.seconds(30),
      environment: {
        // Bump this when an SSM-backed env value changes so CDK publishes a new
        // immutable Lambda version and moves the `live` alias onto it — the
        // version snapshots env at publish time, and an unresolved SSM token
        // alone won't change currentVersion's hash.
        CONFIG_REV: '2',
        DATABASE_URL: param('/rain/api/database-url'),
        // Demo deploy: providers (Stripe/Coinbase) and SES are stubbed/logged so
        // no real charges or emails fire. The DB is still real. Flip to 'false'
        // and supply real provider creds in SSM to go live.
        DEV_MODE: 'true',
        APP_BASE_URL: `https://${DOMAIN_NAME}`,
        API_BASE_URL: `https://${API_SUBDOMAIN}`,
        CORS_ORIGIN: `https://${DOMAIN_NAME}`,
        SES_FROM_EMAIL: `invoices@${DOMAIN_NAME}`,
        STRIPE_SECRET_KEY: param('/rain/api/stripe-secret-key'),
        STRIPE_WEBHOOK_SECRET: param('/rain/api/stripe-webhook-secret'),
        COINBASE_API_KEY: param('/rain/api/coinbase-api-key'),
        COINBASE_WEBHOOK_SECRET: param('/rain/api/coinbase-webhook-secret'),
      },
    });

    proxy.grantConnect(fn);
    dbCluster.secret?.grantRead(fn);
    fn.connections.allowTo(proxy, ec2.Port.tcp(5432), 'Lambda to RDS Proxy (Postgres)');

    // Optional ADOT layer for in-process OTEL collector (§7). ARN via context.
    const adotArn = this.node.tryGetContext('adotLayerArn') as string | undefined;
    if (adotArn) {
      fn.addLayers(lambda.LayerVersion.fromLayerVersionArn(this, 'Adot', adotArn));
    }

    // Immutable version + stable alias; provisioned concurrency rides the alias.
    const alias = new lambda.Alias(this, 'LiveAlias', {
      aliasName: 'live',
      version: fn.currentVersion,
      provisionedConcurrentExecutions: 1,
    });

    // --- API Gateway (proxy integration + global stage throttle) ----------
    const api = new apigateway.LambdaRestApi(this, 'Api', {
      handler: alias,
      proxy: true,
      deployOptions: {
        stageName: 'prod',
        throttlingRateLimit: 20,
        throttlingBurstLimit: 40,
      },
    });

    // --- DNS, cert, custom domain -----------------------------------------
    // The zone for rain-spiro-demo.click already exists and the registrar is
    // already delegated to it, so import it rather than creating a new one (a
    // new zone would mint un-delegated nameservers and ACM validation would
    // never resolve). Records (cert validation, api A, SES DKIM) are still
    // added to the imported zone.
    const zone = route53.PublicHostedZone.fromPublicHostedZoneAttributes(this, 'Zone', {
      hostedZoneId: 'Z0397286CMVHNVWOXQX9',
      zoneName: DOMAIN_NAME,
    });
    this.hostedZone = zone;

    const cert = new acm.Certificate(this, 'ApiCert', {
      domainName: API_SUBDOMAIN,
      validation: acm.CertificateValidation.fromDns(zone),
    });

    const domain = new apigateway.DomainName(this, 'ApiDomain', {
      domainName: API_SUBDOMAIN,
      certificate: cert,
      endpointType: apigateway.EndpointType.REGIONAL,
    });
    // Custom-domain base path /v1 → this stage (ADR-002 major-version mapping).
    new apigateway.BasePathMapping(this, 'V1Mapping', {
      domainName: domain,
      restApi: api,
      basePath: 'v1',
    });

    new route53.ARecord(this, 'ApiAlias', {
      zone: this.hostedZone,
      recordName: 'api',
      target: route53.RecordTarget.fromAlias(new targets.ApiGatewayDomain(domain)),
    });

    // --- SES domain identity (DKIM records added to the zone) --------------
    new ses.EmailIdentity(this, 'SesDomain', {
      identity: ses.Identity.publicHostedZone(this.hostedZone),
    });

    // --- Nightly reconciliation sweep (EventBridge → same Lambda) ----------
    new events.Rule(this, 'ReconciliationCron', {
      schedule: events.Schedule.cron({ minute: '0', hour: '3' }),
      targets: [
        new eventsTargets.LambdaFunction(alias, {
          event: events.RuleTargetInput.fromObject({ source: 'rain.reconciliation' }),
        }),
      ],
    });
  }
}
