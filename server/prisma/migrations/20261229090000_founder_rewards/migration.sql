-- CreateTable
CREATE TABLE "founder_rewards" (
    "user_id" TEXT NOT NULL,
    "invite_code" TEXT NOT NULL,
    "claimed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "founder_rewards_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "invite_rewards" (
    "invited_user_id" TEXT NOT NULL,
    "inviter_user_id" TEXT NOT NULL,
    "email_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invite_rewards_pkey" PRIMARY KEY ("invited_user_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "founder_rewards_invite_code_key" ON "founder_rewards"("invite_code");

-- CreateIndex
CREATE UNIQUE INDEX "invite_rewards_email_key_key" ON "invite_rewards"("email_key");

-- CreateIndex
CREATE INDEX "invite_rewards_inviter_user_id_idx" ON "invite_rewards"("inviter_user_id");

-- AddForeignKey
ALTER TABLE "founder_rewards" ADD CONSTRAINT "founder_rewards_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invite_rewards" ADD CONSTRAINT "invite_rewards_invited_user_id_fkey" FOREIGN KEY ("invited_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invite_rewards" ADD CONSTRAINT "invite_rewards_inviter_user_id_fkey" FOREIGN KEY ("inviter_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
