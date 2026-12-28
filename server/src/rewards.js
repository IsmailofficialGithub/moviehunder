// Founding Member gift: badge, exclusive avatars, extra profiles, ad-free days and invite bonus.
import crypto from "node:crypto";
import { requireUser } from "./auth.js";
import { getPrisma } from "./db.js";

// Founding Members are the accounts created before videos reopened.
// Same moment as MAINTENANCE_ENDS_AT in web/lib/maintenance.js.
export const REOPEN_AT = Date.UTC(2026, 11, 31, 10, 0, 0);
export const FOUNDER_AD_FREE_DAYS = 30;
export const FOUNDER_EXTRA_PROFILES = 2;
export const INVITE_AD_FREE_DAYS = 7;
export const MAX_INVITE_BONUSES = 10;
export const FOUNDER_AVATAR_PATH = "/avatars/founder/";

const DAY_MS = 24 * 60 * 60 * 1000;
const INVITE_WINDOW_MS = 7 * DAY_MS;

/**
 * End of the ad-free time. The first 30 days start when videos reopen, so none are lost to the
 * maintenance; each friend adds 7 days, counted from that friend's date if the time had run out.
 */
export function adFreeUntil(claimedAt, inviteDates = []) {
  let until = Math.max(REOPEN_AT, new Date(claimedAt).getTime()) + FOUNDER_AD_FREE_DAYS * DAY_MS;
  const dates = inviteDates.map((d) => new Date(d).getTime()).sort((a, b) => a - b);
  for (const at of dates.slice(0, MAX_INVITE_BONUSES)) {
    until = Math.max(until, at) + INVITE_AD_FREE_DAYS * DAY_MS;
  }
  return new Date(until);
}

/** One mailbox, one key: drops "+tag", and the dots Gmail ignores. */
export function emailKey(email) {
  const [local = "", domain = ""] = String(email || "").trim().toLowerCase().split("@");
  const name = local.split("+")[0];
  return /^(gmail|googlemail)\.com$/.test(domain) ? `${name.replace(/\./g, "")}@gmail.com` : `${name}@${domain}`;
}

export function isFounderAvatar(url) {
  return String(url || "").toLowerCase().includes(FOUNDER_AVATAR_PATH);
}

export async function isFounder(prisma, userId) {
  try {
    return Boolean(await prisma.founderReward.findUnique({ where: { userId }, select: { userId: true } }));
  } catch {
    return false;
  }
}

async function rewardView(prisma, user) {
  const reward = await prisma.founderReward.findUnique({ where: { userId: user.id } });
  if (!reward) {
    return { claimed: false, canClaim: user.createdAt.getTime() < REOPEN_AT };
  }
  const invites = await prisma.inviteReward.findMany({
    where: { inviterUserId: user.id },
    select: { createdAt: true, invited: { select: { emailVerifiedAt: true } } },
  });
  // A friend counts once their email is verified, from whichever happened last.
  const earned = invites
    .filter((i) => i.invited.emailVerifiedAt)
    .map((i) => Math.max(i.createdAt.getTime(), i.invited.emailVerifiedAt.getTime()));
  return {
    claimed: true,
    claimedAt: reward.claimedAt,
    adFreeUntil: adFreeUntil(reward.claimedAt, earned),
    extraProfiles: FOUNDER_EXTRA_PROFILES,
    invite: {
      code: reward.inviteCode,
      joined: Math.min(earned.length, MAX_INVITE_BONUSES),
      waiting: invites.length - earned.length,
      max: MAX_INVITE_BONUSES,
      daysEach: INVITE_AD_FREE_DAYS,
    },
  };
}

// GET /api/rewards
export async function handleGetReward(request) {
  const auth = await requireUser(request);
  if (!auth.ok) return { status: auth.status, body: { error: auth.error } };
  return { status: 200, body: await rewardView(getPrisma(), auth.user) };
}

// POST /api/rewards/claim
export async function handleClaimReward(request) {
  const auth = await requireUser(request);
  if (!auth.ok) return { status: auth.status, body: { error: auth.error } };
  if (auth.user.createdAt.getTime() >= REOPEN_AT) {
    return { status: 403, body: { error: "This gift was for members who joined before we reopened." } };
  }
  const prisma = getPrisma();
  // skipDuplicates: a double click or a second tab must not fail or change the first claim.
  await prisma.founderReward.createMany({
    data: [{ userId: auth.user.id, inviteCode: crypto.randomBytes(6).toString("base64url") }],
    skipDuplicates: true,
  });
  return { status: 200, body: await rewardView(prisma, auth.user) };
}

// POST /api/rewards/invite { code } - sent by the new friend's browser after they sign up.
export async function handleRedeemInvite(request) {
  const auth = await requireUser(request);
  if (!auth.ok) return { status: auth.status, body: { error: auth.error } };
  const body = await request.json().catch(() => ({}));
  const code = String(body.code || "").trim();
  const prisma = getPrisma();
  const inviter = /^[A-Za-z0-9_-]{8}$/.test(code)
    ? await prisma.founderReward.findUnique({
        where: { inviteCode: code },
        include: { user: { select: { email: true } } },
      })
    : null;
  if (!inviter) return { status: 404, body: { error: "Invite not found" } };

  const { user } = auth;
  const key = emailKey(user.email);
  const joinedAt = user.createdAt.getTime();
  const isNewFriend =
    inviter.userId !== user.id &&
    key !== emailKey(inviter.user.email) &&
    joinedAt > inviter.claimedAt.getTime() &&
    Date.now() - joinedAt < INVITE_WINDOW_MS;
  if (!isNewFriend) return { status: 409, body: { error: "Invites only count for new accounts" } };

  // Unique on both the account and the mailbox, so nobody can be counted twice.
  const { count } = await prisma.inviteReward.createMany({
    data: [{ invitedUserId: user.id, inviterUserId: inviter.userId, emailKey: key }],
    skipDuplicates: true,
  });
  return { status: 200, body: { ok: true, counted: count === 1, needsVerification: !user.emailVerifiedAt } };
}
