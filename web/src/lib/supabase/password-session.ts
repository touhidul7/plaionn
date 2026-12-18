import type { SupabaseClient } from "@supabase/supabase-js";

export const PASSWORD_LINK_ERROR =
  "This password link is invalid, expired, or already used. Request a new reset link from the login page and open the latest email.";

// Invites and dashboard recovery emails use fragment tokens, even though
// @supabase/ssr uses PKCE for flows initiated by this app.
export async function establishPasswordSession(
  auth: SupabaseClient["auth"],
  href: string,
): Promise<string> {
  const url = new URL(href);
  const hash = new URLSearchParams(url.hash.slice(1));
  const query = url.searchParams;
  if ([hash, query].some(params => params.has("error") || params.has("error_code"))) {
    throw new Error(PASSWORD_LINK_ERROR);
  }

  if (hash.has("access_token") || hash.has("refresh_token")) {
    const access_token = hash.get("access_token");
    const refresh_token = hash.get("refresh_token");
    if (!access_token || !refresh_token || query.has("code")) throw new Error(PASSWORD_LINK_ERROR);
    const { data, error } = await auth.setSession({ access_token, refresh_token });
    if (error || !data.session) throw new Error(PASSWORD_LINK_ERROR);
    return data.session.user.id;
  }

  if (query.has("code")) {
    if (!query.get("code")) throw new Error(PASSWORD_LINK_ERROR);
    // The browser client exchanges PKCE codes during initialization and removes
    // the code from the URL on success. Never exchange a one-use code twice.
    if (auth.initialize && (await auth.initialize()).error) throw new Error(PASSWORD_LINK_ERROR);
    if (typeof window !== "undefined" && new URL(window.location.href).searchParams.has("code")) {
      throw new Error(PASSWORD_LINK_ERROR);
    }
  }

  // getSession checks existing cookie/memory session
  const { data, error } = await auth.getSession();
  if (error || !data.session) throw new Error(PASSWORD_LINK_ERROR);
  return data.session.user.id;
}
