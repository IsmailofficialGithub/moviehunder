import test from "node:test";
import assert from "node:assert/strict";

process.env.AUTH_JWT_SECRET ||= "super_secret_test_jwt_key_at_least_16_chars";
const { SignJWT } = await import("jose");
const { adFreeUntil, emailKey, isFounderAvatar, REOPEN_AT, MAX_INVITE_BONUSES } = await import("../src/rewards.js");
const { handleNodeApi, isNodeApiPath } = await import("../src/nodeApi.js");
const { isProxiedApiPath } = await import("../src/nodeProxy.js");
const { getPrisma, dbConfigured, disconnectPrisma } = await import("../src/db.js");

const { handleSignup, upsertGoogleUser } = await import("../src/auth.js");

const DAY = 86_400_000;
const daysAfterReopen = (d) => (d.getTime() - REOPEN_AT) / DAY;

test("ad-free days start at reopening, and friends add to them", () => {
  const claimed = new Date(REOPEN_AT - 2 * DAY);
  assert.equal(daysAfterReopen(adFreeUntil(claimed)), 30);
  assert.equal(daysAfterReopen(adFreeUntil(claimed, [new Date(REOPEN_AT + DAY)])), 37);
  // The time had run out: the friend's 7 days count from the day they joined.
  assert.equal(daysAfterReopen(adFreeUntil(claimed, [new Date(REOPEN_AT + 50 * DAY)])), 57);
  // A later claim gets its full 30 days from that day.
  assert.equal(daysAfterReopen(adFreeUntil(new Date(REOPEN_AT + 10 * DAY))), 40);
  const many = Array.from({ length: 40 }, () => new Date(REOPEN_AT));
  assert.equal(daysAfterReopen(adFreeUntil(claimed, many)), 30 + 7 * MAX_INVITE_BONUSES);
});

test("aliases of one mailbox share a key", () => {
  assert.equal(emailKey("J.Doe+1@Gmail.com"), emailKey("jdoe@googlemail.com"));
  assert.equal(emailKey("a+x@proton.me"), "a@proton.me");
  assert.notEqual(emailKey("a.b@proton.me"), emailKey("ab@proton.me"));
});

test("reward routes reach the Node API; founder avatars are recognised", () => {
  assert.equal(isNodeApiPath("/api/rewards/claim"), true);
  assert.equal(isProxiedApiPath("/api/rewards/invite"), true);
  assert.equal(isFounderAvatar("https://offstream.co/avatars/founder/crown.png"), true);
  assert.equal(isFounderAvatar("https://api.dicebear.com/x.svg"), false);
});

// Needs a real database with the migrations applied (CI has one).
let live = false;
if (dbConfigured()) live = await getPrisma().founderReward.count().then(() => true, () => false);

