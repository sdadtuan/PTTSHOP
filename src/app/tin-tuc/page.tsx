import { visibleParagraphs } from "@/content/company";
import { listPublicArtifacts } from "@/lib/ai-content/public";
import { publicCopy } from "@/lib/public-brand";
import { getStorefrontPageBySlug } from "@/lib/storefront/pages";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const page = await getStorefrontPageBySlug("tin-tuc");
  return {
    title: publicCopy(page?.title, "Tin tức"),
    description: publicCopy(page?.description, "") || undefined,
    alternates: { canonical: "/tin-tuc" },
    openGraph: { title: publicCopy(page?.title, "Tin tức"), url: "/tin-tuc", type: "website" },
    twitter: { card: "summary", title: publicCopy(page?.title, "Tin tức") },
  };
}

export default async function NewsPage() {
  const page = await getStorefrontPageBySlug("tin-tuc");
  const posts = await listPublicArtifacts("post");
  const title = publicCopy(page?.title, "Tin tức");
  return (
    <div className="mx-auto max-w-3xl px-4 py-12 md:px-6">
      <h1 className="type-title text-3xl font-extrabold">{title}</h1>
      <div className="mt-6 space-y-4 text-sm leading-relaxed text-neutral-600">
        {visibleParagraphs(page?.body ?? []).map((p) => (
          <p key={p}>{p}</p>
        ))}
        {posts.map((post) => (
          <article key={post.id} id={post.id}>
            <h2 className="text-lg font-semibold text-neutral-900">{post.title}</h2>
            <p>{post.body}</p>
          </article>
        ))}
      </div>
    </div>
  );
}