import * as cdk from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { describe, it } from "vitest";
import { GithubOidcStack } from "../lib/github-oidc-stack.js";

function synth() {
  const app = new cdk.App();
  const stack = new GithubOidcStack(app, "Test", {
    env: { account: "111111111111", region: "us-east-2" },
    deployRoles: [{ name: "demo", repo: "owner/demo", environment: "production" }],
  });
  return Template.fromStack(stack);
}

describe("GithubOidcStack", () => {
  it("creates the GitHub OIDC provider", () => {
    synth().hasResourceProperties("AWS::IAM::OIDCProvider", {
      Url: "https://token.actions.githubusercontent.com",
      ClientIdList: ["sts.amazonaws.com"],
    });
  });

  it("restricts the deploy role to the repo and environment", () => {
    synth().hasResourceProperties("AWS::IAM::Role", {
      RoleName: "gha-deploy-demo",
      AssumeRolePolicyDocument: {
        Statement: [
          Match.objectLike({
            Condition: {
              StringEquals: {
                "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
                "token.actions.githubusercontent.com:sub": "repo:owner/demo:environment:production",
              },
            },
          }),
        ],
      },
    });
  });

  it("only allows assuming CDK bootstrap roles", () => {
    synth().hasResourceProperties("AWS::IAM::Policy", {
      PolicyDocument: {
        Statement: [
          {
            Action: "sts:AssumeRole",
            Effect: "Allow",
            Resource: "arn:aws:iam::111111111111:role/cdk-hnb659fds-*",
          },
        ],
      },
    });
  });
});
