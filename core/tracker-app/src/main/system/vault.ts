import { safeStorage } from 'electron';
import type { Platform } from '../../shared/api.ts';
import type { Vault } from '../store/account.ts';

/** The system's key store: DPAPI, the keychain, or Linux' secret service. "basic_text" is no protection, so it does not count. */
export const systemVault = (platform: Platform): Vault => ({
  available: () => safeStorage.isEncryptionAvailable() && (platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'),
  seal: (secret) => safeStorage.encryptString(secret).toString('base64'),
  open: (sealed) => safeStorage.decryptString(Buffer.from(sealed, 'base64')),
});
