import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { randomBytes } from "@noble/hashes/utils.js";
import { scryptAsync } from "@noble/hashes/scrypt.js";

// Encryption of locked folders. It happens here, in the browser: the server only ever gets what comes out of this file.
//
// - Every locked folder has its own random key. Files are encrypted with it (XChaCha20-Poly1305, a new random nonce for
//   every save), so changing the passphrase does not mean encrypting everything again.
// - That key is stored in the folder's marker file, itself encrypted with a key made from the passphrase (scrypt).
//
// Not the browser's own crypto.subtle: it is missing on servers that are opened over plain http:// in a home network.

export const LOCK_FILE = ".locked.json";
export const MIN_PASSPHRASE = 8;

/** Recommended by OWASP. Takes about a second, and 128 MB of memory for that time: guessing is as slow for an attacker. */
const COST = { N: 2 ** 17, r: 8, p: 1 };
const NONCE = 24;
const TAG = 16;
const TEXT_PREFIX = "nvlock1:";
const BYTES_PREFIX = new TextEncoder().encode("NVLOCK1\0");

interface LockFile {
  type: "notes-vault-locked-folder";
  version: 1;
  about: string;
  kdf: { name: "scrypt"; N: number; r: number; p: number; salt: string };
  /** The folder's key, encrypted with the passphrase. */
  key: string;
  /** The lock is being taken off: the server lets readable files in again. */
  removing?: true;
}

export class WrongPassphrase extends Error {
  constructor() {
    super("That passphrase is not right.");
  }
}

const utf8 = (text: string) => new TextEncoder().encode(text);

export function toBase64(bytes: Uint8Array) {
  let binary = "";
  // In parts: a function takes only so many arguments.
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function fromBase64(text: string) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** `purpose` is part of what is checked on opening, so one kind of secret cannot be passed off as another. */
function seal(key: Uint8Array, data: Uint8Array, purpose: string, prefix = new Uint8Array(0)) {
  const nonce = randomBytes(NONCE);
  const sealed = xchacha20poly1305(key, nonce, utf8(`notes-vault:${purpose}`)).encrypt(data);
  const all = new Uint8Array(prefix.length + NONCE + sealed.length);
  all.set(prefix);
  all.set(nonce, prefix.length);
  all.set(sealed, prefix.length + NONCE);
  return all;
}

const open = (key: Uint8Array, data: Uint8Array, purpose: string) =>
  xchacha20poly1305(key, data.subarray(0, NONCE), utf8(`notes-vault:${purpose}`)).decrypt(data.subarray(NONCE));

const damaged = () => new Error("This file is damaged, or was encrypted with another key.");

// ---------- files ----------

export const isEncryptedText = (text: string) => text.startsWith(TEXT_PREFIX);

export const isEncryptedBytes = (bytes: Uint8Array) =>
  bytes.length >= BYTES_PREFIX.length + NONCE + TAG && BYTES_PREFIX.every((b, i) => bytes[i] === b);

export const encryptText = (key: Uint8Array, text: string) => TEXT_PREFIX + toBase64(seal(key, utf8(text), "text"));

/** Text that is not encrypted (it came in from GitHub, for example) is returned as it is. */
export function decryptText(key: Uint8Array, text: string) {
  if (!isEncryptedText(text)) return text;
  try {
    return new TextDecoder("utf-8", { ignoreBOM: true }).decode(open(key, fromBase64(text.slice(TEXT_PREFIX.length)), "text"));
  } catch {
    throw damaged();
  }
}

export const encryptBytes = (key: Uint8Array, bytes: Uint8Array) => seal(key, bytes, "bytes", BYTES_PREFIX);

export function decryptBytes(key: Uint8Array, bytes: Uint8Array): Uint8Array {
  if (!isEncryptedBytes(bytes)) return bytes;
  try {
    return open(key, bytes.subarray(BYTES_PREFIX.length), "bytes");
  } catch {
    throw damaged();
  }
}

// ---------- the lock ----------

/** The same passphrase can be typed as different characters on different keyboards ("é"). */
const passphraseKey = (passphrase: string, salt: Uint8Array, cost: typeof COST) =>
  scryptAsync(utf8(passphrase.normalize("NFKC")), salt, { ...cost, dkLen: 32, maxmem: 2 ** 29 });

/** A marker file for a folder key (a new one by default) that `passphrase` opens. */
export async function makeLock(passphrase: string, key: Uint8Array = randomBytes(32), cost = COST) {
  const salt = randomBytes(16);
  const file: LockFile = {
    type: "notes-vault-locked-folder",
    version: 1,
    about: "This folder is encrypted. This file holds its key, protected by the passphrase: without this file, nothing in the folder can be opened.",
    kdf: { name: "scrypt", ...cost, salt: toBase64(salt) },
    key: toBase64(seal(await passphraseKey(passphrase, salt, cost), key, "folder-key")),
  };
  return { key, file: write(file) };
}

/** The folder's key. Throws WrongPassphrase when it is not the right one. */
export async function openLock(text: string, passphrase: string) {
  const { kdf, key } = parse(text);
  const { N, r, p } = kdf;
  const wrapping = await passphraseKey(passphrase, fromBase64(kdf.salt), { N, r, p });
  try {
    return open(wrapping, fromBase64(key), "folder-key");
  } catch {
    throw new WrongPassphrase();
  }
}

export const isBeingRemoved = (text: string) => parse(text).removing === true;

export function markRemoving(text: string, removing: boolean) {
  const file = parse(text);
  delete file.removing;
  return write(removing ? { ...file, removing: true } : file);
}

const write = (file: LockFile) => JSON.stringify(file, null, 2) + "\n";

function parse(text: string): LockFile {
  let file: Partial<LockFile> | null = null;
  try {
    file = JSON.parse(text);
  } catch {
    /* reported below */
  }
  const kdf = file?.kdf;
  if (file?.type !== "notes-vault-locked-folder" || typeof file.key !== "string" || typeof kdf?.salt !== "string") {
    throw new Error(`The file ${LOCK_FILE} of this folder is damaged. Restore it from a backup or from GitHub.`);
  }
  // The limits keep a changed file from using up all of this device's memory.
  if (file.version !== 1 || kdf.name !== "scrypt" || !(kdf.N <= 2 ** 20) || !(kdf.r <= 16) || !(kdf.p <= 4)) {
    throw new Error("This folder was locked by a newer version of Notes Vault. Update the app to open it.");
  }
  return file as LockFile;
}
