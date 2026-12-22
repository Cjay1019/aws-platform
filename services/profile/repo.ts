import { type DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";

export interface Profile {
  name: string;
  darkModeOn: boolean;
}

export type ProfilePatch = Partial<Profile>;

const toProfile = (item: Record<string, unknown>): Profile => ({
  name: item.name as string,
  darkModeOn: item.darkModeOn as boolean,
});

/** Data access for profiles, keyed by the user's `sub`. */
export function createRepo(db: DynamoDBDocumentClient, tableName: string) {
  async function getProfile(sub: string): Promise<Profile | undefined> {
    const { Item } = await db.send(new GetCommand({ TableName: tableName, Key: { sub } }));
    return Item ? toProfile(Item) : undefined;
  }

  /** Returns the profile, creating it from `defaults` on first access. */
  async function getOrCreateProfile(sub: string, defaults: Profile): Promise<Profile> {
    const existing = await getProfile(sub);
    if (existing) return existing;

    try {
      await db.send(
        new PutCommand({
          TableName: tableName,
          Item: { sub, ...defaults, createdAt: new Date().toISOString() },
          ConditionExpression: "attribute_not_exists(#sub)",
          ExpressionAttributeNames: { "#sub": "sub" },
        }),
      );
      return defaults;
    } catch (err) {
      if (!(err instanceof Error && err.name === "ConditionalCheckFailedException")) throw err;
      // Another request created it first.
      return (await getProfile(sub)) as Profile;
    }
  }

  /** Writes the defined fields of `patch` to an existing profile. */
  async function updateProfile(sub: string, patch: ProfilePatch): Promise<Profile> {
    const entries = Object.entries(patch).filter(([, value]) => value !== undefined);
    const { Attributes } = await db.send(
      new UpdateCommand({
        TableName: tableName,
        Key: { sub },
        UpdateExpression: `SET ${entries.map((_, i) => `#f${i} = :v${i}`).join(", ")}`,
        ExpressionAttributeNames: Object.fromEntries(entries.map(([key], i) => [`#f${i}`, key])),
        ExpressionAttributeValues: Object.fromEntries(entries.map(([, value], i) => [`:v${i}`, value])),
        ReturnValues: "ALL_NEW",
      }),
    );
    return toProfile(Attributes as Record<string, unknown>);
  }

  return { getProfile, getOrCreateProfile, updateProfile };
}

export type Repo = ReturnType<typeof createRepo>;
