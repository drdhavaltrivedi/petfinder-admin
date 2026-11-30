import { handle, requireAdmin } from "@/lib/server/admin";
import { openChat } from "@/lib/server/chats";

type Ctx = { params: Promise<{ id: string }> };

/** One chat with its messages, read-only. Admin-only; every opening is recorded. */
export const GET = handle(async (req, ctx: unknown) => {
  const admin = await requireAdmin(req);
  const { id } = await (ctx as Ctx).params;
  const kind = new URL(req.url).searchParams.get("kind") === "direct" ? "direct" : "pet";
  return openChat(kind, id, admin);
});
