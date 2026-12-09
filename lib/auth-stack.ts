import * as cdk from "aws-cdk-lib";
import type * as acm from "aws-cdk-lib/aws-certificatemanager";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as route53 from "aws-cdk-lib/aws-route53";
import * as targets from "aws-cdk-lib/aws-route53-targets";
import * as ssm from "aws-cdk-lib/aws-ssm";
import { Construct } from "constructs";
import type { DomainConfig } from "./config.js";

export interface AppClientSpec {
  /** App client name; also the last segment of its SSM parameter. */
  name: string;
  callbackUrls: string[];
  logoutUrls: string[];
}

export interface AuthStackProps extends cdk.StackProps {
  domain: DomainConfig;
  /** Certificate for `domain`, issued in us-east-1. */
  certificate: acm.ICertificate;
  clients: AppClientSpec[];
}

/**
 * Shared user pool for all apps. Each app gets its own public app client
 * (authorization code + PKCE) and publishes its IDs to SSM under `/platform/auth/`.
 */
export class AuthStack extends cdk.Stack {
  readonly userPool: cognito.UserPool;

  constructor(scope: Construct, id: string, props: AuthStackProps) {
    super(scope, id, props);

    this.userPool = new cognito.UserPool(this, "UserPool", {
      userPoolName: "connerleigh-shared",
      featurePlan: cognito.FeaturePlan.ESSENTIALS,
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      signInCaseSensitive: false,
      autoVerify: { email: true },
      standardAttributes: {
        email: { required: true, mutable: true },
        fullname: { required: true, mutable: true },
      },
      passwordPolicy: {
        minLength: 8,
        requireLowercase: true,
        requireDigits: true,
        requireUppercase: false,
        requireSymbols: false,
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      userVerification: { emailStyle: cognito.VerificationEmailStyle.CODE },
      mfa: cognito.Mfa.OFF,
      deletionProtection: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    const userPoolDomain = this.userPool.addDomain("Domain", {
      customDomain: { domainName: props.domain.domainName, certificate: props.certificate },
      managedLoginVersion: cognito.ManagedLoginVersion.NEWER_MANAGED_LOGIN,
    });

    const zone = route53.HostedZone.fromHostedZoneAttributes(this, "Zone", {
      hostedZoneId: props.domain.hostedZoneId,
      zoneName: props.domain.hostedZoneName,
    });
    new route53.ARecord(this, "DomainAlias", {
      zone,
      recordName: props.domain.domainName,
      target: route53.RecordTarget.fromAlias(new targets.UserPoolDomainTarget(userPoolDomain)),
    });

    for (const spec of props.clients) {
      const client = this.userPool.addClient(`Client-${spec.name}`, {
        userPoolClientName: spec.name,
        generateSecret: false,
        oAuth: {
          flows: { authorizationCodeGrant: true },
          scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL, cognito.OAuthScope.PROFILE],
          callbackUrls: spec.callbackUrls,
          logoutUrls: spec.logoutUrls,
        },
        supportedIdentityProviders: [cognito.UserPoolClientIdentityProvider.COGNITO],
        preventUserExistenceErrors: true,
        enableTokenRevocation: true,
        accessTokenValidity: cdk.Duration.hours(1),
        idTokenValidity: cdk.Duration.hours(1),
        refreshTokenValidity: cdk.Duration.days(30),
      });

      const branding = new cognito.CfnManagedLoginBranding(this, `Branding-${spec.name}`, {
        userPoolId: this.userPool.userPoolId,
        clientId: client.userPoolClientId,
        useCognitoProvidedValues: true,
      });
      branding.node.addDependency(userPoolDomain);

      new ssm.StringParameter(this, `ClientIdParam-${spec.name}`, {
        parameterName: `/platform/auth/clients/${spec.name}`,
        stringValue: client.userPoolClientId,
      });
    }

    new ssm.StringParameter(this, "UserPoolIdParam", {
      parameterName: "/platform/auth/userPoolId",
      stringValue: this.userPool.userPoolId,
    });
    new ssm.StringParameter(this, "IssuerParam", {
      parameterName: "/platform/auth/issuer",
      stringValue: `https://${this.userPool.userPoolProviderUrl}`,
    });
    new ssm.StringParameter(this, "DomainParam", {
      parameterName: "/platform/auth/domain",
      stringValue: `https://${props.domain.domainName}`,
    });
  }
}
