import * as cdk from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { beforeAll, describe, it } from "vitest";
import { ProfileStack } from "../lib/profile-stack.js";

let template: Template;

beforeAll(() => {
  // Skips Lambda bundling.
  const app = new cdk.App({ context: { "aws:cdk:bundling-stacks": [] } });
  const stack = new ProfileStack(app, "Profile", {
    env: { account: "111111111111", region: "us-east-2" },
    clientNames: ["app", "app-dev"],
    allowedOrigins: ["https://app.example.com"],
    domain: { domainName: "api.example.com", hostedZoneId: "Z123", hostedZoneName: "example.com" },
  });
  template = Template.fromStack(stack);
});

describe("ProfileStack", () => {
  it("retains the table and protects it from deletion", () => {
    template.hasResource("AWS::DynamoDB::GlobalTable", { DeletionPolicy: "Retain" });
    template.hasResourceProperties("AWS::DynamoDB::GlobalTable", {
      TableName: "platform-profile",
      KeySchema: [{ AttributeName: "sub", KeyType: "HASH" }],
      Replicas: [Match.objectLike({ DeletionProtectionEnabled: true })],
    });
  });

  it("requires a token from one of the app clients on both routes", () => {
    template.hasResourceProperties("AWS::ApiGatewayV2::Authorizer", {
      JwtConfiguration: { Audience: [Match.anyValue(), Match.anyValue()] },
    });
    for (const RouteKey of ["GET /me", "PATCH /me"]) {
      template.hasResourceProperties("AWS::ApiGatewayV2::Route", { RouteKey, AuthorizationType: "JWT" });
    }
  });

  it("allows CORS only from the given origins", () => {
    template.hasResourceProperties("AWS::ApiGatewayV2::Api", {
      CorsConfiguration: Match.objectLike({ AllowOrigins: ["https://app.example.com"] }),
    });
  });

  it("serves the API from the custom domain", () => {
    template.hasResourceProperties("AWS::ApiGatewayV2::DomainName", { DomainName: "api.example.com" });
    template.resourceCountIs("AWS::ApiGatewayV2::ApiMapping", 1);
    template.resourceCountIs("AWS::Route53::RecordSet", 2);
  });

  it("publishes the API URL to SSM", () => {
    template.hasResourceProperties("AWS::SSM::Parameter", {
      Name: "/platform/profile/apiUrl",
      Value: "https://api.example.com",
    });
  });
});
