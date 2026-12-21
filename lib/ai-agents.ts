import roleConfig from "@/config/roles.json";

type RoleConfig = typeof roleConfig;
export type AiAgent = RoleConfig["agents"][number];
export type AiAgentId = AiAgent["id"];

const agentIds = new Set<string>(roleConfig.agents.map((agent) => agent.id));
const legacyAgentInstructions: Record<string, string> = roleConfig.legacyAgentInstructions;

function normalizeSearchText(value: string) {
  return value.trim().toLocaleLowerCase();
}

export function isAiAgentId(value: string): value is AiAgentId {
  return agentIds.has(value);
}

export function getAiAgent(value: string): AiAgent | undefined {
  return roleConfig.agents.find((agent) => agent.id === value);
}

export function getAiAgentInstructions(value: string): string | undefined {
  return getAiAgent(value)?.instructions ?? legacyAgentInstructions[value];
}

export function selectAiAgents(
  question: string,
  context: Record<string, unknown>,
): Array<{ agent_id: AiAgentId; activation_reason: string }> {
  const search = normalizeSearchText(
    [
      question,
      typeof context.domain === "string" ? context.domain : "",
      typeof context.location === "string" ? context.location : "",
      typeof context.interface === "string" ? context.interface : "",
    ].join(" "),
  );
  const activated = roleConfig.agents
    .filter((agent) =>
      agent.activation.keywords.some((keyword) =>
        search.includes(normalizeSearchText(keyword)),
      ) ||
      agent.activation.domains.some((domain) =>
        normalizeSearchText(
          [context.domain, context.location, context.interface]
            .filter((value): value is string => typeof value === "string")
            .join(" "),
        ).includes(normalizeSearchText(domain)),
      ),
    )
    .map((agent) => ({
      agent_id: agent.id,
      activation_reason: "matched:configured_scope",
    }));

  if (activated.length === 0) {
    activated.push({
      agent_id: roleConfig.defaultAgent,
      activation_reason: "matched:default_research",
    });
  }
  return activated;
}