test("claim, limits and invites against the database", { skip: !live }, async (t) => {
  const prisma = getPrisma();
  const tag = `rw${Date.now()}`;
  t.after(async () => {
    const mine = { email: { contains: tag } };
    await prisma.account.deleteMany({ where: { owner: mine } });
    await prisma.user.deleteMany({ where: mine });
  });
  const addUser = (email, data = {}) => prisma.user.create({ data: { email, ...data } });
  const call = async (user, method, path, body) => {
    const token = await new SignJWT({ sub: user.id })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode(process.env.AUTH_JWT_SECRET));
    const res = await handleNodeApi(
      new Request(`http://x${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      })
    );
    return { status: res.status, body: await res.json() };
  };
  const verified = { emailVerifiedAt: new Date() };
  const old = { createdAt: new Date(Date.now() - 60 * DAY) };
  const avatarUrl = "https://offstream.co/avatars/founder/crown.png";

  const founder = await addUser(`${tag}@gmail.com`, old);
  assert.equal((await call(founder, "POST", "/api/profiles", { name: "A", avatarUrl })).status, 403);
  assert.deepEqual((await call(founder, "GET", "/api/rewards")).body, { claimed: false, canClaim: true });

  const [one, two] = await Promise.all([1, 2].map(() => call(founder, "POST", "/api/rewards/claim")));
  assert.equal(one.status, 200);
  assert.equal(one.body.invite.code, two.body.invite.code, "a double click keeps one gift");

  // Standard allows 3 profiles; founders get 2 more.
  for (let i = 1; i <= 5; i++) {
    assert.equal((await call(founder, "POST", "/api/profiles", { name: `P${i}`, avatarUrl })).status, 201, `profile ${i}`);
  }
  assert.equal((await call(founder, "POST", "/api/profiles", { name: "P6" })).status, 403);

  const late = await addUser(`late-${tag}@x.co`, { createdAt: new Date(REOPEN_AT + DAY) });
  assert.equal((await call(late, "GET", "/api/rewards")).body.canClaim, true, "new accounts can claim too");
  assert.equal((await call(late, "POST", "/api/rewards/claim")).body.claimed, true);

  const { code } = one.body.invite;
  const redeem = (user, c = code) => call(user, "POST", "/api/rewards/invite", { code: c });
  assert.equal((await redeem(founder)).status, 409, "not yourself");
  assert.equal((await redeem(await addUser(`old-${tag}@x.co`, { ...old, ...verified }))).status, 409, "not an old account");
  assert.equal((await redeem(await addUser(`${tag}+me@gmail.com`, verified))).status, 409, "not your own alias");

  const friend = await addUser(`friend-${tag}@x.co`);
  assert.equal((await redeem(friend, "AAAAAAAA")).status, 404);
  assert.deepEqual((await redeem(friend)).body, { ok: true, counted: true, needsVerification: true });
  assert.equal((await redeem(friend)).body.counted, false, "counted once");
  let mine = (await call(founder, "GET", "/api/rewards")).body;
  assert.deepEqual([mine.invite.joined, mine.invite.waiting], [0, 1], "unverified friends wait");
  assert.equal(daysAfterReopen(new Date(mine.adFreeUntil)), 30);

  await prisma.user.update({ where: { id: friend.id }, data: verified });
  assert.equal((await redeem(await addUser(`friend-${tag}+2@x.co`, verified))).body.counted, false, "same mailbox");
  mine = (await call(founder, "GET", "/api/rewards")).body;
  assert.deepEqual([mine.invite.joined, mine.invite.waiting], [1, 0]);
  assert.equal(daysAfterReopen(new Date(mine.adFreeUntil)), 37);
});

test("an email alone never opens an account that belongs to a Google user", { skip: !live }, async (t) => {
  const prisma = getPrisma();
  const tag = `gg${Date.now()}`;
  t.after(async () => {
    const mine = { email: { contains: tag } };
    await prisma.account.deleteMany({ where: { owner: mine } });
    await prisma.user.deleteMany({ where: mine });
    await disconnectPrisma();
  });
  const signup = (email) =>
    handleSignup(
      new Request("http://x/", { method: "POST", body: JSON.stringify({ email, password: "attacker-pass" }) })
    );

  // Google account first, then a stranger signs up with its email.
  const google = await upsertGoogleUser({ sub: `${tag}-1`, email: `${tag}-1@x.co` });
  const res = await signup(google.email);
  assert.equal(res.status, 409);
  assert.equal(res.body.access_token, undefined);
  assert.equal((await prisma.user.findUnique({ where: { id: google.id } })).passwordHash, null);

  // A stranger registers the address first, then its owner signs in with Google.
  const squatter = { email: `${tag}-2@x.co`, passwordHash: "x", sessions: { create: { refreshTokenHash: tag, expiresAt: new Date(Date.now() + DAY) } } };
  await prisma.user.create({ data: squatter });
  const owner = await upsertGoogleUser({ sub: `${tag}-2`, email: squatter.email });
  assert.equal(owner.passwordHash, null);
  assert.equal(await prisma.session.count({ where: { userId: owner.id } }), 0);

  // A verified owner keeps their password when they add Google.
  await prisma.user.create({ data: { email: `${tag}-3@x.co`, passwordHash: "mine", emailVerifiedAt: new Date() } });
  assert.equal((await upsertGoogleUser({ sub: `${tag}-3`, email: `${tag}-3@x.co` })).passwordHash, "mine");
});
