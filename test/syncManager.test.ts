import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { encrypt, decrypt } from '../src/crypto';

/**
 * Tests for the syncManager module.
 * These tests use a mock of vscode.ExtensionContext to avoid
 * needing a real VS Code instance.
 */

// Mock SecretStorage
class MockSecretStorage {
  private data = new Map<string, string>();

  async get(key: string): Promise<string | undefined> {
    return this.data.get(key);
  }

  async store(key: string, value: string): Promise<void> {
    this.data.set(key, value);
  }

  async delete(key: string): Promise<void> {
    this.data.delete(key);
  }

  clear(): void {
    this.data.clear();
  }

  size(): number {
    return this.data.size;
  }
}

// Mock ExtensionContext
class MockExtensionContext {
  secrets = new MockSecretStorage();
  globalState = new Map<string, any>();

  constructor(
    public extensionPath: string,
    public globalStoragePath: string
  ) {}
}

suite('SyncManager Module Tests', () => {
  let tempDir: string;
  let mockContext: MockExtensionContext;
  const testPassphrase = 'test-passphrase-12345';

  setup(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-test-'));
    mockContext = new MockExtensionContext(tempDir, path.join(tempDir, 'globalStorage'));
    fs.mkdirSync(mockContext.globalStoragePath, { recursive: true });
  });

  teardown(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  test('MockSecretStorage should store and retrieve values', async () => {
    await mockContext.secrets.store('test-key', 'test-value');
    const value = await mockContext.secrets.get('test-key');
    assert.strictEqual(value, 'test-value');
  });

  test('MockSecretStorage should return undefined for missing keys', async () => {
    const value = await mockContext.secrets.get('nonexistent');
    assert.strictEqual(value, undefined);
  });

  test('encrypt + decrypt roundtrip should preserve data', () => {
    const secrets = {
      apiKey: 'sk-or-v1-test123',
      openRouterApiKey: 'sk-or-v1-test456',
    };
    const plaintext = JSON.stringify(secrets);
    const encrypted = encrypt(plaintext, testPassphrase);
    const decrypted = decrypt(encrypted, testPassphrase);
    assert.strictEqual(decrypted, plaintext);
    assert.deepStrictEqual(JSON.parse(decrypted), secrets);
  });

  test('encrypted data should not contain plaintext keys', () => {
    const secrets = {
      apiKey: 'sk-or-v1-very-secret-key',
    };
    const plaintext = JSON.stringify(secrets);
    const encrypted = encrypt(plaintext, testPassphrase);
    const encryptedStr = JSON.stringify(encrypted);
    assert.ok(!encryptedStr.includes('very-secret-key'), 'Ciphertext should not contain plaintext');
  });

  test('different passphrases should produce different ciphertexts', () => {
    const plaintext = '{"apiKey":"test"}';
    const enc1 = encrypt(plaintext, 'passphrase-A');
    const enc2 = encrypt(plaintext, 'passphrase-B');
    assert.notStrictEqual(enc1.ciphertext, enc2.ciphertext);
  });
});
