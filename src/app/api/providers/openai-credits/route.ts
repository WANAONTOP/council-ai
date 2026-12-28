import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({
    provider: "openai",
    chatgptSubscriptionIncludesApiCredits: false,
    autoFreeAllowed: false,
    summary:
      "Paid ChatGPT subscriptions (Plus/Pro) are billed separately from the OpenAI API Platform. API usage is only free if your OpenAI Platform account has separately granted promotional or trial credits with zero auto-recharge.",
    officialLinks: {
      billingAndCredits: "https://platform.openai.com/settings/organization/billing/overview",
      usageDashboard: "https://platform.openai.com/usage",
      createApiKey: "https://platform.openai.com/api-keys",
      pricingDocs: "https://openai.com/api/pricing/",
    },
    recommendation:
      "Keep OpenAI disabled in Auto Free mode unless you confirm your OpenAI Platform account has promotional credits and zero auto-recharge enabled. For guaranteed ₹0 usage, use Google Gemini Free Tier, Groq, Cerebras, OpenRouter :free models, Ollama, or LM Studio.",
  });
}
