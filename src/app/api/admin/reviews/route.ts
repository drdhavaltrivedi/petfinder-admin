import { handle, requireAdmin } from "@/lib/server/admin";
import { decideReview, listReviews, parseReviewDecision } from "@/lib/server/reviews";

/** Accounts on hold after several reports, and recent decisions. */
export const GET = handle(async (req) => {
  await requireAdmin(req);
  return listReviews();
});

/** Restore or suspend an account. */
export const POST = handle(async (req) => {
  const admin = await requireAdmin(req);
  return decideReview(parseReviewDecision(await req.json().catch(() => null)), admin.uid);
});
