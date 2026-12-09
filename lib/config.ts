export interface DomainConfig {
  /** Fully qualified domain, e.g. `auth.example.com`. */
  domainName: string;
  hostedZoneId: string;
  /** Route 53 hosted zone name, e.g. `example.com`. */
  hostedZoneName: string;
}

/** Reads the shared sign-in domain settings from the process environment. */
export function resolveAuthDomain(): DomainConfig {
  const domainName = process.env.AUTH_DOMAIN_NAME;
  const hostedZoneId = process.env.HOSTED_ZONE_ID;
  const hostedZoneName = process.env.HOSTED_ZONE_NAME;

  if (!domainName || !hostedZoneId || !hostedZoneName) {
    throw new Error("AUTH_DOMAIN_NAME, HOSTED_ZONE_ID and HOSTED_ZONE_NAME must be set.");
  }
  return { domainName, hostedZoneId, hostedZoneName };
}
