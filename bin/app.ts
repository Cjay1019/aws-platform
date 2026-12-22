import { resolve } from "node:path";
import * as cdk from "aws-cdk-lib";
import { AuthCertStack } from "../lib/auth-cert-stack.js";
import { AuthStack } from "../lib/auth-stack.js";
import { resolveAuthDomain } from "../lib/config.js";
import { resolveEnv } from "../lib/env.js";
import { GithubOidcStack } from "../lib/github-oidc-stack.js";
import { ProfileStack } from "../lib/profile-stack.js";

// Cognito custom domains only accept certificates from us-east-1.
const CERT_REGION = "us-east-1";

const app = new cdk.App();

const env = resolveEnv(resolve(__dirname, "../.env"));

new GithubOidcStack(app, "Platform-GithubOidc", {
  env,
  deployRoles: [
    { name: "voice-tracker", repo: "Cjay1019/voice-tracker", environment: "production" },
    { name: "app-shell", repo: "Cjay1019/app-shell", environment: "production" },
  ],
});

const domain = resolveAuthDomain();

const authCert = new AuthCertStack(app, "Platform-AuthCert", {
  env: { account: env.account, region: CERT_REGION },
  crossRegionReferences: true,
  domain,
});

const clients = [
  {
    name: "voice-tracker",
    callbackUrls: ["https://voicetracker.connerleigh.com/callback"],
    logoutUrls: ["https://voicetracker.connerleigh.com/"],
  },
  {
    name: "voice-tracker-dev",
    callbackUrls: ["http://localhost:3000/callback"],
    logoutUrls: ["http://localhost:3000/"],
  },
  {
    name: "app-shell",
    callbackUrls: ["https://gallery.connerleigh.com/callback"],
    logoutUrls: ["https://gallery.connerleigh.com/"],
  },
  {
    name: "app-shell-dev",
    callbackUrls: ["http://localhost:4000/callback"],
    logoutUrls: ["http://localhost:4000/"],
  },
];

const auth = new AuthStack(app, "Platform-Auth", {
  env,
  crossRegionReferences: true,
  domain,
  certificate: authCert.certificate,
  clients,
});

const profile = new ProfileStack(app, "Platform-Profile", {
  env,
  clientNames: clients.map((c) => c.name),
  allowedOrigins: clients.flatMap((c) => c.logoutUrls.map((url) => new URL(url).origin)),
  domain: { ...domain, domainName: `api.${domain.hostedZoneName}` },
});
profile.addDependency(auth);
