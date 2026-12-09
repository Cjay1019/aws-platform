import { existsSync } from "node:fs";

export interface TargetEnv {
  account: string;
  region: string;
}

/**
 * Resolves the target AWS account and region. Values come from the process
 * environment, then `envFile` (if it exists), then the CDK CLI's credentials.
 */
export function resolveEnv(envFile: string): TargetEnv {
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  const account = process.env.AWS_ACCOUNT_ID || process.env.CDK_DEFAULT_ACCOUNT;
  const region = process.env.AWS_REGION || process.env.CDK_DEFAULT_REGION;

  if (!account || !region) {
    throw new Error(
      "AWS account/region not found. Set AWS_ACCOUNT_ID and AWS_REGION in .env, or run with AWS credentials (e.g. AWS_PROFILE).",
    );
  }
  return { account, region };
}
