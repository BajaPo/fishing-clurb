import { createHash, randomBytes, randomInt } from "node:crypto";

/** 256-bit token for private links. */
export const newToken = () => randomBytes(32).toString("base64url");
export const hash = (value: string) => createHash("sha256").update(value).digest("hex");

const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no look-alike characters
const pick = (n: number) => Array.from({ length: n }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
export const newId = () => pick(8);
export const newInviteCode = () => pick(8).toUpperCase();
export const normalizeCode = (code: string) => code.trim().toUpperCase();
