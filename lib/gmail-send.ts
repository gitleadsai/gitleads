function encodeBase64Url(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

function createRawMessage(input: {
  to: string;
  subject: string;
  body: string;
}): string {
  const lines = [
    `To: ${input.to}`,
    `Subject: ${input.subject}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "",
    input.body,
  ];

  return encodeBase64Url(lines.join("\r\n"));
}

async function sendViaGmailMcp(input: {
  accessToken: string;
  to: string;
  subject: string;
  body: string;
}): Promise<boolean> {
  const mcpUrl = process.env.GMAIL_MCP_SERVER_URL;
  if (!mcpUrl) {
    return false;
  }

  const { MCPClient } = await import("mcp-use");

  const client = MCPClient.fromDict({
    mcpServers: {
      gmail: {
        url: mcpUrl,
        transport: "http",
        headers: {
          Authorization: `Bearer ${input.accessToken}`,
        },
      },
    },
  });

  try {
    const session = await client.createSession("gmail");
    await session.callTool("send_email", {
      to: [input.to],
      subject: input.subject,
      body: input.body,
      mimeType: "text/plain",
    });

    return true;
  } catch {
    return false;
  } finally {
    await client.close();
  }
}

async function sendViaGmailApi(input: {
  accessToken: string;
  to: string;
  subject: string;
  body: string;
}): Promise<boolean> {
  const raw = createRawMessage(input);
  const response = await fetch(
    "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ raw }),
    },
  );

  return response.ok;
}

export async function sendGmailMessage(input: {
  accessToken: string;
  to: string;
  subject: string;
  body: string;
}): Promise<{ success: boolean; provider: "mcp" | "gmail_api" | "none" }> {
  const sentViaMcp = await sendViaGmailMcp(input);
  if (sentViaMcp) {
    return { success: true, provider: "mcp" };
  }

  const sentViaApi = await sendViaGmailApi(input);
  if (sentViaApi) {
    return { success: true, provider: "gmail_api" };
  }

  return { success: false, provider: "none" };
}
