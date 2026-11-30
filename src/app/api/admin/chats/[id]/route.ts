import { handle, requireAdmin } from "@/lib/server/admin";
import { markReview, openChat } from "@/lib/server/chats";

type Ctx = { params: Promise<{ id: string }> };

const kindOf = (req: Request) => (new URL(req.url).searchParams.get("kind") === "direct" ? "direct" : "pet");

/** One chat with its messages, read-only. Admin-only; every opening is recorded. */
export const GET = handle(async (req, ctx: unknown) => {
  const admin = await requireAdmin(req);
  const { id } = await (ctx as Ctx).params;
  return openChat(kindOf(req), id, admin);
});

/** Adds a review mark. Changes nothing in the chat itself. */
export const POST = handle(async (req, ctx: unknown) => {
  const admin = await requireAdmin(req);
  const { id } = await (ctx as Ctx).params;
  return markReview(kindOf(req), id, await req.json().catch(() => null), admin);
});
