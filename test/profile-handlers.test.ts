import { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { mockClient } from "aws-sdk-client-mock";
import { beforeEach, describe, expect, it } from "vitest";
import { handler as getProfile } from "../services/profile/getProfile.js";
import type { ApiEvent } from "../services/profile/http.js";
import { handler as updateProfile } from "../services/profile/updateProfile.js";

const db = mockClient(DynamoDBDocumentClient);

const event = (extra: object = {}, claims: object = { sub: "u1", name: "Sam" }) =>
  ({ requestContext: { authorizer: { jwt: { claims } } }, ...extra }) as unknown as ApiEvent;

const bodyOf = (result: { body?: string }) => JSON.parse(result.body!);

beforeEach(() => {
  db.reset();
});

describe("getProfile", () => {
  it("returns an existing profile without applying the theme parameter", async () => {
    db.on(GetCommand).resolves({ Item: { sub: "u1", name: "Sam", darkModeOn: false, createdAt: "x" } });
    const result = await getProfile(event({ queryStringParameters: { darkModeOn: "true" } }));
    expect(bodyOf(result)).toEqual({ name: "Sam", darkModeOn: false });
    expect(db.commandCalls(PutCommand)).toHaveLength(0);
  });

  it("creates a missing profile with the requested theme", async () => {
    db.on(GetCommand).resolves({});
    db.on(PutCommand).resolves({});
    const result = await getProfile(event({ queryStringParameters: { darkModeOn: "true" } }));
    expect(bodyOf(result)).toEqual({ name: "Sam", darkModeOn: true });
    expect(db.commandCalls(PutCommand)[0]!.args[0].input.Item).toMatchObject({ sub: "u1", darkModeOn: true });
  });

  it("rejects a request with no subject", async () => {
    expect((await getProfile(event({}, {}))).statusCode).toBe(401);
  });
});

describe("updateProfile", () => {
  it("writes only the fields sent", async () => {
    db.on(GetCommand).resolves({ Item: { sub: "u1", name: "Sam", darkModeOn: false } });
    db.on(UpdateCommand).resolves({ Attributes: { sub: "u1", name: "Sam", darkModeOn: true } });
    const result = await updateProfile(event({ body: JSON.stringify({ darkModeOn: true }) }));
    expect(bodyOf(result)).toEqual({ name: "Sam", darkModeOn: true });
    expect(db.commandCalls(UpdateCommand)[0]!.args[0].input.ExpressionAttributeNames).toEqual({ "#f0": "darkModeOn" });
  });

  it.each([undefined, "not json", "{}", '{"sub":"u2"}', '{"darkModeOn":"yes"}'])("rejects the body %s", async (body) => {
    expect((await updateProfile(event({ body }))).statusCode).toBe(400);
    expect(db.calls()).toHaveLength(0);
  });
});
