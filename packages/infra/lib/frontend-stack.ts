import {
  Stack,
  StackProps,
  aws_route53 as route53,
  aws_ssm as ssm,
} from 'aws-cdk-lib';
import { Construct } from 'constructs';

export interface FrontendStackProps extends StackProps {
  /** Imported from ApiStack (cross-stack reference) — see §5 operational notes. */
  hostedZone: route53.IHostedZone;
}

/**
 * FrontendStack: adds the apex A record `rain-spiro-demo.click` → the Lightsail
 * static IP. The IP is an out-of-band input (the instance is provisioned outside
 * CDK), read from SSM so re-running repoints DNS without a code edit. No
 * S3/CloudFront — nginx on Lightsail serves the SPA directly.
 */
export class FrontendStack extends Stack {
  constructor(scope: Construct, id: string, props: FrontendStackProps) {
    super(scope, id, props);

    const lightsailIp = ssm.StringParameter.valueForStringParameter(
      this,
      '/rain/frontend/lightsail-ip',
    );

    new route53.ARecord(this, 'ApexRecord', {
      zone: props.hostedZone,
      target: route53.RecordTarget.fromIpAddresses(lightsailIp),
    });
  }
}
