-- Trần chi phí chatbot. Không chứa khóa LLM.
ALTER TABLE "ChatSettings" ADD COLUMN "dailyCostCapUsdCents" INTEGER;
ALTER TABLE "ChatUsageDay" ADD COLUMN "costNanoUsd" INTEGER NOT NULL DEFAULT 0;
