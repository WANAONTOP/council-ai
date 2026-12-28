import { v4 as uuidv4 } from "uuid";
import { fenceUntrustedContent } from "./security";
import type { SourceCitation } from "./types";

export async function runWebSearch(
  query: string,
  maxResults = 4
): Promise<{ contextText: string; citations: SourceCitation[] }> {
  if (process.env.NEXT_PUBLIC_COUNCIL_FREE_ONLY !== "false") {
    return { contextText: "", citations: [] };
  }
  const tavilyKey = process.env.TAVILY_API_KEY;
  const braveKey = process.env.BRAVE_SEARCH_API_KEY;

  try {
    if (tavilyKey) {
      const res = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: tavilyKey,
          query: query.slice(0, 300),
          max_results: maxResults,
          search_depth: "basic",
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          results?: Array<{ title: string; url: string; content: string }>;
        };
        const results = data.results ?? [];
        const citations: SourceCitation[] = results.map((r) => ({
          id: `web-${uuidv4().slice(0, 8)}`,
          title: r.title,
          url: r.url,
          snippet: r.content?.slice(0, 240),
          sourceType: "web",
          verificationStatus: "partially_verified",
        }));
        const blocks = results.map(
          (r, i) => `[Web ${i + 1}: ${r.title}] (${r.url})\n${r.content}`
        );
        return {
          contextText: blocks.length
            ? fenceUntrustedContent("web_search", blocks.join("\n\n"))
            : "",
          citations,
        };
      }
    }

    if (braveKey) {
      const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(
        query.slice(0, 300)
      )}&count=${maxResults}`;
      const res = await fetch(url, {
        headers: {
          Accept: "application/json",
          "X-Subscription-Token": braveKey,
        },
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          web?: { results?: Array<{ title: string; url: string; description: string }> };
        };
        const results = data.web?.results ?? [];
        const citations: SourceCitation[] = results.map((r) => ({
          id: `web-${uuidv4().slice(0, 8)}`,
          title: r.title,
          url: r.url,
          snippet: r.description?.slice(0, 240),
          sourceType: "web",
          verificationStatus: "partially_verified",
        }));
        const blocks = results.map(
          (r, i) => `[Web ${i + 1}: ${r.title}] (${r.url})\n${r.description}`
        );
        return {
          contextText: blocks.length
            ? fenceUntrustedContent("web_search", blocks.join("\n\n"))
            : "",
          citations,
        };
      }
    }
  } catch {
    // Graceful degradation when search API times out or is unavailable
  }

  return { contextText: "", citations: [] };
}
