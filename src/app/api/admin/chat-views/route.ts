import { handle, requireAdmin } from "@/lib/server/admin";
import { viewLog } from "@/lib/server/chats";

/** The record of admin chat openings. */
export const GET = handle(async (req) => {
  await requireAdmin(req);
  return viewLog();
});
