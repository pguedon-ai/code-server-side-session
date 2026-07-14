import * as vscode from 'vscode';
import { exportSecrets, importSecrets, isSyncFileAvailable, getSyncFileMetadata } from './syncManager';
import { savePassphrase, loadPassphrase, hasPassphrase } from './crypto';
import { discoverSecrets } from './secretDiscovery';
import { linkAllConversationExtensions, getConversationSyncStatus, unlinkExtensionGlobalStorage, getCodeServerGlobalStoragePath, getVscodeServerGlobalStoragePath } from './conversationSync';
import { installAllAiExtensions, getInstallationStatus, getCodeServerExtensionsPath, getVscodeServerExtensionsPath } from './extensionInstaller';
import { ServerSyncPanelProvider } from './webviewPanel';

const EXTENSION_ID = 'pguedon-ai.code-server-side-session';
const PASSPHRASE_SECRET_KEY = 'secretsSync.passphrase';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const output = vscode.window.createOutputChannel('Secrets Sync');
  output.appendLine('[Secrets Sync] Extension activated');

  // --- Register sidebar webview ---
  const panelProvider = new ServerSyncPanelProvider(context);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(ServerSyncPanelProvider.viewType, panelProvider)
  );

  // --- Command: Set encryption passphrase ---
  context.subscriptions.push(
    vscode.commands.registerCommand('secretsSync.setEncryptionKey', async () => {
      const passphrase = await vscode.window.showInputBox({
        prompt: 'Enter a passphrase to encrypt your API keys on the server',
        password: true,
        placeHolder: 'Choose a strong passphrase...',
        validateInput: (value) => {
          if (value.length < 8) {
            return 'Passphrase must be at least 8 characters long.';
          }
          return null;
        },
      });

      if (!passphrase) {
        return;
      }

      const confirm = await vscode.window.showInputBox({
        prompt: 'Confirm your passphrase',
        password: true,
        placeHolder: 'Re-enter the passphrase...',
      });

      if (confirm !== passphrase) {
        vscode.window.showErrorMessage('Passphrases do not match. Please try again.');
        return;
      }

      // Save passphrase both to file (for server-side access) and to SecretStorage (for browser access)
      savePassphrase(passphrase);
      await context.secrets.store(PASSPHRASE_SECRET_KEY, passphrase);
      vscode.window.showInformationMessage('[Secrets Sync] Encryption passphrase set successfully.');
    })
  );

  // --- Command: Export secrets to server ---
  context.subscriptions.push(
    vscode.commands.registerCommand('secretsSync.export', async () => {
      const passphrase = await getPassphrase(context);
      if (!passphrase) {
        vscode.window.showWarningMessage(
          '[Secrets Sync] No passphrase set. Please run "Secrets Sync: Set encryption passphrase" first.'
        );
        return;
      }

      try {
        const result = await exportSecrets(context, passphrase);
        vscode.window.showInformationMessage(
          `[Secrets Sync] Exported ${result.exported} secrets to server (${result.skipped} empty keys skipped).`
        );
        output.appendLine(`Exported ${result.exported} secrets.`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        vscode.window.showErrorMessage(`[Secrets Sync] Export failed: ${message}`);
        output.appendLine(`Export error: ${message}`);
      }
    })
  );

  // --- Command: Import secrets from server ---
  context.subscriptions.push(
    vscode.commands.registerCommand('secretsSync.import', async () => {
      const passphrase = await getPassphrase(context);
      if (!passphrase) {
        vscode.window.showWarningMessage(
          '[Secrets Sync] No passphrase set. Please run "Secrets Sync: Set encryption passphrase" first.'
        );
        return;
      }

      try {
        const result = await importSecrets(context, passphrase);
        const message = `[Secrets Sync] Imported ${result.imported} secrets from server (${result.skipped} already in sync, ${result.conflicts} conflicts resolved).`;
        vscode.window.showInformationMessage(message);
        output.appendLine(message);

        // Suggest reload to let extensions pick up the new secrets
        const reload = await vscode.window.showInformationMessage(
          'Secrets imported. Reload window to apply changes?',
          'Reload Window',
          'Later'
        );
        if (reload === 'Reload Window') {
          await vscode.commands.executeCommand('workbench.action.reloadWindow');
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        vscode.window.showErrorMessage(`[Secrets Sync] Import failed: ${message}`);
        output.appendLine(`Import error: ${message}`);
      }
    })
  );

  // --- Command: List synced secret keys ---
  context.subscriptions.push(
    vscode.commands.registerCommand('secretsSync.listSyncedKeys', async () => {
      const config = vscode.workspace.getConfiguration('secretsSync');
      const customKeys = config.get<string[]>('knownExtensions', []);
      const secrets = await discoverSecrets(context, customKeys);

      if (secrets.size === 0) {
        vscode.window.showInformationMessage('[Secrets Sync] No secrets found in SecretStorage.');
        return;
      }

      const keyList = Array.from(secrets.keys()).sort();
      const meta = getSyncFileMetadata(context);

      output.clear();
      output.appendLine('=== Secrets Sync Status ===');
      output.appendLine('');
      output.appendLine(`Secrets in local SecretStorage: ${secrets.size}`);
      output.appendLine('');
      output.appendLine('Keys found:');
      for (const key of keyList) {
        output.appendLine(`  • ${key}`);
      }
      output.appendLine('');

      if (meta.exists) {
        output.appendLine(`Server sync file: available`);
        output.appendLine(`  Last updated: ${meta.updatedAt}`);
        output.appendLine(`  Secret count: ${meta.secretCount}`);
        output.appendLine(`  Machine ID: ${meta.machineId}`);
      } else {
        output.appendLine('Server sync file: not found');
      }

      output.show();
    })
  );

  // --- Command: Enable auto-sync ---
  context.subscriptions.push(
    vscode.commands.registerCommand('secretsSync.enableAutoSync', async () => {
      await vscode.workspace.getConfiguration('secretsSync').update('autoSyncOnStartup', true, vscode.ConfigurationTarget.Global);
      vscode.window.showInformationMessage('[Secrets Sync] Auto-sync on startup enabled.');
    })
  );

  // --- Command: Disable auto-sync ---
  context.subscriptions.push(
    vscode.commands.registerCommand('secretsSync.disableAutoSync', async () => {
      await vscode.workspace.getConfiguration('secretsSync').update('autoSyncOnStartup', false, vscode.ConfigurationTarget.Global);
      vscode.window.showInformationMessage('[Secrets Sync] Auto-sync on startup disabled.');
    })
  );

  // --- Command: Link conversation storage (create symlinks) ---
  context.subscriptions.push(
    vscode.commands.registerCommand('secretsSync.linkConversations', async () => {
      const confirm = await vscode.window.showWarningMessage(
        'This will replace extension data directories in .vscode-server with symlinks to code-server. Existing local conversations in .vscode-server may be lost. Continue?',
        { modal: true },
        'Yes, link conversations'
      );
      if (confirm !== 'Yes, link conversations') {
        return;
      }

      const results = linkAllConversationExtensions({ backupExisting: false });
      const created = results.filter(r => r.action === 'created').length;
      const already = results.filter(r => r.action === 'already-linked').length;
      const errors = results.filter(r => r.action === 'error');

      output.clear();
      output.appendLine('=== Conversation Sync Results ===');
      for (const r of results) {
        output.appendLine(`  ${r.extension}: ${r.action}${r.message ? ' — ' + r.message : ''}`);
      }
      output.show();

      if (errors.length > 0) {
        vscode.window.showErrorMessage(
          `[Secrets Sync] Linked ${created} conversations (${already} already linked, ${errors.length} errors). See output for details.`
        );
      } else {
        vscode.window.showInformationMessage(
          `[Secrets Sync] Linked ${created} conversations (${already} already linked). Conversations are now shared across all devices.`
        );
      }
    })
  );

  // --- Command: Show conversation sync status ---
  context.subscriptions.push(
    vscode.commands.registerCommand('secretsSync.conversationStatus', async () => {
      const status = getConversationSyncStatus();

      output.clear();
      output.appendLine('=== Conversation Sync Status ===');
      output.appendLine('');
      output.appendLine(`code-server globalStorage: ${getCodeServerGlobalStoragePath()}`);
      output.appendLine(`.vscode-server globalStorage: ${getVscodeServerGlobalStoragePath()}`);
      output.appendLine('');
      output.appendLine('Extension directories:');
      for (const s of status) {
        const icon = s.linked ? '✅' : '❌';
        output.appendLine(`  ${icon} ${s.extension}${s.target ? ' → ' + s.target : ''}`);
      }
      output.show();
    })
  );

  // --- Command: Unlink a conversation extension ---
  context.subscriptions.push(
    vscode.commands.registerCommand('secretsSync.unlinkConversation', async () => {
      const status = getConversationSyncStatus();
      const linked = status.filter(s => s.linked);

      if (linked.length === 0) {
        vscode.window.showInformationMessage('[Secrets Sync] No linked conversation extensions found.');
        return;
      }

      const items = linked.map(s => ({ label: s.extension, description: '→ ' + (s.target ?? ''), extensionId: s.extension }));
      const picked = await vscode.window.showQuickPick(items, { placeHolder: 'Select an extension to unlink' });

      if (!picked) {
        return;
      }

      const result = unlinkExtensionGlobalStorage(picked.extensionId);
      if (result.action === 'error') {
        vscode.window.showErrorMessage(`[Secrets Sync] ${result.message}`);
      } else {
        vscode.window.showInformationMessage(`[Secrets Sync] Unlinked ${picked.extensionId}.`);
      }
    })
  );

  // --- Command: Install AI extensions ---
  context.subscriptions.push(
    vscode.commands.registerCommand('secretsSync.installAiExtensions', async () => {
      const results = installAllAiExtensions();
      const installed = results.filter(r => r.action === 'installed');
      const already = results.filter(r => r.action === 'already-installed');
      const notFound = results.filter(r => r.action === 'not-found');
      const errors = results.filter(r => r.action === 'error');

      output.clear();
      output.appendLine('=== AI Extension Installation Results ===');
      for (const r of results) {
        output.appendLine(`  ${r.extensionId}: ${r.action}${r.message ? ' — ' + r.message : ''}`);
      }
      output.show();

      const parts: string[] = [];
      if (installed.length > 0) parts.push(`${installed.length} installed`);
      if (already.length > 0) parts.push(`${already.length} already present`);
      if (notFound.length > 0) parts.push(`${notFound.length} not found in code-server`);
      if (errors.length > 0) parts.push(`${errors.length} errors`);

      vscode.window.showInformationMessage(
        `[Secrets Sync] AI extensions: ${parts.join(', ')}. See output for details.`
      );
    })
  );

  // --- Command: Show AI extension installation status ---
  context.subscriptions.push(
    vscode.commands.registerCommand('secretsSync.extensionStatus', async () => {
      const status = getInstallationStatus();

      output.clear();
      output.appendLine('=== AI Extension Installation Status ===');
      output.appendLine('');
      output.appendLine(`code-server extensions: ${getCodeServerExtensionsPath()}`);
      output.appendLine(`.vscode-server extensions: ${getVscodeServerExtensionsPath()}`);
      output.appendLine('');
      for (const s of status) {
        const icon = s.installed ? (s.symlinked ? '🔗' : '✅') : '❌';
        output.appendLine(`  ${icon} ${s.extensionId}${s.dirName ? ' (' + s.dirName + ')' : ''}`);
      }
      output.show();
    })
  );

  // --- Auto-sync on startup ---
  const config = vscode.workspace.getConfiguration('secretsSync');
  const autoSync = config.get<boolean>('autoSyncOnStartup', true);
  const autoLink = config.get<boolean>('autoLinkConversations', false);
  const autoInstall = config.get<boolean>('autoInstallExtensions', false);

  // Delay to avoid interfering with extension host startup
  setTimeout(async () => {
    // Auto-install AI extensions if enabled
    if (autoInstall) {
      try {
        const results = installAllAiExtensions();
        const installed = results.filter(r => r.action === 'installed');
        if (installed.length > 0) {
          output.appendLine(`[Auto-install] Installed ${installed.length} AI extensions: ${installed.map(r => r.extensionId).join(', ')}`);
        }
      } catch (err) {
        output.appendLine(`[Auto-install] Error: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    // Auto-link conversation storage if enabled
    if (autoLink) {
      try {
        const results = linkAllConversationExtensions({ skipIfExists: true });
        const created = results.filter(r => r.action === 'created').length;
        if (created > 0) {
          output.appendLine(`[Auto-link] Created ${created} conversation symlinks.`);
        }
      } catch (err) {
        output.appendLine(`[Auto-link] Error: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    // Auto-sync secrets if enabled
    if (autoSync) {
      await autoSyncOnStartup(context, output);
    }
  }, 5000);
}

/**
 * Get the passphrase from SecretStorage or file.
 */
async function getPassphrase(context: vscode.ExtensionContext): Promise<string | null> {
  // Try SecretStorage first (browser-side)
  let passphrase: string | null = (await context.secrets.get(PASSPHRASE_SECRET_KEY)) ?? null;

  // Fall back to file (server-side, for first connection on a new device)
  if (!passphrase && hasPassphrase()) {
    passphrase = loadPassphrase();
    if (passphrase) {
      // Cache it in SecretStorage for future use
      await context.secrets.store(PASSPHRASE_SECRET_KEY, passphrase);
    }
  }

  return passphrase;
}

/**
 * Automatically import secrets on startup if:
 * - Auto-sync is enabled
 * - A passphrase is available
 * - A sync file exists on the server
 * - Local secrets are missing or the sync file is newer
 */
async function autoSyncOnStartup(context: vscode.ExtensionContext, output: vscode.OutputChannel): Promise<void> {
  try {
    const passphrase = await getPassphrase(context);
    if (!passphrase) {
      output.appendLine('[Auto-sync] No passphrase found. Skipping auto-sync.');
      return;
    }

    if (!isSyncFileAvailable(context)) {
      output.appendLine('[Auto-sync] No sync file found on server. Skipping auto-sync.');
      return;
    }

    // Check if we have any local secrets
    const config = vscode.workspace.getConfiguration('secretsSync');
    const customKeys = config.get<string[]>('knownExtensions', []);
    const localSecrets = await discoverSecrets(context, customKeys);

    if (localSecrets.size === 0) {
      // No local secrets — import from server
      output.appendLine('[Auto-sync] No local secrets found. Importing from server...');
      const result = await importSecrets(context, passphrase);
      output.appendLine(`[Auto-sync] Imported ${result.imported} secrets from server.`);
      vscode.window.showInformationMessage(
        `[Secrets Sync] ${result.imported} API configurations imported automatically. Reload to apply.`
      );
    } else {
      output.appendLine(`[Auto-sync] ${localSecrets.size} local secrets found. Use manual import to sync.`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    output.appendLine(`[Auto-sync] Error: ${message}`);
  }
}

export function deactivate(): void {
  // Cleanup if needed
}
