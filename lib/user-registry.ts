import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  ScanCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";

const ADMIN_GITHUB_LOGIN = "chasebrignac";

export interface UserRegistryEntry {
  userId: string;
  githubLogin: string;
  githubEmail: string | null;
  name: string | null;
  avatarUrl: string | null;
  createdAt: string;
  lastLoginAt: string;
  loginCount: number;
}

interface TrackUserLoginInput {
  userId: string;
  githubLogin: string;
  githubEmail?: string | null;
  name?: string | null;
  avatarUrl?: string | null;
  incrementLoginCount?: boolean;
}

let docClient: DynamoDBDocumentClient | null = null;

function getRegistryTableName(): string {
  const tableName = process.env.USER_REGISTRY_TABLE;
  if (!tableName) {
    throw new Error("USER_REGISTRY_TABLE is not configured.");
  }

  return tableName;
}

function getDocClient(): DynamoDBDocumentClient {
  if (docClient) {
    return docClient;
  }

  const region = process.env.AWS_REGION || "us-east-1";
  const client = new DynamoDBClient({ region });
  docClient = DynamoDBDocumentClient.from(client, {
    marshallOptions: {
      removeUndefinedValues: true,
    },
  });
  return docClient;
}

export function isAdminGithubLogin(githubLogin?: string | null): boolean {
  return githubLogin === ADMIN_GITHUB_LOGIN;
}

export async function trackUserLogin(input: TrackUserLoginInput): Promise<void> {
  if (!input.userId || !input.githubLogin) {
    return;
  }

  const now = new Date().toISOString();
  const incrementLoginCount = input.incrementLoginCount !== false;
  const baseUpdateExpression =
    "SET githubLogin = :githubLogin, githubEmail = :githubEmail, #name = :name, avatarUrl = :avatarUrl, lastLoginAt = :now, createdAt = if_not_exists(createdAt, :now)";

  await getDocClient().send(
    new UpdateCommand({
      TableName: getRegistryTableName(),
      Key: { userId: input.userId },
      UpdateExpression: incrementLoginCount
        ? `${baseUpdateExpression} ADD loginCount :one`
        : `${baseUpdateExpression}, loginCount = if_not_exists(loginCount, :zero)`,
      ExpressionAttributeNames: {
        "#name": "name",
      },
      ExpressionAttributeValues: {
        ":githubLogin": input.githubLogin,
        ":githubEmail": input.githubEmail ?? null,
        ":name": input.name ?? null,
        ":avatarUrl": input.avatarUrl ?? null,
        ":now": now,
        ...(incrementLoginCount ? { ":one": 1 } : { ":zero": 0 }),
      },
    }),
  );
}

export async function listRegisteredUsers(): Promise<UserRegistryEntry[]> {
  const items: UserRegistryEntry[] = [];
  let lastEvaluatedKey: Record<string, unknown> | undefined;

  do {
    const result = await getDocClient().send(
      new ScanCommand({
        TableName: getRegistryTableName(),
        ExclusiveStartKey: lastEvaluatedKey,
        Limit: 200,
      }),
    );

    const batch = Array.isArray(result.Items) ? (result.Items as UserRegistryEntry[]) : [];
    for (const item of batch) {
      if (!item?.userId || !item?.githubLogin) {
        continue;
      }
      items.push({
        userId: String(item.userId),
        githubLogin: String(item.githubLogin),
        githubEmail: item.githubEmail ? String(item.githubEmail) : null,
        name: item.name ? String(item.name) : null,
        avatarUrl: item.avatarUrl ? String(item.avatarUrl) : null,
        createdAt: item.createdAt ? String(item.createdAt) : new Date(0).toISOString(),
        lastLoginAt: item.lastLoginAt ? String(item.lastLoginAt) : new Date(0).toISOString(),
        loginCount: Number(item.loginCount || 0),
      });
    }

    lastEvaluatedKey = result.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (lastEvaluatedKey);

  return items.sort(
    (a, b) => new Date(b.lastLoginAt).getTime() - new Date(a.lastLoginAt).getTime(),
  );
}
