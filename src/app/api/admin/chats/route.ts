import { handle, requireAdmin } from "@/lib/server/admin";
import { listChats } from "@/lib/server/chats";

// The first load reads every chat's messages to build the figures.
export const maxDuration = 60;

/** Chats of both kinds with search, filters, sorting and totals. No message text. */
export const GET = handle(async (req) => {
  await requireAdmin(req);
  return listChats(new URL(req.url).searchParams);
});
