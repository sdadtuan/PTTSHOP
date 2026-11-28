import { jsonOk } from "@/lib/api";
import { listPublicArtifacts } from "@/lib/ai-content/public";

export async function GET() {
  const items = await listPublicArtifacts();
  if (!items.length) return jsonOk({ hidden: true, items: [] });
  return jsonOk({ hidden: false, items });
}
