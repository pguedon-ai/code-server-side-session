import * as vscode from 'vscode';

/**
 * Known SecretStorage key patterns used by popular AI coding extensions.
 * These are used to auto-discover which secrets to sync.
 */
export const KNOWN_SECRET_KEYS: string[] = [
  // Roo Code / Zoo Code (shared lineage)
  'roo_cline_config_api_config',
  // Cline
  'cline_api_config',
  // Individual API keys (Roo Code / Zoo Code / Cline)
  'apiKey',
  'openRouterApiKey',
  'openAiApiKey',
  'anthropicApiKey',
  'geminiApiKey',
  'deepSeekApiKey',
  'requestyApiKey',
  'litellmApiKey',
  'openAiNativeApiKey',
  'moonshotApiKey',
  'mistralApiKey',
  'minimaxApiKey',
  'unboundApiKey',
  'xaiApiKey',
  'sambaNovaApiKey',
  'fireworksApiKey',
  'friendliApiKey',
  'vercelAiGatewayApiKey',
  'opencodeGoApiKey',
  'basetenApiKey',
  'ollamaApiKey',
  'awsAccessKey',
  'awsApiKey',
  'awsSecretKey',
  'awsSessionToken',
  'openRouterImageApiKey',
  // Codebase indexing keys
  'codeIndexOpenAiKey',
  'codeIndexQdrantApiKey',
  'codebaseIndexOpenAiCompatibleApiKey',
  'codebaseIndexGeminiApiKey',
  'codebaseIndexMistralApiKey',
  'codebaseIndexVercelAiGatewayApiKey',
  'codebaseIndexOpenRouterApiKey',
];

/**
 * Discover all secrets currently stored in VS Code's SecretStorage.
 * Since the VS Code API doesn't provide a way to enumerate all secrets,
 * we check known keys and also allow the user to configure custom keys.
 */
export async function discoverSecrets(
  context: vscode.ExtensionContext,
  customKeys: string[] = []
): Promise<Map<string, string>> {
  const allKeys = [...new Set([...KNOWN_SECRET_KEYS, ...customKeys])];
  const found = new Map<string, string>();

  for (const key of allKeys) {
    try {
      const value = await context.secrets.get(key);
      if (value !== undefined && value !== null && value !== '') {
        found.set(key, value);
      }
    } catch {
      // Key doesn't exist or can't be read — skip
    }
  }

  return found;
}

/**
 * Get the list of known keys plus user-configured custom keys.
 */
export function getAllKnownKeys(customKeys: string[] = []): string[] {
  return [...new Set([...KNOWN_SECRET_KEYS, ...customKeys])];
}
