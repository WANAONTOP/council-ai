import { NextRequest, NextResponse } from "next/server";
import { discoverProviderModels } from "@/lib/providers/free";
import { providerIdSchema, redactErrorMessage } from "@/lib/security";
import { resolveProviderCredentials } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const providerParam = req.nextUrl.searchParams.get("provider");
  const parsed = providerIdSchema.safeParse(providerParam);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid provider id" }, { status: 400 });
  }

  try {
    const creds = resolveProviderCredentials(parsed.data);
    const models = await discoverProviderModels(
      parsed.data,
      creds.apiKey,
      creds.baseUrl
    );
    return NextResponse.json({
      provider: parsed.data,
      models,
      count: models.length,
    });
  } catch (err) {
    return NextResponse.json(
      { provider: parsed.data, models: [], error: redactErrorMessage(err) },
      { status: 500 }
    );
  }
}
