"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { signIn, signOut, useSession } from "next-auth/react";

interface CampaignLead {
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

interface Campaign {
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

interface GmailStatus {
  connected: boolean;
  email?: string;
  expiresAt?: number;
}

const PENDING_PROMPT_KEY = "gitleads_pending_prompt";

function displayLeadName(name: string | null | undefined, username: string): string {
  const normalized = (name || "").trim();
  if (!normalized || normalized.toLowerCase() === username.toLowerCase()) {
    return "-";
  }

  return normalized;
}

export default function LandingPage() {
  const { data: session, status } = useSession();
  const authenticated = status === "authenticated";
  const isAdminUser = session?.user?.githubLogin === "chasebrignac";

  const [prompt, setPrompt] = useState("");
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [gmailStatus, setGmailStatus] = useState<GmailStatus>({ connected: false });
  const [selectedLeadIds, setSelectedLeadIds] = useState<Set<string>>(new Set());
  const [outreachSubject, setOutreachSubject] = useState("Quick intro from Git Leads");
  const [outreachBody, setOutreachBody] = useState(
    "Hi {{name}},\n\nI found your work through your GitHub activity and thought you might be a fit for our current opportunity.\n\nIf you are open to a quick chat this week, I can share details.\n\nBest,",
  );
  const [sendingOutreach, setSendingOutreach] = useState(false);
  const [outreachResult, setOutreachResult] = useState<string | null>(null);
  const selectAllCheckboxRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!authenticated) {
      setGmailStatus({ connected: false });
      return;
    }

