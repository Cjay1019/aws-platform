import * as cdk from "aws-cdk-lib";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import * as route53 from "aws-cdk-lib/aws-route53";
import { Construct } from "constructs";
import type { DomainConfig } from "./config.js";

export interface AuthCertStackProps extends cdk.StackProps {
  domain: DomainConfig;
}

/** Certificate for the Cognito custom domain. Cognito requires it in us-east-1. */
export class AuthCertStack extends cdk.Stack {
  readonly certificate: acm.ICertificate;

  constructor(scope: Construct, id: string, props: AuthCertStackProps) {
    super(scope, id, props);

    const zone = route53.HostedZone.fromHostedZoneAttributes(this, "Zone", {
      hostedZoneId: props.domain.hostedZoneId,
      zoneName: props.domain.hostedZoneName,
    });

    this.certificate = new acm.Certificate(this, "Certificate", {
      domainName: props.domain.domainName,
      validation: acm.CertificateValidation.fromDns(zone),
    });
  }
}
