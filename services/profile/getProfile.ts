import { type ApiEvent, type ApiResult, getCaller, getRepo, json } from "./http.js";

/**
 * Returns the caller's profile, creating it on first sign-in. `?darkModeOn=true|false`
 * sets the theme of a new profile and is ignored for an existing one.
 */
export async function handler(event: ApiEvent): Promise<ApiResult> {
  const caller = getCaller(event);
  if (!caller) return json(401, { message: "Unauthorized." });

  const darkModeOn = event.queryStringParameters?.darkModeOn === "true";
  return json(200, await getRepo().getOrCreateProfile(caller.sub, { name: caller.name, darkModeOn }));
}
