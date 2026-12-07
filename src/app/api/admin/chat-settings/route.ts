import { z } from "zod";
import { handleApiError, jsonOk } from "@/lib/api";
import { enforceAdmin } from "@/lib/rbac-access";
import { CHAT_PROVIDERS } from "@/lib/chat/answer";
import { providerReady } from "@/lib/chat/llm";
import { stylistButtonFromBody } from "@/lib/chat/widget-ui";
import { prisma } from "@/lib/prisma";

const providers = ["", "mock", "openai", "gemini", "anthropic"] as const;

export const chatSettingsBodySchema = z.object({
  enabled: z.boolean(),
  provider: z.enum(providers),
  sessionTokenBudget: z.number().int().positive().nullable().optional(),
  dailyTokenBudget: z.number().int().positive().nullable().optional(),
  dailyCostCapUsdCents: z.number().int().positive().max(1_000_000).nullable().optional(),
  stylistButtonEnabled: z.boolean().optional(),
});

export async function GET(req: Request) {
  try {
    await enforceAdmin(req);
    const row = await prisma.chatSettings.findUnique({ where: { id: "default" } });
    const provider = (CHAT_PROVIDERS as readonly string[]).includes(row?.provider || "") ? row?.provider || "" : "";
    return jsonOk({
      enabled: row?.enabled === true,
      provider,
      sessionTokenBudget: row?.sessionTokenBudget ?? null,
      dailyTokenBudget: row?.dailyTokenBudget ?? null,
      dailyCostCapUsdCents: row?.dailyCostCapUsdCents ?? null,
      stylistButtonEnabled: stylistButtonFromBody((row as { stylistButtonEnabled?: boolean } | null)?.stylistButtonEnabled),
      keys: {
        openai: providerReady("openai"),
        gemini: providerReady("gemini"),
        anthropic: providerReady("anthropic"),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: Request) {
  try {
    await enforceAdmin(req);
    const body = chatSettingsBodySchema.parse(await req.json());
    const stylistButtonEnabled = stylistButtonFromBody(body.stylistButtonEnabled);
    const fields = {
      enabled: body.enabled,
      provider: body.provider,
      sessionTokenBudget: body.sessionTokenBudget ?? null,
      dailyTokenBudget: body.dailyTokenBudget ?? null,
      dailyCostCapUsdCents: body.dailyCostCapUsdCents ?? null,
      stylistButtonEnabled,
    };
    const row = await prisma.chatSettings.upsert({
      where: { id: "default" },
      create: { id: "default", ...fields },
      update: fields,
    } as Parameters<typeof prisma.chatSettings.upsert>[0]);
    return jsonOk({
      enabled: row.enabled,
      provider: row.provider,
      dailyCostCapUsdCents: row.dailyCostCapUsdCents,
      stylistButtonEnabled,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