    void fetch("/api/gmail/status", { cache: "no-store" })
      .then((response) => {
        if (!response.ok) {
          throw new Error("Failed to fetch Gmail status");
        }

        return response.json() as Promise<GmailStatus>;
      })
      .then((result) => setGmailStatus(result))
      .catch(() => setGmailStatus({ connected: false }));
  }, [authenticated]);

  useEffect(() => {
    if (!authenticated || loading) {
      return;
    }

    const pendingPrompt = localStorage.getItem(PENDING_PROMPT_KEY);
    if (!pendingPrompt) {
      return;
    }

    localStorage.removeItem(PENDING_PROMPT_KEY);
    setPrompt(pendingPrompt);
    void startCampaign(pendingPrompt);
  }, [authenticated, loading]);

  const leadsWithEmail = useMemo(
    () => (campaign?.leads || []).filter((lead) => Boolean(lead.email)),
    [campaign],
  );
  const campaignLeadIds = useMemo(
    () => (campaign?.leads || []).map((lead) => lead.leadId),
    [campaign],
  );
  const allLeadsSelected = useMemo(
    () => campaignLeadIds.length > 0 && campaignLeadIds.every((leadId) => selectedLeadIds.has(leadId)),
    [campaignLeadIds, selectedLeadIds],
  );
  const someLeadsSelected = useMemo(
    () => campaignLeadIds.some((leadId) => selectedLeadIds.has(leadId)) && !allLeadsSelected,
    [allLeadsSelected, campaignLeadIds, selectedLeadIds],
  );

  useEffect(() => {
    const defaults = leadsWithEmail.slice(0, 20).map((lead) => lead.leadId);
    setSelectedLeadIds(new Set(defaults));
  }, [campaign, leadsWithEmail]);

  useEffect(() => {
    if (selectAllCheckboxRef.current) {
      selectAllCheckboxRef.current.indeterminate = someLeadsSelected;
    }
  }, [someLeadsSelected]);

  async function startCampaign(query: string) {
    const trimmed = query.trim();
    if (!trimmed) {
      return;
    }

    setLoading(true);
    setError(null);
    setOutreachResult(null);

    try {
      const response = await fetch("/api/campaigns/start", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ prompt: trimmed }),
      });

      const payload = (await response.json().catch(() => null)) as
        | {
            error?: string;
            campaign?: Campaign;
          }
        | null;

      if (!response.ok || !payload?.campaign) {
        throw new Error(payload?.error || "Campaign generation failed.");
      }

      setCampaign(payload.campaign);
    } catch (campaignError) {
      setError(
        campaignError instanceof Error
          ? campaignError.message
          : "Campaign generation failed.",
      );
    } finally {
      setLoading(false);
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();

    if (!prompt.trim()) {
      return;
    }

    if (!authenticated) {
      localStorage.setItem(PENDING_PROMPT_KEY, prompt.trim());
      await signIn("github", { callbackUrl: "/" });
      return;
    }

    await startCampaign(prompt);
  }

  async function connectGmail() {
    window.location.href = "/api/gmail/connect";
  }

  async function disconnectGmail() {
    await fetch("/api/gmail/disconnect", { method: "POST" });
    setGmailStatus({ connected: false });
  }

  async function sendOutreach() {
    if (!campaign) {
      return;
    }

    if (!gmailStatus.connected) {
      await connectGmail();
      return;
    }

    const recipients = campaign.leads
      .filter((lead) => lead.email && selectedLeadIds.has(lead.leadId))
      .map((lead) => ({
        email: lead.email as string,
        name: displayLeadName(lead.name, lead.username) === "-" ? undefined : lead.name,
        username: lead.username,
      }));

    if (!recipients.length) {
      setOutreachResult("Select at least one lead with a valid email.");
      return;
    }

    setSendingOutreach(true);
    setOutreachResult(null);

    try {
      const response = await fetch("/api/outreach/send", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          recipients,
          subject: outreachSubject,
          body: outreachBody,
        }),
      });

      const payload = (await response.json().catch(() => null)) as
        | {
            error?: string;
            sentCount?: number;
            failedCount?: number;
          }
        | null;

      if (!response.ok) {
        throw new Error(payload?.error || "Failed to send outreach.");
      }

      setOutreachResult(
        `Sent ${payload?.sentCount ?? 0} email(s). Failed: ${payload?.failedCount ?? 0}.`,
      );
    } catch (sendError) {
      setOutreachResult(
        sendError instanceof Error ? sendError.message : "Failed to send outreach.",
      );
    } finally {
      setSendingOutreach(false);
    }
  }

  function toggleLead(leadId: string) {
    setSelectedLeadIds((previous) => {
      const next = new Set(previous);
      if (next.has(leadId)) {
        next.delete(leadId);
      } else {
        next.add(leadId);
      }

      return next;
    });
  }

  function toggleAllLeads() {
    setSelectedLeadIds((previous) => {
      if (!campaignLeadIds.length) {
        return new Set();
      }

      const everySelected = campaignLeadIds.every((leadId) => previous.has(leadId));
      if (everySelected) {
        return new Set();
      }

      return new Set(campaignLeadIds);
    });
  }

  return (
    <div>
      <nav id="mainNav">
        <Link href="/" className="logo">
          🐙 Git Leads
        </Link>
        <ul className="nav-links">
          <li>
            <a href="#campaign">Campaign</a>
          </li>
          <li>
            <a href="#results">Leads</a>
          </li>
          <li>
            <a href="#outreach">Outreach</a>
          </li>
          {isAdminUser ? (
            <li>
              <Link href="/users">Users</Link>
            </li>
          ) : null}
        </ul>
        <div className="nav-actions">
          <a
            className="nav-github-link"
            href="https://github.com/gitleadsai/gitleads"
            target="_blank"
            rel="noreferrer"
            aria-label="Open GitLeads on GitHub"
            title="GitHub"
          >
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 .5C5.649.5.5 5.649.5 12c0 5.082 3.292 9.395 7.86 10.916.575.106.785-.25.785-.556 0-.274-.011-1.181-.016-2.143-3.197.695-3.872-1.356-3.872-1.356-.523-1.328-1.278-1.681-1.278-1.681-1.045-.715.08-.7.08-.7 1.156.081 1.764 1.187 1.764 1.187 1.027 1.761 2.695 1.252 3.352.957.104-.744.402-1.252.732-1.54-2.552-.29-5.237-1.276-5.237-5.68 0-1.255.448-2.282 1.182-3.087-.119-.289-.512-1.456.112-3.036 0 0 .964-.308 3.16 1.179A10.932 10.932 0 0 1 12 6.037c.972.004 1.951.132 2.865.388 2.194-1.487 3.156-1.18 3.156-1.18.626 1.582.233 2.749.115 3.037.736.806 1.18 1.832 1.18 3.087 0 4.414-2.69 5.386-5.248 5.672.413.355.78 1.053.78 2.124 0 1.534-.014 2.771-.014 3.149 0 .309.207.668.79.555C20.21 21.393 23.5 17.08 23.5 12c0-6.351-5.149-11.5-11.5-11.5Z" />
            </svg>
          </a>
          <button
            type="button"
            className="nav-btn"
            onClick={() => {
              if (authenticated) {
                void signOut({ callbackUrl: "/" });
              } else {
                void signIn("github", { callbackUrl: "/" });
              }
            }}
          >
            {authenticated ? "SIGN OUT" : "LOGIN WITH GITHUB"}
          </button>
        </div>
      </nav>

      <section className="hero" id="campaign">
        <div className="search-container">
          <form className="search-form" onSubmit={onSubmit}>
            <textarea
              className="search-input"
              placeholder="Describe your ideal GitHub lead profile..."
              rows={1}
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
            />
            <button type="submit" className="submit-btn" disabled={loading}>
              <svg fill="none" viewBox="0 0 24 24" strokeWidth="2">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M4.5 10.5L12 3m0 0l7.5 7.5M12 3v18"
                />
              </svg>
            </button>
          </form>
          {error ? <p className="error-line">{error}</p> : null}
        </div>
      </section>

      <section className="cards-section">
        <div className="cards-container">
          <div className="card">
            <div className="card-glow" />
            <div className="card-content">
              <span className="card-step">Step 1</span>
              <h3 className="card-title">Authenticate with GitHub</h3>
              <p className="card-description">
                Use GitHub OAuth for user-level repo search and contributor discovery.
              </p>
            </div>
          </div>
          <div className="card">
            <div className="card-glow" />
            <div className="card-content">
              <span className="card-step">Step 2</span>
              <h3 className="card-title">Run MCP search campaign</h3>
              <p className="card-description">
                Campaign prompt triggers an MCP-backed GitHub repository and contributor search.
              </p>
            </div>
          </div>
          <div className="card">
            <div className="card-glow" />
            <div className="card-content">
              <span className="card-step">Step 3</span>
              <h3 className="card-title">Enrich and outreach</h3>
              <p className="card-description">
                Leads are enriched with Apollo and can be emailed through connected Gmail.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="pricing-section" id="results">
        <div className="card">
          <div className="card-glow" />
          <div className="pricing-card">
            <h2 className="pricing-title">Campaign Output</h2>
            <p className="pricing-subtitle">
              {campaign
                ? `${campaign.name} · ${campaign.enrichedCount} leads · ${campaign.emailsFound} emails`
                : "Run a prompt above to generate your first lead list."}
            </p>

            {loading ? <p className="status-line">Running campaign...</p> : null}

            {campaign ? (
              <>
                <div className="stats-grid">
                  <div className="stat-chip">
                    <p className="stat-label">Repos</p>
                    <p className="stat-value">{campaign.repos.length}</p>
                  </div>
                  <div className="stat-chip">
                    <p className="stat-label">Contributors</p>
                    <p className="stat-value">{campaign.totalContributors}</p>
                  </div>
                  <div className="stat-chip">
                    <p className="stat-label">Enriched Leads</p>
                    <p className="stat-value">{campaign.enrichedCount}</p>
                  </div>
                  <div className="stat-chip">
                    <p className="stat-label">Emails Found</p>
                    <p className="stat-value">{campaign.emailsFound}</p>
                  </div>
                </div>

                <div className="leads-table-wrap">
                  <table className="leads-table">
                    <thead>
                      <tr>
                        <th>
                          <label className="select-all-label">
                            <input
                              ref={selectAllCheckboxRef}
                              type="checkbox"
                              checked={allLeadsSelected}
                              onChange={toggleAllLeads}
                              aria-label={allLeadsSelected ? "Unselect all leads" : "Select all leads"}
                            />
                            <span>Select</span>
                          </label>
                        </th>
                        <th>Engineer</th>
                        <th>Name</th>
                        <th>Email</th>
                        <th>Source</th>
                        <th>Contribs</th>
                        <th>Location</th>
                      </tr>
                    </thead>
                    <tbody>
                      {campaign.leads.map((lead) => (
                        <tr key={lead.leadId}>
                          <td>
                            <input
                              type="checkbox"
                              checked={selectedLeadIds.has(lead.leadId)}
                              onChange={() => toggleLead(lead.leadId)}
                            />
                          </td>
                          <td>
                            <a
                              className="lead-person lead-person-link"
                              href={lead.githubUrl}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <Image
                                src={lead.avatarUrl}
                                alt={lead.username}
                                width={32}
                                height={32}
                              />
                              <div>
                                <span className="lead-name">@{lead.username}</span>
                              </div>
                            </a>
                          </td>
                          <td>{displayLeadName(lead.name, lead.username)}</td>
                          <td>{lead.email || "-"}</td>
                          <td>
                            {lead.sourceRepo || lead.repos[0] ? (
                              <a
                                className="repo-link"
                                href={`https://github.com/${lead.sourceRepo || lead.repos[0]}`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                {lead.sourceRepo || lead.repos[0]}
                              </a>
                            ) : (
                              "-"
                            )}
                          </td>
                          <td>{lead.totalContributions}</td>
                          <td>{lead.location || "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : null}
          </div>
        </div>
      </section>

      <section className="outreach-section" id="outreach">
        <div className="card">
          <div className="card-glow" />
          <div className="pricing-card">
            <h2 className="pricing-title">Outreach</h2>
            <p className="pricing-subtitle">
              {gmailStatus.connected
                ? `Gmail connected${gmailStatus.email ? `: ${gmailStatus.email}` : ""}`
                : "Connect Gmail to send outreach."}
            </p>

            <div className="outreach-actions">
              {!gmailStatus.connected ? (
                <button type="button" className="management-btn-primary" onClick={connectGmail}>
                  Connect Gmail
                </button>
              ) : (
                <button
                  type="button"
                  className="management-btn-secondary"
                  onClick={disconnectGmail}
                >
                  Disconnect Gmail
                </button>
              )}
            </div>

            <label className="management-label">Subject</label>
            <input
              className="management-input"
              value={outreachSubject}
              onChange={(event) => setOutreachSubject(event.target.value)}
            />

            <label className="management-label">Message</label>
            <textarea
              className="management-input outreach-textarea"
              value={outreachBody}
              onChange={(event) => setOutreachBody(event.target.value)}
            />

            <p className="helper-line">
              {selectedLeadIds.size} selected lead(s), {leadsWithEmail.length} with valid email.
            </p>

            <button
              type="button"
              className="management-btn-primary"
              disabled={sendingOutreach || !campaign}
              onClick={sendOutreach}
            >
              {sendingOutreach ? "Sending..." : "Send Outreach"}
            </button>

            {outreachResult ? <p className="status-line">{outreachResult}</p> : null}
          </div>
        </div>
      </section>

      <div className="announcement">
        <span className="announcement-text">
          Powered by GitHub MCP + Apollo enrichment + Gmail send
        </span>
      </div>

      <footer className="site-footer">
        <div className="site-footer-inner">
          <a className="site-footer-link" href="mailto:chase.brignac@gmail.com">
            Contact
          </a>
          <a
            className="site-footer-link"
            href="https://www.gitleads.ai"
            target="_blank"
            rel="noreferrer"
          >
            Git Leads
          </a>
        </div>
      </footer>
    </div>
  );
}
