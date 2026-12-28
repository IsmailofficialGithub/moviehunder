import test from "node:test";
import assert from "node:assert/strict";

// Nothing listens here, so these run on the in-memory fallback.
process.env.REDIS_URL = "";
process.env.REDIS_HOST = "127.0.0.1";
process.env.REDIS_PORT = "1";
const { clearFailedLogins, createSignInCode, isLoginBlocked, recordFailedLogin, takeSignInCode } =
  await import("../src/authStore.js");

const from = (ip) => new Request("http://x/", { headers: { "cf-connecting-ip": ip } });

test("login is blocked after 10 failures from one address, others are not", async () => {
  for (let i = 0; i < 9; i++) await recordFailedLogin("a@x.co", from("1.1.1.1"));
  assert.equal(await isLoginBlocked("a@x.co", from("1.1.1.1")), false);
  await recordFailedLogin("a@x.co", from("1.1.1.1"));
  assert.equal(await isLoginBlocked("a@x.co", from("1.1.1.1")), true);
  assert.equal(await isLoginBlocked("a@x.co", from("2.2.2.2")), false);
  assert.equal(await isLoginBlocked("b@x.co", from("1.1.1.1")), false);
});

test("changing address does not get past the per-email cap", async () => {
  for (let i = 0; i < 50; i++) await recordFailedLogin("c@x.co", from(`3.3.3.${i}`));
  assert.equal(await isLoginBlocked("c@x.co", from("9.9.9.9")), true);
});

test("a successful login clears the count", async () => {
  for (let i = 0; i < 10; i++) await recordFailedLogin("d@x.co", from("4.4.4.4"));
  await clearFailedLogins("d@x.co", from("4.4.4.4"));
  assert.equal(await isLoginBlocked("d@x.co", from("4.4.4.4")), false);
});

test("a sign-in code works once", async () => {
  const code = await createSignInCode("user-1");
  assert.equal(await takeSignInCode(code), "user-1");
  assert.equal(await takeSignInCode(code), null);
  assert.equal(await takeSignInCode("nope"), null);
  assert.equal(await takeSignInCode(""), null);
});
