import { readJobFile } from "@/lib/try-on/files";
import { prisma } from "@/lib/prisma";
import { readTryOnToken, tryOnSecret } from "@/lib/try-on/sign";

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token") || "";
  const parsed = readTryOnToken(token, tryOnSecret(), Date.now());
  if (!parsed) return new Response(null, { status: 404 });
  const job = await prisma.tryOnJob.findUnique({ where: { id: parsed.id }, select: { id: true, purgeAt: true } });
  if (!job || job.purgeAt.getTime() <= Date.now()) return new Response(null, { status: 404 });
  const bytes = await readJobFile(job.id, "result.bin");
  if (!bytes) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=60" },
  });
}
