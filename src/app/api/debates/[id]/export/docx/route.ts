import { NextRequest, NextResponse } from "next/server";
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import { getDebate } from "@/lib/store";

export const runtime = "nodejs";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const debate = getDebate(id);
  if (!debate || !debate.finalAnswer) {
    return NextResponse.json({ error: "Final answer not found" }, { status: 404 });
  }

  const fa = debate.finalAnswer;
  const children: Paragraph[] = [
    new Paragraph({
      text: "Council AI — Final Consensus Report",
      heading: HeadingLevel.TITLE,
    }),
    new Paragraph({
      children: [
        new TextRun({ text: "Task: ", bold: true }),
        new TextRun({ text: debate.taskPrompt }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({ text: "Mode: ", bold: true }),
        new TextRun({
          text: `${debate.mode} | Tokens: ${debate.totalTokens} | Est. Cost: $${debate.estimatedCostUsd.toFixed(4)} | Version: v${fa.version}`,
        }),
      ],
    }),
    new Paragraph({ text: "" }),
    new Paragraph({ text: "Executive Summary", heading: HeadingLevel.HEADING_1 }),
    new Paragraph({ text: fa.executiveSummary }),
    new Paragraph({ text: "Best Solution", heading: HeadingLevel.HEADING_1 }),
    new Paragraph({ text: fa.bestSolution }),
    new Paragraph({ text: "Detailed Explanation", heading: HeadingLevel.HEADING_1 }),
    new Paragraph({ text: fa.detailedExplanation }),
    new Paragraph({ text: "Implementation Steps", heading: HeadingLevel.HEADING_1 }),
    ...fa.implementationSteps.map(
      (step, i) => new Paragraph({ text: `${i + 1}. ${step}` })
    ),
    new Paragraph({ text: "Supporting Evidence", heading: HeadingLevel.HEADING_1 }),
    ...fa.supportingEvidence.map((item) => new Paragraph({ text: `• ${item}` })),
    new Paragraph({ text: "Risks & Limitations", heading: HeadingLevel.HEADING_1 }),
    ...fa.risksAndLimitations.map((item) => new Paragraph({ text: `• ${item}` })),
    new Paragraph({ text: "Alternative Solutions", heading: HeadingLevel.HEADING_1 }),
    ...fa.alternativeSolutions.map((item) => new Paragraph({ text: `• ${item}` })),
    new Paragraph({ text: "Unresolved Disagreements", heading: HeadingLevel.HEADING_1 }),
    ...fa.unresolvedDisagreements.map((item) => new Paragraph({ text: `• ${item}` })),
    new Paragraph({ text: "Final Recommendation", heading: HeadingLevel.HEADING_1 }),
    new Paragraph({ text: fa.finalRecommendation }),
  ];

  const doc = new Document({
    sections: [{ properties: {}, children }],
  });

  const buffer = await Packer.toBuffer(doc);
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="council-ai-${debate.id}-v${fa.version}.docx"`,
    },
  });
}
