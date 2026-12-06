import crypto from 'crypto';
import {
  BufferJSON,
  initAuthCreds,
  proto,
  type AuthenticationCreds,
  type AuthenticationState,
  type SignalDataSet,
  type SignalDataTypeMap,
} from '@whiskeysockets/baileys';
import { prisma } from '../db';

function getEncryptionKey(): Buffer | null {
  const secret = process.env.SESSION_ENCRYPTION_KEY || process.env.ENCRYPTION_KEY || '';
  if (!secret.trim()) return null;
  return crypto.createHash('sha256').update(secret).digest();
}

function encryptText(plainText: string): string {
  const key = getEncryptionKey();
  if (!key) {
    return `plain:${plainText}`;
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptText(payload: string): string {
  if (payload.startsWith('plain:')) {
    return payload.slice(6);
  }
  if (payload.startsWith('v1:')) {
    const [, ivHex, tagHex, cipherHex] = payload.split(':');
    const key = getEncryptionKey();
    if (!key) {
      throw new Error('SESSION_ENCRYPTION_KEY is missing but session data is encrypted');
    }
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(cipherHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  }
  return payload;
}

export async function usePostgresAuthState(accountId: string): Promise<{
  state: AuthenticationState;
  saveCreds: () => Promise<void>;
}> {
  const account = await prisma.whatsAppAccount.findUnique({
    where: { id: accountId },
    select: { sessionDataEnc: true },
  });

  let creds: AuthenticationCreds;
  if (account?.sessionDataEnc) {
    try {
      const json = decryptText(account.sessionDataEnc);
      creds = JSON.parse(json, BufferJSON.reviver) as AuthenticationCreds;
    } catch {
      creds = initAuthCreds();
    }
  } else {
    creds = initAuthCreds();
  }

  let writeChain = Promise.resolve();
  const enqueueWrite = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = writeChain.then(fn, fn);
    writeChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };

  const saveCreds = async (): Promise<void> => {
    await enqueueWrite(async () => {
      const serialized = JSON.stringify(creds, BufferJSON.replacer);
      await prisma.whatsAppAccount.update({
        where: { id: accountId },
        data: { sessionDataEnc: encryptText(serialized) },
      });
    });
  };

  return {
    state: {
      creds,
      keys: {
        get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
          const data: { [id: string]: SignalDataTypeMap[T] } = {};
          if (!ids.length) return data;

          const rows = await prisma.whatsAppSessionKey.findMany({
            where: {
              accountId,
              category: String(type),
              keyId: { in: ids },
            },
          });

          const byId = new Map<string, string>(
            rows.map((r: { keyId: string; dataEnc: string }) => [r.keyId, r.dataEnc]),
          );
          for (const id of ids) {
            const raw = byId.get(id);
            if (typeof raw !== 'string') continue;
            try {
              let value = JSON.parse(decryptText(raw), BufferJSON.reviver);
              if (type === 'app-state-sync-key' && value) {
                value = proto.Message.AppStateSyncKeyData.fromObject(value);
              }
              data[id] = value as SignalDataTypeMap[T];
            } catch {
              // Ignore corrupt/unreadable key entry
            }
          }
          return data;
        },
        set: async (data: SignalDataSet) => {
          await enqueueWrite(async () => {
            for (const category of Object.keys(data) as (keyof SignalDataTypeMap)[]) {
              const bucket = data[category];
              if (!bucket) continue;

              for (const keyId of Object.keys(bucket)) {
                const value = bucket[keyId];
                if (value) {
                  const serialized = JSON.stringify(value, BufferJSON.replacer);
                  const dataEnc = encryptText(serialized);
                  await prisma.whatsAppSessionKey.upsert({
                    where: {
                      accountId_category_keyId: {
                        accountId,
                        category: String(category),
                        keyId,
                      },
                    },
                    create: {
                      accountId,
                      category: String(category),
                      keyId,
                      dataEnc,
                    },
                    update: { dataEnc },
                  });
                } else {
                  await prisma.whatsAppSessionKey.deleteMany({
                    where: {
                      accountId,
                      category: String(category),
                      keyId,
                    },
                  });
                }
              }
            }
          });
        },
      },
    },
    saveCreds,
  };
}
