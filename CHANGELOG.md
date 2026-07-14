# Changelog

All notable changes to this project will be documented in this file.

## [0.1.0] - 2026-07-13

### Added
- Initial release
- AES-256-GCM encryption for secrets stored on the server
- PBKDF2 key derivation (100,000 iterations) from a user-provided passphrase
- Automatic discovery of known SecretStorage keys for AI coding extensions (Roo Code, Zoo Code, Cline, and 30+ individual API key patterns)
- Export command: encrypt and save all secrets to a server-side file
- Import command: decrypt and load secrets from the server file into local SecretStorage
- Auto-sync on startup: automatically import secrets when none are found locally
- List command: view all discovered secrets and sync file status
- Configurable sync file path and custom secret keys
- Restrictive file permissions (chmod 600) for sync and passphrase files
- Unit tests for the crypto module
- MIT license
