# aws-platform

Account-wide AWS resources that more than one app depends on. Each app repo keeps its own infrastructure; this repo holds the pieces that don't belong to any single app:

- **GitHub OIDC trust and deploy roles**, so GitHub Actions can deploy without stored AWS keys.
- **A shared Cognito user pool**, so every app signs users in through one place.
- **A shared profile service**, so a user's name and theme follow them between apps.

It's a small CDK app in TypeScript. It's deployed by hand with your own AWS credentials, and there's no CI for it, because it holds the account's trust and sign-in setup and changes rarely.

## Stacks

| Stack                  | Region    | What it creates |
|------------------------|-----------|-----------------|
| `Platform-GithubOidc`  | main      | The GitHub OIDC identity provider, and one deploy role per app (`gha-deploy-<app>`). |
| `Platform-AuthCert`    | us-east-1 | The certificate for the sign-in domain. Cognito custom domains only accept certificates from us-east-1. |
| `Platform-Auth`        | main      | The Cognito user pool, its custom domain (Route 53 alias), one app client per app, and SSM parameters for apps to read. |
| `Platform-Profile`     | main      | The profile table, the HTTP API and Lambdas in front of it, and the API's `api.<zone>` domain and certificate. |

### Deploy roles

Each entry in `deployRoles` (in `bin/app.ts`) creates a role that only that repo and GitHub environment can assume. For example, `voice-tracker` can be assumed only by `repo:Cjay1019/voice-tracker:environment:production`.

A deploy role can do exactly one thing: assume the CDK bootstrap roles (`cdk-*`) in this account. The bootstrap roles do the actual deploying. So a compromised workflow can't reach anything CDK itself couldn't.

### Shared auth

- **Cognito Essentials plan**, free up to 10,000 monthly active users, with email sign-in, self sign-up and email verification. The password policy is in `lib/auth-stack.ts`.
- **One app client per app**, public clients using the authorization code flow with PKCE. ID and access tokens last an hour, and refresh tokens last 30 days, so users stay signed in for a month.
- **Each client has its own callback and logout URLs**, and each app's API trusts only its own client ID. Users sign in once to the pool and are known to every app, but one app's tokens aren't accepted by another.

Apps find the pool through SSM parameters in the main region:

| Parameter                         | Value |
|-----------------------------------|-------|
| `/platform/auth/userPoolId`       | The user pool ID |
| `/platform/auth/issuer`           | The token issuer URL, used by JWT authorizers |
| `/platform/auth/domain`           | The hosted sign-in URL (`https://<AUTH_DOMAIN_NAME>`) |
| `/platform/auth/clients/<name>`   | The app client ID for each app |

### Shared profiles

The API is served from `api.<HOSTED_ZONE_NAME>`, and its URL is published at `/platform/profile/apiUrl`. Requests send the user's Cognito ID token as `Authorization: Bearer <token>`. Every app client's tokens are accepted, and CORS allows each client's logout URL origin.

| Request     | Behavior |
|-------------|----------|
| `GET /me`   | Returns `{ name, darkModeOn }`, creating the profile on first access. `?darkModeOn=true` sets the theme of a new profile. |
| `PATCH /me` | Updates `name`, `darkModeOn` or both. |

The table is retained and has deletion protection.

## Setup

You need Node 22.12 or newer and AWS credentials for the account (for example an SSO profile) with admin access.

1. Copy `.env.example` to `.env` and fill it in. The file is gitignored.
   - `AWS_ACCOUNT_ID` and `AWS_REGION` fall back to the credentials of the active profile when empty.
   - `AUTH_DOMAIN_NAME`, `HOSTED_ZONE_ID` and `HOSTED_ZONE_NAME` describe the sign-in domain and its Route 53 zone.
2. `npm install`
3. Bootstrap CDK once in both regions the stacks use: the main region, and `us-east-1`.
4. `npm run deploy`

Other scripts: `npm run typecheck`, `npm test`, `npm run synth` and `npm run diff`.

## Adding an app

1. **Deploy role:** add an entry to `deployRoles` in `bin/app.ts` with the app's name, GitHub repo and environment.
2. **Sign-in client:** add an entry to `clients` with the app's name, callback URLs and logout URLs. Add a second `<name>-dev` client with localhost URLs if the app runs locally.
3. Run `npm run deploy`. This also lets the new client call the profile API.
4. In the app, read `/platform/auth/*` from SSM, point its JWT authorizer at the issuer and its own client ID, and set `gha-deploy-<name>` as the role its workflow assumes.

## Things to know

- **The user pool is retained and has deletion protection**, because deleting it would delete every user for every app. Still, review `npm run diff` before deploying `Platform-Auth`: a change that replaces the pool would create a new, empty one.
- Changing a client's name creates a new client and changes its ID, so apps reading `/platform/auth/clients/<name>` pick up the new value on their next deploy.
