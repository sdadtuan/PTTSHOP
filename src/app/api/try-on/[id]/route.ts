import { handleApiError, jsonError, jsonOk } from "@/lib/api";
import { getOptionalSession } from "@/lib/auth-guards";
import { prisma } from "@/lib/prisma";
import { removeJobFiles } from "@/lib/try-on/files";
import { signTryOn, tryOnSecret } from "@/lib/try-on/sign";

async function ownJob(id: string, userId: string) {
  return prisma.tryOnJob.findFirst({ where: { id, userId } });
}

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await getOptionalSession();
    if (!session?.user?.id) return jsonError("Đăng nhập để xem kết quả.", 401);
    const { id } = await context.params;
    const job = await ownJob(id, session.user.id);
    if (!job || job.purgeAt.getTime() <= Date.now()) return jsonError("Không còn ảnh thử đồ.", 404);
    const secret = tryOnSecret();
    const token = secret ? signTryOn(job.id, Math.floor(job.purgeAt.getTime() / 1000), secret) : "";
    return jsonOk({
      id: job.id,
      status: job.status,
      variantId: job.variantId,
      disclaimer: "Ảnh minh họa. Màu và chất liệu thực tế có thể khác.",
      resultUrl: token ? `/api/try-on/file?token=${token}` : "",
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(_req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await getOptionalSession();
    if (!session?.user?.id) return jsonError("Đăng nhập để xóa ảnh.", 401);
    const { id } = await context.params;
    const job = await ownJob(id, session.user.id);
    if (!job) return jsonError("Không còn ảnh thử đồ.", 404);
    await removeJobFiles(job.id);
    await prisma.tryOnJob.delete({ where: { id: job.id } });
    await prisma.adminAuditLog.create({
      data: {
        actorId: session.user.id,
        actorEmail: session.user.email || null,
        action: "TRY_ON_DELETE",
        entityType: "TryOnJob",
        entityId: job.id,
        afterJson: JSON.stringify({ userId: session.user.id }),
      },
    });
    return jsonOk({ deleted: true });
  } catch (error) {
    return handleApiError(error);
  }
}
