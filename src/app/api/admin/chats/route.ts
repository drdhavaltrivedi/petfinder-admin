import { handle, requireAdmin } from "@/lib/server/admin";
import { listChats } from "@/lib/server/chats";

/** Chats of both kinds, searchable by user or pet. No message text. */
export const GET = handle(async (req) => {
  await requireAdmin(req);
  return listChats(new URL(req.url).searchParams);
});
