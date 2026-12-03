// PUBLIC, write-only: counts what people do on a shared pet page (/p/[id]).
// Sends an anonymous event to PostHog; stores nothing and returns nothing.
const POSTHOG_KEY = "phc_kYHsxYSqGHhR9tvVR3cuFtapIspVunLSkNybduoDniQ"; // the app's public project key
const ACTIONS = new Set(["viewed", "open_app", "store_fallback", "store_ios", "store_android"]);
const PLATFORMS = new Set(["ios", "android", "other"]);

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const petId = String(body?.petId ?? "");
    const action = String(body?.action ?? "");
    const platform = PLATFORMS.has(body?.platform) ? body.platform : "other";
    const shareId = /^[a-z0-9]{4,16}$/.test(String(body?.shareId ?? "")) ? String(body.shareId) : "";
    if (!ACTIONS.has(action) || !/^[A-Za-z0-9]{10,40}$/.test(petId)) return new Response(null, { status: 204 });
    await fetch("https://us.i.posthog.com/i/v0/e/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: POSTHOG_KEY,
        event: "share_link_" + action,
        distinct_id: "share-link-" + crypto.randomUUID(),
        properties: { pet_id: petId, share_id: shareId, platform, $process_person_profile: false },
      }),
      signal: AbortSignal.timeout(3000),
    });
  } catch {}
  return new Response(null, { status: 204 });
}
