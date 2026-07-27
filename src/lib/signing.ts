// Assinatura de prompt no navegador (Ed25519, WebCrypto). A privada é gerada
// NÃO-EXTRAÍVEL e guardada no IndexedDB — nunca sai do dispositivo. A pública
// (SPKI base64) is registered on the server and pinned in the repository. See docs/PROMPT-SIGNING.md.

const DB_NAME = "sturnix";
const STORE = "signing";
const RECORD_KEY = "device-key";

type StoredKey = {
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  spkiB64: string;
  keyId: string;
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbGet<T>(db: IDBDatabase, key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(db: IDBDatabase, key: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function bytesToB64(bytes: ArrayBuffer): string {
  const arr = new Uint8Array(bytes);
  let bin = "";
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin);
}

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// Carrega a chave do dispositivo ou gera uma nova (privada não-extraível).
export async function getOrCreateSigningKey(): Promise<StoredKey> {
  const db = await openDb();
  const existing = await idbGet<StoredKey>(db, RECORD_KEY);
  if (existing?.privateKey && existing?.spkiB64 && existing?.keyId) return existing;

  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, false, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const spki = await crypto.subtle.exportKey("spki", pair.publicKey);
  const spkiB64 = bytesToB64(spki);
  const keyId = (await sha256Hex(spki)).slice(0, 32);
  const record: StoredKey = {
    privateKey: pair.privateKey,
    publicKey: pair.publicKey,
    spkiB64,
    keyId,
  };
  await idbPut(db, RECORD_KEY, record);
  return record;
}

// Descarta a chave do dispositivo e gera um par NOVO. Usado quando a chave
// atual foi revogada/comprometida — como a privada é fixa por navegador
// (IndexedDB), sem isso o dispositivo ficaria preso numa chave inutilizável.
export async function resetSigningKey(): Promise<StoredKey> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(RECORD_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return getOrCreateSigningKey();
}

// Payload canônico — DEVE bater byte a byte com o do CLI (packages/cli).
export function canonicalPayload(fields: {
  org_id: string;
  system_id: string;
  title: string;
  nonce: string;
  prompt: string;
}): string {
  return JSON.stringify([
    "sturnix-task-v1",
    fields.org_id,
    fields.system_id,
    fields.title,
    fields.nonce,
    fields.prompt,
  ]);
}

export type TaskSignature = { prompt_sig: string; signer_key_id: string; sig_nonce: string };

// Assina os campos da task. Retorna os 3 campos que vão no insert.
export async function signTask(fields: {
  org_id: string;
  system_id: string;
  title: string;
  prompt: string;
}): Promise<TaskSignature> {
  const key = await getOrCreateSigningKey();
  const nonce = crypto.randomUUID();
  const payload = canonicalPayload({ ...fields, nonce });
  const sig = await crypto.subtle.sign(
    { name: "Ed25519" },
    key.privateKey,
    new TextEncoder().encode(payload),
  );
  return { prompt_sig: bytesToB64(sig), signer_key_id: key.keyId, sig_nonce: nonce };
}

// Probe de suporte a Ed25519 no WebCrypto (cacheado). Alguns navegadores antigos
// não implementam a curva — nesses, não dá para assinar neste dispositivo.
let ed25519Cache: Promise<boolean> | null = null;
export function ed25519Supported(): Promise<boolean> {
  if (!ed25519Cache) {
    ed25519Cache = (async () => {
      try {
        await crypto.subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"]);
        return true;
      } catch {
        return false;
      }
    })();
  }
  return ed25519Cache;
}

export type SigningKeyInfo = { keyId: string; spkiB64: string };

export async function getSigningKeyInfo(): Promise<SigningKeyInfo> {
  const key = await getOrCreateSigningKey();
  return { keyId: key.keyId, spkiB64: key.spkiB64 };
}
