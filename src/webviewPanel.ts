import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { getConversationSyncStatus } from './conversationSync';
import { getInstallationStatus } from './extensionInstaller';
import { discoverSecrets } from './secretDiscovery';
import { isSyncFileAvailable, getSyncFileMetadata } from './syncManager';
import { hasPassphrase } from './crypto';

/**
 * Webview provider for the ServerSync sidebar panel.
 * Shows installation status, activation toggles, and sync state.
 */
export class ServerSyncPanelProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'secretsSync.sidebar';

  private view?: vscode.WebviewView;

  constructor(private readonly context: vscode.ExtensionContext) {}

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this.context.extensionUri],
    };

    webviewView.webview.html = this.getHtml(webviewView.webview);

    webviewView.webview.onDidReceiveMessage(async (message) => {
      switch (message.command) {
        case 'refresh':
          await this.updateStatus();
          break;
        case 'export':
          await vscode.commands.executeCommand('secretsSync.export');
          await this.updateStatus();
          break;
        case 'import':
          await vscode.commands.executeCommand('secretsSync.import');
          await this.updateStatus();
          break;
        case 'setPassphrase':
          await vscode.commands.executeCommand('secretsSync.setEncryptionKey');
          await this.updateStatus();
          break;
        case 'linkConversations':
          await vscode.commands.executeCommand('secretsSync.linkConversations');
          await this.updateStatus();
          break;
        case 'installExtensions':
          await vscode.commands.executeCommand('secretsSync.installAiExtensions');
          await this.updateStatus();
          break;
        case 'toggleAutoSync':
          await this.toggleSetting('autoSyncOnStartup', message.value);
          break;
        case 'toggleAutoLink':
          await this.toggleSetting('autoLinkConversations', message.value);
          break;
        case 'toggleAutoInstall':
          await this.toggleSetting('autoInstallExtensions', message.value);
          break;
      }
    });

    // Initial status update
    this.updateStatus();
  }

  private async toggleSetting(key: string, value: boolean): Promise<void> {
    await vscode.workspace.getConfiguration('secretsSync').update(key, value, vscode.ConfigurationTarget.Global);
    await this.updateStatus();
  }

  public async updateStatus(): Promise<void> {
    if (!this.view) return;

    // Gather all status data
    const config = vscode.workspace.getConfiguration('secretsSync');
    const passphraseSet = hasPassphrase();
    const syncFileExists = isSyncFileAvailable(this.context);
    const syncMeta = getSyncFileMetadata(this.context);

    // Secret status
    const customKeys = config.get<string[]>('knownExtensions', []);
    const secrets = await discoverSecrets(this.context, customKeys);

    // Conversation status
    const convStatus = getConversationSyncStatus();
    const linkedCount = convStatus.filter(s => s.linked).length;

    // Extension status
    const extStatus = getInstallationStatus();
    const installedCount = extStatus.filter(s => s.installed).length;

    // Settings
    const autoSync = config.get<boolean>('autoSyncOnStartup', true);
    const autoLink = config.get<boolean>('autoLinkConversations', false);
    const autoInstall = config.get<boolean>('autoInstallExtensions', false);

    this.view.webview.postMessage({
      type: 'status',
      data: {
        passphraseSet,
        syncFileExists,
        syncMeta,
        secretCount: secrets.size,
        secretKeys: Array.from(secrets.keys()),
        conversationExtensions: convStatus,
        linkedCount,
        totalConvExtensions: convStatus.length,
        aiExtensions: extStatus,
        installedCount,
        totalAiExtensions: extStatus.length,
        autoSync,
        autoLink,
        autoInstall,
      },
    });
  }

  private getHtml(webview: vscode.Webview): string {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>ServerSync</title>
<style>
  body {
    font-family: var(--vscode-font-family, sans-serif);
    font-size: var(--vscode-font-size, 13px);
    color: var(--vscode-foreground, #333);
    background: var(--vscode-sideBar-background, #fff);
    padding: 0;
    margin: 0;
  }
  .container { padding: 12px; }
  .section {
    margin-bottom: 16px;
    border: 1px solid var(--vscode-panel-border, #ddd);
    border-radius: 4px;
    overflow: hidden;
  }
  .section-header {
    background: var(--vscode-sideBarSectionHeader-background, #f0f0f0);
    padding: 8px 12px;
    font-weight: 600;
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: var(--vscode-sideBarSectionHeader-foreground, #666);
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .section-body { padding: 10px 12px; }
  .status-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 0;
  }
  .status-label { font-size: 12px; }
  .badge {
    display: inline-block;
    padding: 2px 8px;
    border-radius: 10px;
    font-size: 11px;
    font-weight: 500;
  }
  .badge-ok { background: #1b7f3b22; color: #1b7f3b; }
  .badge-warn { background: #d4a01722; color: #d4a017; }
  .badge-error { background: #d6303122; color: #d63031; }
  .badge-info { background: #2196f322; color: #2196f3; }
  .btn {
    display: inline-block;
    padding: 6px 12px;
    border: 1px solid var(--vscode-button-border, #007acc);
    background: var(--vscode-button-background, #007acc);
    color: var(--vscode-button-foreground, #fff);
    border-radius: 3px;
    cursor: pointer;
    font-size: 12px;
    margin: 4px 4px 4px 0;
    text-align: center;
  }
  .btn:hover { opacity: 0.9; }
  .btn-secondary {
    background: var(--vscode-button-secondaryBackground, #3a3d41);
    color: var(--vscode-button-secondaryForeground, #fff);
    border-color: var(--vscode-button-secondaryBackground, #3a3d41);
  }
  .btn-row { display: flex; flex-wrap: wrap; gap: 4px; }
  .toggle {
    position: relative;
    width: 36px;
    height: 20px;
    background: #666;
    border-radius: 10px;
    cursor: pointer;
    transition: background 0.2s;
  }
  .toggle.on { background: var(--vscode-button-background, #007acc); }
  .toggle::after {
    content: '';
    position: absolute;
    top: 2px;
    left: 2px;
    width: 16px;
    height: 16px;
    background: #fff;
    border-radius: 50%;
    transition: transform 0.2s;
  }
  .toggle.on::after { transform: translateX(16px); }
  .toggle-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 0;
  }
  .ext-list { font-size: 11px; color: var(--vscode-descriptionForeground, #888); }
  .ext-item { padding: 2px 0; display: flex; align-items: center; gap: 6px; }
  .ext-icon { font-size: 12px; }
  .refresh-btn {
    cursor: pointer;
    font-size: 14px;
    opacity: 0.7;
  }
  .refresh-btn:hover { opacity: 1; }
  .empty { color: var(--vscode-descriptionForeground, #888); font-style: italic; font-size: 11px; }
  .header-title {
    font-size: 14px;
    font-weight: 600;
    margin-bottom: 4px;
  }
  .header-subtitle {
    font-size: 11px;
    color: var(--vscode-descriptionForeground, #888);
    margin-bottom: 12px;
  }
</style>
</head>
<body>
<div class="container">
  <div class="header-title">🔄 ServerSync</div>
  <div class="header-subtitle">Sync AI sessions across devices</div>

  <!-- Installation Status -->
  <div class="section">
    <div class="section-header">
      <span>Installation</span>
      <span class="refresh-btn" onclick="sendMessage('refresh')">↻</span>
    </div>
    <div class="section-body" id="installation-section">
      <div class="status-row">
        <span class="status-label">Extension status</span>
        <span class="badge badge-ok" id="ext-status">Active</span>
      </div>
      <div class="status-row">
        <span class="status-label">Passphrase set</span>
        <span class="badge badge-warn" id="passphrase-status">Not set</span>
      </div>
      <div class="status-row">
        <span class="status-label">Sync file on server</span>
        <span class="badge badge-error" id="syncfile-status">Not found</span>
      </div>
    </div>
  </div>

  <!-- API Keys / Secrets -->
  <div class="section">
    <div class="section-header">API Keys (Secrets)</div>
    <div class="section-body">
      <div class="status-row">
        <span class="status-label">Keys found in SecretStorage</span>
        <span class="badge badge-info" id="secret-count">0</span>
      </div>
      <div class="ext-list" id="secret-keys"></div>
      <div class="btn-row" style="margin-top: 8px;">
        <div class="btn" onclick="sendMessage('setPassphrase')">Set Passphrase</div>
        <div class="btn" onclick="sendMessage('export')">Export</div>
        <div class="btn btn-secondary" onclick="sendMessage('import')">Import</div>
      </div>
    </div>
  </div>

  <!-- Conversations -->
  <div class="section">
    <div class="section-header">Conversations</div>
    <div class="section-body">
      <div class="status-row">
        <span class="status-label">Linked extensions</span>
        <span class="badge badge-info" id="conv-count">0 / 0</span>
      </div>
      <div class="ext-list" id="conv-list"></div>
      <div class="btn-row" style="margin-top: 8px;">
        <div class="btn" onclick="sendMessage('linkConversations')">Link All</div>
      </div>
    </div>
  </div>

  <!-- AI Extensions -->
  <div class="section">
    <div class="section-header">AI Extensions</div>
    <div class="section-body">
      <div class="status-row">
        <span class="status-label">Installed extensions</span>
        <span class="badge badge-info" id="ext-count">0 / 0</span>
      </div>
      <div class="ext-list" id="ext-list"></div>
      <div class="btn-row" style="margin-top: 8px;">
        <div class="btn" onclick="sendMessage('installExtensions')">Install All</div>
      </div>
    </div>
  </div>

  <!-- Auto-Sync Settings -->
  <div class="section">
    <div class="section-header">Automation</div>
    <div class="section-body">
      <div class="toggle-row">
        <span class="status-label">Auto-sync secrets on startup</span>
        <div class="toggle" id="toggle-autosync" onclick="toggleSetting('autoSyncOnStartup', this)"></div>
      </div>
      <div class="toggle-row">
        <span class="status-label">Auto-link conversations on startup</span>
        <div class="toggle" id="toggle-autolink" onclick="toggleSetting('autoLinkConversations', this)"></div>
      </div>
      <div class="toggle-row">
        <span class="status-label">Auto-install extensions on startup</span>
        <div class="toggle" id="toggle-autoinstall" onclick="toggleSetting('autoInstallExtensions', this)"></div>
      </div>
    </div>
  </div>
</div>

<script>
  const vscode = acquireVsCodeApi();

  function sendMessage(command, value) {
    vscode.postMessage({ command, value });
  }

  function toggleSetting(key, el) {
    const newValue = !el.classList.contains('on');
    el.classList.toggle('on');
    sendMessage('toggle' + key.charAt(0).toUpperCase() + key.slice(1), newValue);
  }

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (msg.type === 'status') {
      updateUI(msg.data);
    }
  });

  function updateUI(data) {
    // Passphrase
    const passEl = document.getElementById('passphrase-status');
    passEl.textContent = data.passphraseSet ? 'Set ✓' : 'Not set';
    passEl.className = 'badge ' + (data.passphraseSet ? 'badge-ok' : 'badge-warn');

    // Sync file
    const syncEl = document.getElementById('syncfile-status');
    if (data.syncFileExists) {
      syncEl.textContent = 'Available';
      syncEl.className = 'badge badge-ok';
    } else {
      syncEl.textContent = 'Not found';
      syncEl.className = 'badge badge-error';
    }

    // Secrets
    document.getElementById('secret-count').textContent = data.secretCount;
    const secretKeysEl = document.getElementById('secret-keys');
    if (data.secretKeys && data.secretKeys.length > 0) {
      secretKeysEl.innerHTML = data.secretKeys.map(k =>
        '<div class="ext-item"><span class="ext-icon">🔑</span>' + k + '</div>'
      ).join('');
    } else {
      secretKeysEl.innerHTML = '<div class="empty">No API keys found</div>';
    }

    // Conversations
    document.getElementById('conv-count').textContent = data.linkedCount + ' / ' + data.totalConvExtensions;
    const convListEl = document.getElementById('conv-list');
    if (data.conversationExtensions && data.conversationExtensions.length > 0) {
      convListEl.innerHTML = data.conversationExtensions.map(e =>
        '<div class="ext-item"><span class="ext-icon">' + (e.linked ? '🔗' : '❌') + '</span>' + e.extension + '</div>'
      ).join('');
    } else {
      convListEl.innerHTML = '<div class="empty">No extensions found</div>';
    }

    // AI Extensions
    document.getElementById('ext-count').textContent = data.installedCount + ' / ' + data.totalAiExtensions;
    const extListEl = document.getElementById('ext-list');
    if (data.aiExtensions && data.aiExtensions.length > 0) {
      extListEl.innerHTML = data.aiExtensions.map(e =>
        '<div class="ext-item"><span class="ext-icon">' +
        (e.installed ? (e.symlinked ? '🔗' : '✅') : '❌') +
        '</span>' + e.extensionId + '</div>'
      ).join('');
    } else {
      extListEl.innerHTML = '<div class="empty">No AI extensions found</div>';
    }

    // Toggles
    document.getElementById('toggle-autosync').classList.toggle('on', data.autoSync);
    document.getElementById('toggle-autolink').classList.toggle('on', data.autoLink);
    document.getElementById('toggle-autoinstall').classList.toggle('on', data.autoInstall);
  }

  // Request initial status
  sendMessage('refresh');
</script>
</body>
</html>`;
  }
}
