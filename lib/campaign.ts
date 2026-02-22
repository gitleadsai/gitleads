import { enrichWithApollo } from "@/lib/apollo";
import {
  searchRepositoriesWithMcp,
  type GithubRepositorySearchItem,
} from "@/lib/mcp-github";

const GITHUB_API_BASE = "https://api.github.com";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3-flash-preview";

interface Contributor {
  login: string;
  contributions: number;
  avatar_url: string;
  html_url: string;
  type?: string;
}

interface GitHubUserProfile {
  login: string;
  name: string | null;
  email: string | null;
  avatar_url: string;
  bio: string | null;
  company: string | null;
  location: string | null;
  html_url: string;
  followers: number;
  public_repos: number;
  blog: string | null;
  type?: string;
}

interface GeminiQueryAnalysis {
  repos: string[];
  keywords: string[];
  languages: string[];
}

export interface CampaignLead {
  leadId: string;
  username: string;
  name: string;
  email: string | null;
  emailSource: "github_public" | "github_commits" | "apollo" | "none";
  avatarUrl: string;
  bio: string | null;
  company: string | null;
  location: string | null;
  linkedinUrl: string | null;
  githubUrl: string;
  followers: number;
  publicRepos: number;
  totalContributions: number;
  sourceRepo: string | null;
  repos: string[];
}

export interface CampaignPayload {
  campaignId: string;
  name: string;
  query: string;
  status: "completed";
  createdAt: string;
  repos: string[];
  totalContributors: number;
  enrichedCount: number;
  emailsFound: number;
  leads: CampaignLead[];
}

function githubHeaders(token: string): Record<string, string> {
  return {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    Authorization: `Bearer ${token}`,
  };
}

function cleanPrompt(prompt: string): string {
  return prompt.replace(/\s+/g, " ").trim();
}

const QUERY_STOP_WORDS = new Set([
  "a",
  "about",
  "an",
  "and",
  "are",
  "at",
  "build",
  "built",
  "campaign",
  "developers",
  "developer",
  "engineer",
  "engineers",
  "find",
  "for",
  "from",
  "have",
  "i",
  "ideal",
  "in",
  "is",
  "lead",
  "leads",
  "looking",
  "me",
  "my",
  "of",
  "on",
  "profile",
  "repos",
  "repositories",
  "search",
  "that",
  "the",
  "to",
  "want",
  "with",
]);

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function sanitizeRepoName(value: string): string | null {
  const cleaned = value.trim();
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(cleaned)) {
    return null;
  }

  return cleaned;
}

