import { prisma } from "@/lib/prisma";
import { removeJobFiles } from "@/lib/try-on/files";

/** Xóa file và dòng job. Nhật ký chỉ có id, không có byte ảnh. */
export async function purgeExpiredTryOns(now = new Date(), root?: string) {
  const due = await prisma.tryOnJob.findMany({
    where: { purgeAt: { lte: now } },
    select: { id: true, userId: true },
  });
  for (const job of due) {
    await removeJobFiles(job.id, root);
    await prisma.tryOnJob.delete({ where: { id: job.id } });
    await prisma.adminAuditLog.create({
      data: {
        actorId: null,
        actorEmail: null,
        actorRoles: "system",
        action: "TRY_ON_PURGE",
        entityType: "TryOnJob",
        entityId: job.id,
        afterJson: JSON.stringify({ userId: job.userId }),
      },
    });
  }
  return due.map((job) => job.id);
}
