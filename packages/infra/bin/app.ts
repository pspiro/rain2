#!/usr/bin/env node
import { App } from 'aws-cdk-lib';
import { ApiStack } from '../lib/api-stack';
import { FrontendStack } from '../lib/frontend-stack';

const app = new App();

// Region pinned to us-east-1 — the regional ACM cert lives in the API's region
// (§5 operational notes).
const env = {
  account: process.env.CDK_DEFAULT_ACCOUNT,
  region: process.env.CDK_DEFAULT_REGION ?? 'us-east-1',
};

const apiStack = new ApiStack(app, 'ApiStack', { env });

// FrontendStack imports the hosted zone → CDK enforces deploy ApiStack first,
// tear down FrontendStack first.
new FrontendStack(app, 'FrontendStack', { env, hostedZone: apiStack.hostedZone });

app.synth();
