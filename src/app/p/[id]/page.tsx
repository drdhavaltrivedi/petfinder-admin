import type { Metadata } from "next";
import { Suspense } from "react";
import { appLink, loadPublicPet, STORE } from "@/lib/server/publicPet";
import { ShareActions, ViewBeacon } from "./actions";

export async function generateMetadata({ params }: PageProps<"/p/[id]">): Promise<Metadata> {
  const { id } = await params;
  const pet = await loadPublicPet(id);
  if (!pet) return { title: "Pet Finder", robots: { index: false } };
  const what = [pet.ageAdj, pet.breed || pet.type.toLowerCase()].filter(Boolean).join(" ");
  const title = `Meet ${pet.name} on Pet Finder`;
  const description = `${pet.name} is a ${what} looking for a loving home. See ${pet.name}'s photos and message the owner on Pet Finder.`;
  return {
    title,
    description,
    robots: { index: false },
    openGraph: { title, description, type: "website", siteName: "Pet Finder", images: pet.photos[0] ? [{ url: pet.photos[0] }] : [] },
    twitter: { card: "summary_large_image", title, description, images: pet.photos.slice(0, 1) },
  };
}

async function PetCard({ params }: Pick<PageProps<"/p/[id]">, "params">) {
  const { id } = await params;
  const pet = await loadPublicPet(id);
  if (!pet) {
    return (
      <section className="pf-card pf-empty">
        <h1>This pet is no longer listed</h1>
        <p>They may have found a home already. Lots of other pets are still waiting to meet you.</p>
        <ShareActions petId={id} app="petfinder://petfinder.com/home" ios={STORE.ios} android={STORE.android} openLabel="Open Pet Finder" />
      </section>
    );
  }
  const facts = [pet.type, pet.breed, pet.gender, pet.age].filter(Boolean);
  return (
    <section className="pf-card">
      <ViewBeacon petId={pet.id} />
      {pet.photos.length > 0 && (
        <div className="pf-photos">
          {pet.photos.map((src, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={src} src={src} alt={i === 0 ? `Photo of ${pet.name}` : ""} loading={i === 0 ? "eager" : "lazy"} />
          ))}
        </div>
      )}
      <div className="pf-body">
        <h1>Meet {pet.name}</h1>
        <p className="pf-facts">{facts.join(" · ")}</p>
        <p>{pet.name} is looking for a loving home. Open Pet Finder to see more and message the owner.</p>
        {pet.qualities.length > 0 && (
          <ul className="pf-chips">{pet.qualities.map((q) => <li key={q}>{q}</li>)}</ul>
        )}
        <ShareActions petId={pet.id} app={appLink(pet)} ios={STORE.ios} android={STORE.android} openLabel={`See ${pet.name} in the app`} />
      </div>
    </section>
  );
}

export default function SharedPetPage(props: PageProps<"/p/[id]">) {
  return (
    <main className="pf-page">
      <style>{CSS}</style>
      <header className="pf-brand"><span className="pf-dot" />Pet Finder</header>
      <Suspense fallback={<section className="pf-card pf-empty"><p>Loading…</p></section>}>
        <PetCard params={props.params} />
      </Suspense>
      <footer className="pf-foot">Pet Finder helps pets find loving homes. Free on iPhone and Android.</footer>
    </main>
  );
}

const CSS = `
.pf-page{min-height:100vh;background:#F6F5FF;color:#1E1B3A;font-family:var(--font-geist-sans),system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;padding:20px 16px 32px;gap:16px}
.pf-brand{font-weight:700;font-size:18px;display:flex;align-items:center;gap:8px;color:#867AED}
.pf-dot{width:12px;height:12px;border-radius:50%;background:#867AED;display:inline-block}
.pf-card{width:100%;max-width:440px;background:#fff;border:1px solid #E6E3FA;border-radius:24px;overflow:hidden;box-shadow:0 8px 30px rgba(60,40,160,.08)}
.pf-empty{padding:24px}
.pf-photos{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;aspect-ratio:1/1;background:#EEEBFD}
.pf-photos img{flex:0 0 100%;width:100%;height:100%;object-fit:cover;scroll-snap-align:start}
.pf-body{padding:20px;display:flex;flex-direction:column;gap:12px}
.pf-card h1{font-size:26px;line-height:1.2;margin:0;font-weight:700}
.pf-card p{margin:0;line-height:1.5;color:#4A4766}
.pf-facts{font-weight:600;color:#6C61D9!important}
.pf-chips{display:flex;flex-wrap:wrap;gap:8px;padding:0;margin:0;list-style:none}
.pf-chips li{background:#F1EFFE;color:#4B3FC4;border-radius:999px;padding:6px 12px;font-size:13px}
.pf-actions{display:flex;flex-direction:column;gap:10px;margin-top:8px}
.pf-btn{display:block;text-align:center;border-radius:14px;padding:14px 16px;font-weight:600;text-decoration:none;font-size:16px}
.pf-primary{background:#867AED;color:#fff}
.pf-secondary{background:#fff;color:#4B3FC4;border:1px solid #D9D4FB}
.pf-hint{font-size:13px;color:#7A7794;text-align:center}
.pf-foot{font-size:13px;color:#7A7794;text-align:center;max-width:440px}
`;
