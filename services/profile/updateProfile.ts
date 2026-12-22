import { z } from "zod";
import { type ApiEvent, type ApiResult, getCaller, getRepo, json } from "./http.js";

const bodySchema = z
  .strictObject({
    name: z.string().trim().min(1).max(100).optional(),
    darkModeOn: z.boolean().optional(),
  })
  .refine((body) => body.name !== undefined || body.darkModeOn !== undefined, "Nothing to update.");

function parse(event: ApiEvent) {
  try {
    const raw = event.isBase64Encoded ? Buffer.from(event.body ?? "", "base64").toString() : event.body;
    return bodySchema.safeParse(JSON.parse(raw ?? ""));
  } catch {
    return undefined;
  }
}

/** Updates the caller's display name and theme. */
export async function handler(event: ApiEvent): Promise<ApiResult> {
  const caller = getCaller(event);
  if (!caller) return json(401, { message: "Unauthorized." });

  const body = parse(event);
  if (!body?.success) return json(400, { message: "Invalid request." });

  const repo = getRepo();
  await repo.getOrCreateProfile(caller.sub, { name: caller.name, darkModeOn: false });
  return json(200, await repo.updateProfile(caller.sub, body.data));
}
