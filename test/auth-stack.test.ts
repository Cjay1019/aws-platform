import * as cdk from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { beforeAll, describe, it } from "vitest";
import { AuthCertStack } from "../lib/auth-cert-stack.js";
import { AuthStack } from "../lib/auth-stack.js";
import type { DomainConfig } from "../lib/config.js";

const env = { account: "111111111111", region: "us-east-2" };
const domain: DomainConfig = {
  domainName: "auth.example.com",
  hostedZoneId: "Z0000000000000000000",
  hostedZoneName: "example.com",
};

let authTemplate: Template;
let certTemplate: Template;

beforeAll(() => {
  const app = new cdk.App();
  const certStack = new AuthCertStack(app, "Cert", {
    env: { ...env, region: "us-east-1" },
    crossRegionReferences: true,
    domain,
  });
  const authStack = new AuthStack(app, "Auth", {
    env,
    crossRegionReferences: true,
    domain,
    certificate: certStack.certificate,
    clients: [
      { name: "app", callbackUrls: ["https://app.example.com/callback"], logoutUrls: ["https://app.example.com/"] },
      { name: "app-dev", callbackUrls: ["http://localhost:3000/callback"], logoutUrls: ["http://localhost:3000/"] },
    ],
  });
  authTemplate = Template.fromStack(authStack);
  certTemplate = Template.fromStack(certStack);
});

describe("AuthStack user pool", () => {
  it("signs users in by email with self sign-up on the Essentials plan", () => {
    authTemplate.hasResourceProperties("AWS::Cognito::UserPool", {
      UserPoolTier: "ESSENTIALS",
      UsernameAttributes: ["email"],
      AutoVerifiedAttributes: ["email"],
      AdminCreateUserConfig: { AllowAdminCreateUserOnly: false },
    });
  });

  it("enforces the password policy", () => {
    authTemplate.hasResourceProperties("AWS::Cognito::UserPool", {
      Policies: {
        PasswordPolicy: Match.objectLike({
          MinimumLength: 8,
          RequireLowercase: true,
          RequireNumbers: true,
          RequireUppercase: false,
          RequireSymbols: false,
        }),
      },
    });
  });

  it("is protected from deletion and retained", () => {
    authTemplate.hasResource("AWS::Cognito::UserPool", { DeletionPolicy: "Retain" });
    authTemplate.hasResourceProperties("AWS::Cognito::UserPool", { DeletionProtection: "ACTIVE" });
  });
});

describe("AuthStack app clients", () => {
  it("creates one public client per app", () => {
    authTemplate.resourceCountIs("AWS::Cognito::UserPoolClient", 2);
    authTemplate.allResourcesProperties("AWS::Cognito::UserPoolClient", {
      GenerateSecret: false,
      AllowedOAuthFlows: ["code"],
      AllowedOAuthFlowsUserPoolClient: true,
      AllowedOAuthScopes: Match.arrayWith(["openid", "email", "profile"]),
      SupportedIdentityProviders: ["COGNITO"],
      PreventUserExistenceErrors: "ENABLED",
      EnableTokenRevocation: true,
    });
  });

  it("limits each client to its own callback and logout URLs", () => {
    authTemplate.hasResourceProperties("AWS::Cognito::UserPoolClient", {
      ClientName: "app",
      CallbackURLs: ["https://app.example.com/callback"],
      LogoutURLs: ["https://app.example.com/"],
    });
    authTemplate.hasResourceProperties("AWS::Cognito::UserPoolClient", {
      ClientName: "app-dev",
      CallbackURLs: ["http://localhost:3000/callback"],
    });
  });

  it("applies managed login branding to each client", () => {
    authTemplate.resourceCountIs("AWS::Cognito::ManagedLoginBranding", 2);
  });
});

describe("AuthStack domain and parameters", () => {
  it("serves managed login on the custom domain", () => {
    authTemplate.hasResourceProperties("AWS::Cognito::UserPoolDomain", {
      Domain: "auth.example.com",
      ManagedLoginVersion: 2,
    });
    authTemplate.hasResourceProperties("AWS::Route53::RecordSet", { Type: "A", Name: "auth.example.com." });
  });

  it("publishes the pool and client IDs to SSM", () => {
    for (const name of [
      "/platform/auth/userPoolId",
      "/platform/auth/issuer",
      "/platform/auth/domain",
      "/platform/auth/clients/app",
      "/platform/auth/clients/app-dev",
    ]) {
      authTemplate.hasResourceProperties("AWS::SSM::Parameter", { Name: name });
    }
  });
});

describe("AuthStack issuer", () => {
  // The pool's ProviderURL attribute already includes the https:// scheme, so it must be published unmodified.
  it("publishes the pool's provider URL as the issuer, unmodified", () => {
    authTemplate.hasResourceProperties("AWS::SSM::Parameter", {
      Name: "/platform/auth/issuer",
      Value: { "Fn::GetAtt": [Match.stringLikeRegexp("^UserPool"), "ProviderURL"] },
    });
  });
});

describe("AuthCertStack", () => {
  it("requests a DNS-validated certificate for the sign-in domain", () => {
    certTemplate.hasResourceProperties("AWS::CertificateManager::Certificate", {
      DomainName: "auth.example.com",
      ValidationMethod: "DNS",
    });
  });
});
