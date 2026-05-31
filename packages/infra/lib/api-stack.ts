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
  public readonly hostedZone: route53.IHostedZone;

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
      handler: 'lambda.handler',
      // CI bundles backend (esbuild + Prisma engine) into dist (§8 Phase 6).
      code: lambda.Code.fromAsset(path.resolve(__dirname, '../../backend/dist')),
      vpc,
      memorySize: 1024,
      timeout: Duration.seconds(30),
      environment: {
        DATABASE_URL: param('/rain/api/database-url'),
        DEV_MODE: 'false',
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
    fn.connections.allowToDefaultPort(proxy);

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
    this.hostedZone = new route53.PublicHostedZone(this, 'Zone', { zoneName: DOMAIN_NAME });

    const cert = new acm.Certificate(this, 'ApiCert', {
      domainName: API_SUBDOMAIN,
      validation: acm.CertificateValidation.fromDns(this.hostedZone),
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
