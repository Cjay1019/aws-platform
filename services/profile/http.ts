import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { createRepo, type Repo } from "./repo.js";

export type ApiEvent = APIGatewayProxyEventV2WithJWTAuthorizer;
export type ApiResult = APIGatewayProxyStructuredResultV2;

export const json = (statusCode: number, body: unknown): ApiResult => ({
  statusCode,
  headers: { "content-type": "application/json", "cache-control": "no-store" },
  body: JSON.stringify(body),
});

/** Identity from the claims API Gateway verified on the ID token. */
export function getCaller(event: ApiEvent): { sub: string; name: string } | undefined {
  const claims = event.requestContext.authorizer?.jwt?.claims;
  const sub = claims?.sub;
  if (typeof sub !== "string" || !sub) return undefined;
  const name = [claims?.name, claims?.email].find((v): v is string => typeof v === "string" && v !== "");
  return { sub, name: name ?? "" };
}

let repo: Repo | undefined;

export function getRepo(): Repo {
  repo ??= createRepo(DynamoDBDocumentClient.from(new DynamoDBClient({})), process.env.TABLE_NAME!);
  return repo;
}
