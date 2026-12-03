import { cacheLife } from "next/cache";
import { adminDb } from "./admin";

// What a shared pet link may show to anyone: no bio (bios have held phone
// numbers), no owner details, no location. Only active listings.
export type PublicPet = {
  id: string;
  ownerId: string;
  name: string;
  type: string;
  breed: string;
  gender: string;
  age: string; // "6 years old"
  ageAdj: string; // "6 year old"
  photos: string[];
  qualities: string[];
};

const VIDEO = /\.(mp4|mov|m4v|webm)(\?|$)/i;

function ageText(birth: Date | null): string {
  if (!birth) return "";
  const months = Math.max(0, Math.floor((Date.now() - birth.getTime()) / (30.44 * 24 * 3600e3)));
  if (months < 1) return "Under a month old";
  if (months < 12) return `${months} month${months === 1 ? "" : "s"} old`;
  const years = Math.floor(months / 12);
  return `${years} year${years === 1 ? "" : "s"} old`;
}

const capital = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

export async function loadPublicPet(id: string): Promise<PublicPet | null> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 300, expire: 3600 });
  if (!/^[A-Za-z0-9]{10,40}$/.test(id)) return null;
  const snap = await adminDb().collection("Pets").doc(id).get();
  if (!snap.exists) return null;
  const d = snap.data() ?? {};
  if (d.adoption_status !== "Active") return null;
  const owner = d.owner_ref;
  if (!owner?.id) return null;
  let breed = "";
  try {
    if (d.breed_ref?.get) breed = String((await d.breed_ref.get()).data()?.name ?? "");
  } catch {}
  const photos = (Array.isArray(d.pet_medias) ? d.pet_medias : [])
    .filter((u: unknown): u is string => typeof u === "string" && u.startsWith("https://") && !VIDEO.test(u))
    .slice(0, 6);
  return {
    id: snap.id,
    ownerId: owner.id,
    name: capital(String(d.name ?? "").trim().slice(0, 40)) || "This pet",
    type: capital(String(d.category ?? "pet").toLowerCase()),
    breed,
    gender: String(d.gender ?? ""),
    age: ageText(d.birth_date?.toDate ? d.birth_date.toDate() : null),
    ageAdj: ageText(d.birth_date?.toDate ? d.birth_date.toDate() : null).replace(/s old$/, " old").replace(/^Under a month old$/, "young"),
    photos,
    qualities: (Array.isArray(d.qualities) ? d.qualities : []).filter((q: unknown) => typeof q === "string").slice(0, 6),
  };
}

export const STORE = {
  ios: "https://apps.apple.com/app/id6754903257",
  // The page adds a referrer (pet and share id): Play Console counts these
  // installs, and the app reads it on first open to show that pet.
  android: "https://play.google.com/store/apps/details?id=com.brilworks.petfinder",
};

/** Opens the pet in the app (custom scheme set up in FlutterFlow). */
export const appLink = (pet: PublicPet) =>
  `petfinder://petfinder.com/petDetail?petRef=${pet.id}&ownerRef=${pet.ownerId}&src=share`;
