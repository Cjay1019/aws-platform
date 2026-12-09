import * as cdk from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import { Construct } from "constructs";

export interface DeployRoleSpec {
  /** App name; the role is named `gha-deploy-<name>`. */
  name: string;
  /** GitHub `owner/repo` allowed to assume the role. */
  repo: string;
  /** GitHub Actions environment the workflow job must run in. */
  environment: string;
}

export interface GithubOidcStackProps extends cdk.StackProps {
  deployRoles: DeployRoleSpec[];
}

/**
 * GitHub Actions OIDC provider plus one deploy role per app. Each role can only
 * assume the CDK bootstrap roles, which perform the actual deployment.
 */
export class GithubOidcStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: GithubOidcStackProps) {
    super(scope, id, props);

    const provider = new iam.OidcProviderNative(this, "GithubProvider", {
      url: "https://token.actions.githubusercontent.com",
      clientIds: ["sts.amazonaws.com"],
    });

    for (const spec of props.deployRoles) {
      const role = new iam.Role(this, `DeployRole-${spec.name}`, {
        roleName: `gha-deploy-${spec.name}`,
        maxSessionDuration: cdk.Duration.hours(1),
        assumedBy: new iam.WebIdentityPrincipal(provider.oidcProviderArn, {
          StringEquals: {
            "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
            "token.actions.githubusercontent.com:sub": `repo:${spec.repo}:environment:${spec.environment}`,
          },
        }),
      });

      role.addToPolicy(
        new iam.PolicyStatement({
          actions: ["sts:AssumeRole"],
          resources: [`arn:aws:iam::${this.account}:role/cdk-hnb659fds-*`],
        }),
      );
    }
  }
}
