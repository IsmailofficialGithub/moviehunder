// Unseals playback tickets minted by web/lib/mediaSecurity.js (AES-256-GCM: iv | tag | {u, exp}).
// Keep the key derivation identical to the web side, or every ticket will fail.
import crypto from "node:crypto";

function getSecretKey() {
  const secret = process.env.APP_CLIENT_KEY || process.env.MEDIA_TICKET_SECRET;
  if (!secret) throw new Error("APP_CLIENT_KEY (or MEDIA_TICKET_SECRET) must be set");
  return crypto.createHash("sha256").update(String(secret)).digest();
}

/** Returns the sealed upstream URL, or throws if the ticket is malformed, tampered or expired. */
export function verifyPlaybackTicket(ticket) {
  if (!ticket || typeof ticket !== "string") throw new Error("Missing ticket");
  const buf = Buffer.from(ticket, "base64url");
  if (buf.length < 29) throw new Error("Corrupted ticket");

  const decipher = crypto.createDecipheriv("aes-256-gcm", getSecretKey(), buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  const data = JSON.parse(
    Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8")
  );

  if (!data.u || typeof data.u !== "string") throw new Error("Invalid ticket payload");
  if (typeof data.exp === "number" && data.exp < Math.floor(Date.now() / 1000)) {
    throw new Error("Ticket expired");
  }
  return data.u;
}
