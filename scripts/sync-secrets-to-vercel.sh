#!/usr/bin/env bash
set -euo pipefail

if ! command -v aws >/dev/null 2>&1; then
  echo "aws CLI is required"
  exit 1
fi

if ! command -v jq >/dev/null 2>&1; then
  echo "jq is required"
  exit 1
fi

if ! command -v vercel >/dev/null 2>&1; then
  echo "vercel CLI is required"
  exit 1
fi

SECRET_ID="${1:-}"
TARGET_ENV="${2:-production}"

if [[ -z "$SECRET_ID" ]]; then
  echo "Usage: $0 <aws_secrets_manager_secret_id> [production|preview|development]"
  exit 1
fi

echo "Fetching secret JSON from AWS Secrets Manager: $SECRET_ID"
SECRET_JSON="$(aws secretsmanager get-secret-value --secret-id "$SECRET_ID" --query SecretString --output text)"

echo "$SECRET_JSON" | jq -r 'to_entries[] | @base64' | while IFS= read -r encoded; do
  entry="$(printf '%s' "$encoded" | base64 --decode)"
  key="$(printf '%s' "$entry" | jq -r '.key')"
  value="$(printf '%s' "$entry" | jq -r '.value')"

  if [[ "$value" == "null" ]]; then
    continue
  fi

  echo "Syncing $key -> vercel ($TARGET_ENV)"

  # If env exists, remove it first to avoid interactive overwrite prompt.
  vercel env rm "$key" "$TARGET_ENV" --yes >/dev/null 2>&1 || true
  printf '%s' "$value" | vercel env add "$key" "$TARGET_ENV" --yes >/dev/null
done

echo "Done."
