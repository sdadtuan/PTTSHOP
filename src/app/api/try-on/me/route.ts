import { handleApiError, jsonError, jsonOk } from "@/lib/api";
import { getOptionalSession } from "@/lib/auth-guards";
import { prisma } from "@/lib/prisma";
import { removeJobFiles } from "@/lib/try-on/files";

export async function DELETE() {
  try {
    const session = await getOptionalSession();
    if (!session?.user?.id) return jsonError("Đăng nhập để xóa ảnh.", 401);
    const jobs = await prisma.tryOnJob.findMany({ where: { userId: session.user.id }, select: { id: true } });
    for (const job of jobs) await removeJobFiles(job.id);
    await prisma.tryOnJob.deleteMany({ where: { userId: session.user.id } });
    await prisma.adminAuditLog.create({
      data: {
        actorId: session.user.id,
        actorEmail: session.user.email || null,
        action: "TRY_ON_DELETE_ALL",
        entityType: "TryOnJob",
        afterJson: JSON.stringify({ count: jobs.length, ids: jobs.map((job) => job.id) }),
      },
    });
    return jsonOk({ deleted: jobs.length });
  } catch (error) {
    return handleApiError(error);
  }
}
