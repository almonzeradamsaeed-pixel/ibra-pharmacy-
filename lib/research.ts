import { prisma } from "@/lib/prisma";
import { callAI, hasConfiguredAiProviders, RESEARCH_PROMPT } from "@/lib/ai";

type Topic = { id: string; title: string; query: string; cadence_hours: number };

export async function performResearch(topic: Topic, preferredProvider?: string | null) {
  const now = new Date();
  const run = await prisma.research_runs.create({ data: { topic_id: topic.id, status: "running" } });
  try {
    const searchKey = process.env.TAVILY_API_KEY;
    if (!searchKey) throw new Error("TAVILY_API_KEY is not configured.");
    if (!hasConfiguredAiProviders()) throw new Error("No AI provider is configured.");

    const response = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { Authorization: `Bearer ${searchKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        query: topic.query,
        search_depth: "basic",
        max_results: 5,
        include_answer: false,
        include_raw_content: false,
        include_published_date: true,
        language: "ar",
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`Search provider failed (${response.status}).`);
    const data = await response.json();
    const sources = Array.isArray(data?.results)
      ? data.results.slice(0, 5).map((item: Record<string, unknown>) => ({
          title: typeof item.title === "string" ? item.title.slice(0, 300) : "مصدر",
          url: typeof item.url === "string" ? item.url : "",
          published_date: typeof item.published_date === "string" ? item.published_date : null,
          excerpt: typeof item.content === "string" ? item.content.slice(0, 1800) : "",
        })).filter((item: { url: string }) => item.url.startsWith("https://"))
      : [];
    if (sources.length === 0) throw new Error("No usable research sources returned.");

    const summary = await callAI([
      { role: "system", content: RESEARCH_PROMPT },
      { role: "user", content: JSON.stringify({ topic: topic.title, query: topic.query, sources }) },
    ], 1600, preferredProvider);
    const completed = await prisma.research_runs.update({
      where: { id: run.id },
      data: { status: "completed", summary, sources, completed_at: new Date() },
    });
    await prisma.research_topics.update({
      where: { id: topic.id },
      data: {
        last_run_at: now,
        next_run_at: new Date(now.getTime() + topic.cadence_hours * 60 * 60 * 1000),
      },
    });
    await prisma.ai_logs.create({
      data: {
        agent_name: "Researcher",
        task_type: "system_research",
        input_summary: topic.title,
        output_data: { runId: run.id, sourceCount: sources.length },
        status: "success",
        execution_time_ms: Date.now() - now.getTime(),
      },
    });
    return completed;
  } catch (error) {
    await prisma.research_runs.update({
      where: { id: run.id },
      data: {
        status: "error",
        error_message: error instanceof Error ? error.message.slice(0, 500) : "Research failed.",
        completed_at: new Date(),
      },
    });
    await prisma.research_topics.update({
      where: { id: topic.id },
      data: {
        last_run_at: now,
        next_run_at: new Date(now.getTime() + topic.cadence_hours * 60 * 60 * 1000),
      },
    });
    throw error;
  }
}

