import { resolve } from "node:path";
import * as cdk from "aws-cdk-lib";
import { resolveEnv } from "../lib/env.js";
import { GithubOidcStack } from "../lib/github-oidc-stack.js";

const app = new cdk.App();

const env = resolveEnv(resolve(__dirname, "../.env"));

new GithubOidcStack(app, "Platform-GithubOidc", {
  env,
  deployRoles: [{ name: "voice-tracker", repo: "Cjay1019/voice-tracker", environment: "production" }],
});
