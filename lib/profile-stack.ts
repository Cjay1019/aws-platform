import { resolve } from "node:path";
import * as cdk from "aws-cdk-lib";
import * as apigwv2 from "aws-cdk-lib/aws-apigatewayv2";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import { HttpJwtAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as nodejs from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import * as route53 from "aws-cdk-lib/aws-route53";
import * as targets from "aws-cdk-lib/aws-route53-targets";
import * as ssm from "aws-cdk-lib/aws-ssm";
import { Construct } from "constructs";
import type { DomainConfig } from "./config.js";

export interface ProfileStackProps extends cdk.StackProps {
  /** App client names whose ID tokens the API accepts. */
  clientNames: string[];
  /** Browser origins allowed to call the API. */
  allowedOrigins: string[];
  /** Custom domain the API is served from. */
  domain: DomainConfig;
}

/** User profiles shared by all apps: one table behind `GET` and `PATCH /me`. */
export class ProfileStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: ProfileStackProps) {
    super(scope, id, props);

    const table = new dynamodb.TableV2(this, "Table", {
      tableName: "platform-profile",
      partitionKey: { name: "sub", type: dynamodb.AttributeType.STRING },
      billing: dynamodb.Billing.onDemand(),
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // Read from SSM so removing a client isn't blocked by a stack export.
    const issuer = ssm.StringParameter.valueForStringParameter(this, "/platform/auth/issuer");
    const audience = props.clientNames.map((name) =>
      ssm.StringParameter.valueForStringParameter(this, `/platform/auth/clients/${name}`),
    );

    const api = new apigwv2.HttpApi(this, "Api", {
      apiName: "platform-profile",
      createDefaultStage: false,
      defaultAuthorizer: new HttpJwtAuthorizer("Cognito", issuer, { jwtAudience: audience }),
      corsPreflight: {
        allowOrigins: props.allowedOrigins,
        allowMethods: [apigwv2.CorsHttpMethod.GET, apigwv2.CorsHttpMethod.PATCH],
        allowHeaders: ["authorization", "content-type"],
        maxAge: cdk.Duration.hours(1),
      },
    });

    const zone = route53.HostedZone.fromHostedZoneAttributes(this, "Zone", {
      hostedZoneId: props.domain.hostedZoneId,
      zoneName: props.domain.hostedZoneName,
    });
    const domainName = new apigwv2.DomainName(this, "Domain", {
      domainName: props.domain.domainName,
      certificate: new acm.Certificate(this, "Certificate", {
        domainName: props.domain.domainName,
        validation: acm.CertificateValidation.fromDns(zone),
      }),
    });
    const target = route53.RecordTarget.fromAlias(
      new targets.ApiGatewayv2DomainProperties(domainName.regionalDomainName, domainName.regionalHostedZoneId),
    );
    new route53.ARecord(this, "AliasA", { zone, recordName: props.domain.domainName, target });
    new route53.AaaaRecord(this, "AliasAaaa", { zone, recordName: props.domain.domainName, target });

    new apigwv2.HttpStage(this, "DefaultStage", {
      httpApi: api,
      autoDeploy: true,
      domainMapping: { domainName },
      throttle: { rateLimit: 20, burstLimit: 40 },
    });

    const route = (name: string, method: apigwv2.HttpMethod, actions: string[]) => {
      const functionName = `platform-profile-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
      const fn = new nodejs.NodejsFunction(this, name, {
        functionName,
        entry: resolve(__dirname, `../services/profile/${name}.ts`),
        handler: "handler",
        runtime: lambda.Runtime.NODEJS_24_X,
        architecture: lambda.Architecture.ARM_64,
        memorySize: 256,
        timeout: cdk.Duration.seconds(10),
        environment: { TABLE_NAME: table.tableName, NODE_OPTIONS: "--enable-source-maps" },
        logGroup: new logs.LogGroup(this, `${name}Logs`, {
          logGroupName: `/aws/lambda/${functionName}`,
          retention: logs.RetentionDays.ONE_MONTH,
          removalPolicy: cdk.RemovalPolicy.DESTROY,
        }),
        bundling: { minify: true, sourceMap: true, target: "node24", externalModules: [] },
      });
      table.grant(fn, ...actions);
      api.addRoutes({ path: "/me", methods: [method], integration: new HttpLambdaIntegration(`${name}Integration`, fn) });
    };

    route("getProfile", apigwv2.HttpMethod.GET, ["dynamodb:GetItem", "dynamodb:PutItem"]);
    route("updateProfile", apigwv2.HttpMethod.PATCH, ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"]);

    new ssm.StringParameter(this, "ApiUrlParam", {
      parameterName: "/platform/profile/apiUrl",
      stringValue: `https://${props.domain.domainName}`,
    });
    new cdk.CfnOutput(this, "ApiUrl", { value: `https://${props.domain.domainName}` });
  }
}
