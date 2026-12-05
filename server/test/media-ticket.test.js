import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

process.env.APP_CLIENT_KEY = "test-ticket-key";
const { verifyPlaybackTicket } = await import("../src/mediaTicket.js");

// Same sealing as web/lib/mediaSecurity.js createPlaybackTicket.
function seal(payload, secret = "test-ticket-key") {
  const key = crypto.createHash("sha256").update(secret).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString("base64url");
}

const now = () => Math.floor(Date.now() / 1000);

test("unseals a valid ticket", () => {
  const url = "https://cdn.example.com/a.mp4?sign=x&t=1";
  assert.equal(verifyPlaybackTicket(seal({ u: url, exp: now() + 60 })), url);
});

test("rejects expired, tampered, foreign-key and junk tickets", () => {
  assert.throws(() => verifyPlaybackTicket(seal({ u: "https://x/a.mp4", exp: now() - 1 })), /expired/);

  const t = Buffer.from(seal({ u: "https://x/a.mp4", exp: now() + 60 }), "base64url");
  t[t.length - 1] ^= 1;
  assert.throws(() => verifyPlaybackTicket(t.toString("base64url")));

  assert.throws(() => verifyPlaybackTicket(seal({ u: "https://x/a.mp4", exp: now() + 60 }, "other-key")));
  assert.throws(() => verifyPlaybackTicket("abc"));
  assert.throws(() => verifyPlaybackTicket(""));
});
