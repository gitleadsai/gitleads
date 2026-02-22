import { createRequire } from "node:module";

const requireFromHere = createRequire(import.meta.url);
const githubServerEntrypoint = requireFromHere.resolve(
  "@modelcontextprotocol/server-github/dist/index.js",
);

export interface GithubRepositorySearchItem {
  id: number;
  full_name: string;
  html_url: string;
  description: string | null;
  stargazers_count: number;
  language: string | null;
  owner?: {
    login?: string;
  };
}

interface SearchRepositoriesResponse {
  items?: GithubRepositorySearchItem[];
  repositories?: GithubRepositorySearchItem[];
  results?: GithubRepositorySearchItem[];
}

function normalizeItems(payload: unknown): GithubRepositorySearchItem[] {
  if (!payload || typeof payload !== "object") {
    return [];
  }

  const maybePayload = payload as SearchRepositoriesResponse;
  const maybeArray = Array.isArray(maybePayload.items)
    ? maybePayload.items
    : Array.isArray(maybePayload.repositories)
      ? maybePayload.repositories
      : Array.isArray(maybePayload.results)
        ? maybePayload.results
        : Array.isArray(payload)
          ? (payload as GithubRepositorySearchItem[])
          : [];

  return maybeArray.filter(
    (item) =>
      typeof item?.id === "number" &&
      typeof item?.full_name === "string" &&
      typeof item?.html_url === "string",
  );
}

function parseJsonFromToolResult(result: unknown): SearchRepositoriesResponse {
  const response = result as {
    content?: Array<{ type?: string; text?: string }>;
    structuredContent?: unknown;
  };

  const structuredItems = normalizeItems(response.structuredContent);
  if (structuredItems.length) {
    return { items: structuredItems };
  }

  const text = (response.content || [])
    .filter((part) => part?.type === "text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("\n")
    .trim();

  if (!text) {
    return { items: [] };
  }

  const cleaned = text
    .replace(/```json\s*/gi, "")
    .replace(/```/g, "")
    .trim();

  const candidates = [cleaned];
  const objectMatch = cleaned.match(/\{[\s\S]*\}/);
  if (objectMatch?.[0]) {
    candidates.push(objectMatch[0]);
  }
  const arrayMatch = cleaned.match(/\[[\s\S]*\]/);
  if (arrayMatch?.[0]) {
    candidates.push(arrayMatch[0]);
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      const items = normalizeItems(parsed);
      if (items.length) {
        return { items };
      }
    } catch {
      continue;
    }
  }

  return { items: [] };
}

export async function searchRepositoriesWithMcp(
  query: string,
  githubAccessToken: string,
  perPage = 10,
): Promise<GithubRepositorySearchItem[]> {
  const { MCPClient } = await import("mcp-use");

  const client = MCPClient.fromDict({
    mcpServers: {
      github: {
        command: process.execPath,
        args: [githubServerEntrypoint],
        env: {
          GITHUB_PERSONAL_ACCESS_TOKEN: githubAccessToken,
        },
      },
    },
  });

  try {
    const session = await client.createSession("github");
    const result = await session.callTool("search_repositories", {
      query,
      perPage,
      page: 1,
    });
    const parsed = parseJsonFromToolResult(result);
    return Array.isArray(parsed.items) ? parsed.items : [];
  } finally {
    await client.close();
  }
}
