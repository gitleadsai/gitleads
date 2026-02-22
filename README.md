# gitleads.ai

Clawspace-style landing page + GitHub lead generation.

Core flow:
- User submits campaign prompt on the homepage.
- If not authenticated, user signs in with GitHub OAuth.
- Backend runs GitHub repo search through `mcp-use` + GitHub MCP server.
- If configured, Gemini first maps prompt -> likely repos/keywords to improve relevance.
- Contributors are fetched and enriched with Apollo (if configured).
- Leads populate in the UI.
- User can connect Gmail and launch outreach.
- Admin-only `/users` dashboard lists signed-in users (restricted to `chasebrignac`).

## Stack

- Next.js App Router
- NextAuth (GitHub login)
- `mcp-use` + `@modelcontextprotocol/server-github`
- Optional Gemini prompt analysis (`GEMINI_API_KEY`)
- Optional Apollo enrichment (`APOLLO_API_KEY`)
- Optional DynamoDB user registry for `/users` admin page (`USER_REGISTRY_TABLE` + AWS creds)
- Gmail OAuth + Gmail API send (optional MCP send if `GMAIL_MCP_SERVER_URL` is set)

## Local Setup

1. Install deps
```bash
npm install
```

2. Configure environment
```bash
cp .env.example .env.local
```

3. Run dev server
```bash
npm run dev
```

## Vercel Deployment

1. Link/create project
```bash
vercel link
```

2. Set env vars manually (`vercel env add ...`) or sync from AWS Secrets Manager:
```bash
./scripts/sync-secrets-to-vercel.sh <secret-id> production
```

3. Deploy
```bash
vercel --prod
```

4. Attach domain
```bash
vercel domains add gitleads.ai
vercel domains add www.gitleads.ai
```

Then keep Namecheap DNS pointed at Vercel as configured.