async function analyzeQueryWithGemini(
  prompt: string,
  geminiApiKey?: string,
): Promise<GeminiQueryAnalysis | null> {
  if (!geminiApiKey) {
    return null;
  }

  const analysisPrompt = `You are helping find software engineers with specific skills on GitHub.

Given this search query: "${prompt}"

Return strict JSON only with:
1. "repos": array of 5-12 concrete GitHub repos in "owner/repo" format.
2. "keywords": array of 3-6 short search keywords.
3. "languages": array of likely programming languages.

Output JSON only.`;

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(geminiApiKey)}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: analysisPrompt }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 600,
        },
      }),
    },
  );

  if (!response.ok) {
    console.warn("[campaign] Gemini analysis failed", {
      status: response.status,
    });
    return null;
  }

  const payload = (await response.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{
          text?: string;
        }>;
      };
    }>;
  };

  const text = payload.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || "")
    .join("\n")
    .trim();

  if (!text) {
    return null;
  }

  const cleaned = text.replace(/```json\s*/gi, "").replace(/```/g, "").trim();
  const objectMatch = cleaned.match(/\{[\s\S]*\}/);
  const jsonCandidate = objectMatch ? objectMatch[0] : cleaned;

  try {
    const parsed = JSON.parse(jsonCandidate) as Partial<GeminiQueryAnalysis>;
    const repos = toStringArray(parsed.repos)
      .map((repo) => sanitizeRepoName(repo))
      .filter((repo): repo is string => Boolean(repo));
    const keywords = toStringArray(parsed.keywords).map((keyword) =>
      keyword.replace(/[^a-zA-Z0-9+.#-\s]/g, "").trim(),
    );
    const languages = toStringArray(parsed.languages).map((language) =>
      language.replace(/[^a-zA-Z0-9+.#-\s]/g, "").trim(),
    );

    return {
      repos: [...new Set(repos)].slice(0, 12),
      keywords: [...new Set(keywords.filter(Boolean))].slice(0, 6),
      languages: [...new Set(languages.filter(Boolean))].slice(0, 5),
    };
  } catch {
    console.warn("[campaign] Gemini response parse failed");
    return null;
  }
}

function extractSearchTerms(prompt: string): string[] {
  return cleanPrompt(prompt)
    .toLowerCase()
    .replace(/[^a-z0-9+\-#.\s]/g, " ")
    .split(/\s+/)
    .filter((term) => term.length >= 2 && !QUERY_STOP_WORDS.has(term));
}

function buildRepoQueries(prompt: string, analysis: GeminiQueryAnalysis | null): string[] {
  const terms = extractSearchTerms(prompt);
  const primaryTerms = terms.slice(0, 7).join(" ");
  const secondaryTerms = terms.slice(0, 4).join(" ");
  const queries = new Set<string>();

  if (analysis?.keywords.length) {
    const keywordQuery = analysis.keywords.slice(0, 5).join(" ");
    if (keywordQuery) {
      queries.add(`${keywordQuery} fork:false archived:false`);
    }

    for (const language of analysis.languages.slice(0, 3)) {
      const normalizedLanguage = language.trim();
      if (!normalizedLanguage || !keywordQuery) {
        continue;
      }

      queries.add(
        `${keywordQuery} language:${normalizedLanguage} fork:false archived:false`,
      );
    }
  }

  if (primaryTerms) {
    queries.add(`${primaryTerms} in:name,description,readme fork:false archived:false`);
    queries.add(`${primaryTerms} in:name,description fork:false archived:false`);
  }

  if (secondaryTerms) {
    queries.add(`${secondaryTerms} fork:false archived:false`);
  }

  if (!queries.size && cleanPrompt(prompt)) {
    queries.add(`${cleanPrompt(prompt)} fork:false archived:false`);
  }

  return Array.from(queries);
}

function isLikelyBotLogin(login: string): boolean {
  return (
    /\[bot\]$/i.test(login) ||
    /-bot$/i.test(login) ||
    /^(renovate|dependabot|allcontributors)(\[bot\])?$/i.test(login)
  );
}

function campaignNameFromPrompt(prompt: string): string {
  const cleaned = cleanPrompt(prompt)
    .replace(/[^a-zA-Z0-9\s-]/g, "")
    .split(" ")
    .filter(Boolean)
    .slice(0, 5)
    .join(" ");

  if (!cleaned) {
    return "GitHub Outreach Campaign";
  }

  return `${cleaned} Campaign`;
}

function buildEmptyCampaign(prompt: string, createdAt: string): CampaignPayload {
  return {
    campaignId: `camp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    name: campaignNameFromPrompt(prompt),
    query: prompt,
    status: "completed",
    createdAt,
    repos: [],
    totalContributors: 0,
    enrichedCount: 0,
    emailsFound: 0,
    leads: [],
  };
}

async function searchRepositoriesWithMcpQueries(
  queries: string[],
  githubToken: string,
): Promise<GithubRepositorySearchItem[]> {
  const deduped = new Map<number, GithubRepositorySearchItem>();

  for (const query of queries) {
    try {
      const repositories = await searchRepositoriesWithMcp(query, githubToken, 10);
      for (const repository of repositories) {
        deduped.set(repository.id, repository);
        if (deduped.size >= 20) {
          break;
        }
      }

      if (deduped.size >= 20) {
        break;
      }
    } catch (error) {
      console.warn("[campaign] MCP search failed", {
        query,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return Array.from(deduped.values()).slice(0, 20);
}

async function searchRepositoriesFallback(
  queries: string[],
  githubToken: string,
): Promise<GithubRepositorySearchItem[]> {
  const deduped = new Map<number, GithubRepositorySearchItem>();

  for (const query of queries) {
    const url = `${GITHUB_API_BASE}/search/repositories?q=${encodeURIComponent(query)}&per_page=10`;
    const response = await fetch(url, {
      headers: githubHeaders(githubToken),
    });

    if (!response.ok) {
      console.warn("[campaign] GitHub search fallback failed", {
        query,
        status: response.status,
      });
      continue;
    }

    const data = (await response.json()) as { items?: GithubRepositorySearchItem[] };
    const items = Array.isArray(data.items) ? data.items : [];
    for (const item of items) {
      deduped.set(item.id, item);
      if (deduped.size >= 20) {
        break;
      }
    }

    if (deduped.size >= 20) {
      break;
    }
  }

  return Array.from(deduped.values()).slice(0, 20);
}

async function getRepoContributors(
  repoFullName: string,
  githubToken: string,
): Promise<Contributor[]> {
  const response = await fetch(
    `${GITHUB_API_BASE}/repos/${repoFullName}/contributors?per_page=30`,
    {
      headers: githubHeaders(githubToken),
    },
  );

  if (!response.ok) {
    return [];
  }

  const contributors = (await response.json()) as Contributor[];
  const humanContributors = contributors.filter(
    (contributor) =>
      contributor.login &&
      contributor.type !== "Bot" &&
      !isLikelyBotLogin(contributor.login),
  );

  const prioritized = humanContributors
    .filter((contributor) => contributor.contributions >= 2)
    .slice(0, 10);

  if (prioritized.length) {
    return prioritized;
  }

  return humanContributors
    .filter((contributor) => contributor.contributions >= 1)
    .slice(0, 10);
}

async function getGitHubUser(
  username: string,
  githubToken: string,
): Promise<GitHubUserProfile | null> {
  const response = await fetch(`${GITHUB_API_BASE}/users/${username}`, {
    headers: githubHeaders(githubToken),
  });

  if (!response.ok) {
    return null;
  }

  return (await response.json()) as GitHubUserProfile;
}

async function extractEmailFromCommits(
  username: string,
  repoFullName: string,
  githubToken: string,
): Promise<string | null> {
  const response = await fetch(
    `${GITHUB_API_BASE}/repos/${repoFullName}/commits?author=${encodeURIComponent(username)}&per_page=5`,
    {
      headers: githubHeaders(githubToken),
    },
  );

  if (!response.ok) {
    return null;
  }

  const commits = (await response.json()) as Array<{
    commit?: {
      author?: {
        email?: string;
      };
    };
  }>;

  for (const commit of commits) {
    const email = commit?.commit?.author?.email;
    if (email && !email.includes("noreply.github.com")) {
      return email;
    }
  }

  return null;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) {
        return;
      }

      results[index] = await mapper(items[index], index);
    }
  });

  await Promise.all(workers);
  return results;
}

export async function runGitHubCampaign(input: {
  prompt: string;
  githubToken: string;
  apolloApiKey?: string;
  geminiApiKey?: string;
}): Promise<CampaignPayload> {
  const prompt = cleanPrompt(input.prompt);
  const createdAt = new Date().toISOString();

  const geminiAnalysis = await analyzeQueryWithGemini(prompt, input.geminiApiKey);
  const queryCandidates = buildRepoQueries(prompt, geminiAnalysis);

  console.info("[campaign] Starting run", {
    prompt,
    geminiRepos: geminiAnalysis?.repos.length || 0,
    queryCandidates: queryCandidates.length,
  });

  const mcpRepositories = queryCandidates.length
    ? await searchRepositoriesWithMcpQueries(queryCandidates, input.githubToken)
    : [];
  console.info("[campaign] MCP search completed", {
    repos: mcpRepositories.length,
  });

  const fallbackRepositories =
    queryCandidates.length && mcpRepositories.length < 8
      ? await searchRepositoriesFallback(queryCandidates, input.githubToken)
      : [];

  if (fallbackRepositories.length) {
    console.info("[campaign] REST search completed", {
      repos: fallbackRepositories.length,
      attemptedQueries: queryCandidates.length,
    });
  }

  const repoNames = [
    ...new Set([
      ...(geminiAnalysis?.repos || []),
      ...mcpRepositories.map((repo) => repo.full_name).filter(Boolean),
      ...fallbackRepositories.map((repo) => repo.full_name).filter(Boolean),
    ]),
  ].slice(0, 12);

  console.info("[campaign] Repository shortlist", {
    count: repoNames.length,
    sample: repoNames.slice(0, 3),
  });

  if (!repoNames.length) {
    return buildEmptyCampaign(prompt, createdAt);
  }

  const contributorMap = new Map<
    string,
    {
      username: string;
      avatarUrl: string;
      githubUrl: string;
      totalContributions: number;
      repos: Set<string>;
      repoContributions: Map<string, number>;
    }
  >();

  const contributorsPerRepo = await mapWithConcurrency(repoNames, 3, async (repo) => {
    const contributors = await getRepoContributors(repo, input.githubToken);
    return { repo, contributors };
  });

  for (const entry of contributorsPerRepo) {
    for (const contributor of entry.contributors) {
      const existing = contributorMap.get(contributor.login);
      if (existing) {
        existing.totalContributions += contributor.contributions;
        existing.repos.add(entry.repo);
        existing.repoContributions.set(
          entry.repo,
          (existing.repoContributions.get(entry.repo) || 0) + contributor.contributions,
        );
      } else {
        contributorMap.set(contributor.login, {
          username: contributor.login,
          avatarUrl: contributor.avatar_url,
          githubUrl: contributor.html_url,
          totalContributions: contributor.contributions,
          repos: new Set([entry.repo]),
          repoContributions: new Map([[entry.repo, contributor.contributions]]),
        });
      }
    }
  }

  const contributorEntries = Array.from(contributorMap.values())
    .sort((a, b) => b.totalContributions - a.totalContributions)
    .slice(0, 40);

  console.info("[campaign] Contributors collected", {
    uniqueContributors: contributorMap.size,
    shortlistedContributors: contributorEntries.length,
  });

  const leads = (
    await mapWithConcurrency(contributorEntries, 5, async (candidate) => {
      const profile = await getGitHubUser(candidate.username, input.githubToken);
      if (!profile) {
        return null;
      }

      if (profile.type === "Bot" || isLikelyBotLogin(profile.login)) {
        return null;
      }

      const repoList = Array.from(candidate.repoContributions.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([repo]) => repo);
      const sourceRepo = repoList[0] || null;

      let email = profile.email;
      let emailSource: CampaignLead["emailSource"] = email ? "github_public" : "none";

      if (!email && sourceRepo) {
        const commitEmail = await extractEmailFromCommits(
          candidate.username,
          sourceRepo,
          input.githubToken,
        );
        if (commitEmail) {
          email = commitEmail;
          emailSource = "github_commits";
        }
      }

      let linkedinUrl: string | null =
        profile.blog && profile.blog.includes("linkedin.com") ? profile.blog : null;
      let location = profile.location;

      if (input.apolloApiKey) {
        const fullName = profile.name || "";
        const [firstName = null, ...lastParts] = fullName.split(" ").filter(Boolean);
        const lastName = lastParts.length ? lastParts.join(" ") : null;

        const apolloData = await enrichWithApollo(input.apolloApiKey, {
          email,
          firstName,
          lastName,
          company: profile.company,
        });

        if (!email && apolloData?.email) {
          email = apolloData.email;
          emailSource = "apollo";
        }

        if (!linkedinUrl && apolloData?.linkedinUrl) {
          linkedinUrl = apolloData.linkedinUrl;
        }

        if (!location) {
          const pieces = [apolloData?.city, apolloData?.state, apolloData?.country].filter(Boolean);
          location = pieces.length ? pieces.join(", ") : location;
        }
      }

      return {
        leadId: `lead_${candidate.username}`,
        username: candidate.username,
        name: profile.name || candidate.username,
        email: email || null,
        emailSource,
        avatarUrl: profile.avatar_url,
        bio: profile.bio,
        company: profile.company,
        location: location || null,
        linkedinUrl,
        githubUrl: profile.html_url,
        followers: profile.followers,
        publicRepos: profile.public_repos,
        totalContributions: candidate.totalContributions,
        sourceRepo,
        repos: repoList,
      } satisfies CampaignLead;
    })
  ).filter((lead): lead is CampaignLead => Boolean(lead));

  const campaignId = `camp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  console.info("[campaign] Run complete", {
    repos: repoNames.length,
    totalContributors: contributorMap.size,
    leads: leads.length,
    emailsFound: leads.filter((lead) => Boolean(lead.email)).length,
  });

  return {
    campaignId,
    name: campaignNameFromPrompt(prompt),
    query: prompt,
    status: "completed",
    createdAt,
    repos: repoNames,
    totalContributors: contributorMap.size,
    enrichedCount: leads.length,
    emailsFound: leads.filter((lead) => lead.email).length,
    leads,
  };
}
