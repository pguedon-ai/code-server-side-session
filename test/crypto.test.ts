import * as assert from 'assert';
import { encrypt, decrypt, deriveKey } from '../src/crypto';

suite('Crypto Module Tests', () => {
  const testPassphrase = 'test-passphrase-12345';
  const testPlaintext = JSON.stringify({
    apiKey: 'sk-or-v1-xxxxxxxxxxxxxxxxxxxx',
    openRouterApiKey: 'sk-or-v1-yyyyyyyyyyyyyyyyyyyy',
  });

  test('encrypt should produce a valid EncryptedPayload', () => {
    const payload = encrypt(testPlaintext, testPassphrase);

    assert.strictEqual(payload.version, 1);
    assert.strictEqual(payload.algorithm, 'aes-256-gcm');
    assert.ok(payload.salt, 'salt should be present');
    assert.ok(payload.iv, 'iv should be present');
    assert.ok(payload.authTag, 'authTag should be present');
    assert.ok(payload.ciphertext, 'ciphertext should be present');
    assert.notStrictEqual(payload.ciphertext, testPlaintext, 'ciphertext should not equal plaintext');
  });

  test('decrypt should recover the original plaintext', () => {
    const payload = encrypt(testPlaintext, testPassphrase);
    const decrypted = decrypt(payload, testPassphrase);

    assert.strictEqual(decrypted, testPlaintext);
  });

  test('decrypt with wrong passphrase should throw', () => {
    const payload = encrypt(testPlaintext, testPassphrase);

    assert.throws(
      () => decrypt(payload, 'wrong-passphrase'),
      /Unsupported state or unable to authenticate data|auth/
    );
  });

  test('different encryptions should produce different ciphertexts (random IV)', () => {
    const payload1 = encrypt(testPlaintext, testPassphrase);
    const payload2 = encrypt(testPlaintext, testPassphrase);

    assert.notStrictEqual(payload1.iv, payload2.iv, 'IVs should be different');
    assert.notStrictEqual(payload1.ciphertext, payload2.ciphertext, 'ciphertexts should be different');
    assert.notStrictEqual(payload1.salt, payload2.salt, 'salts should be different');

    // Both should decrypt to the same plaintext
    assert.strictEqual(decrypt(payload1, testPassphrase), testPlaintext);
    assert.strictEqual(decrypt(payload2, testPassphrase), testPlaintext);
  });

  test('deriveKey should produce consistent keys for same passphrase and salt', () => {
    const salt = Buffer.from('0123456789abcdef', 'hex');
    const key1 = deriveKey(testPassphrase, salt);
    const key2 = deriveKey(testPassphrase, salt);

    assert.deepStrictEqual(key1, key2, 'same passphrase + salt should produce same key');
    assert.strictEqual(key1.length, 32, 'key should be 256 bits');
  });

  test('deriveKey should produce different keys for different passphrases', () => {
    const salt = Buffer.from('0123456789abcdef', 'hex');
    const key1 = deriveKey('passphrase-A', salt);
    const key2 = deriveKey('passphrase-B', salt);

    assert.notDeepStrictEqual(key1, key2, 'different passphrases should produce different keys');
  });

  test('should handle empty plaintext', () => {
    const payload = encrypt('', testPassphrase);
    const decrypted = decrypt(payload, testPassphrase);
    assert.strictEqual(decrypted, '');
  });

  test('should handle unicode content', () => {
    const unicode = '🔑 Clé API: café — naïve';
    const payload = encrypt(unicode, testPassphrase);
    const decrypted = decrypt(payload, testPassphrase);
    assert.strictEqual(decrypted, unicode);
  });
});
