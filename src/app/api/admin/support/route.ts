import { handle, requireAdmin } from "@/lib/server/admin";
import { listSupport, parseSupportReply, replySupport } from "@/lib/server/support";

/** Help & support messages from the app. */
export const GET = handle(async (req) => {
  await requireAdmin(req);
  return listSupport();
});

/** Reply to a message, or close it. */
export const POST = handle(async (req) => {
  const admin = await requireAdmin(req);
  return replySupport(parseSupportReply(await req.json().catch(() => null)), admin.uid);
});
