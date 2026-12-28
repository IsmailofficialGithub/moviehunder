import fs from "fs/promises";
import path from "path";

const REWARDS_FILE = path.join(process.cwd(), "./.data/rewards.jsonl");

export async function POST(req) {
  try {
    const { email } = await req.json();
    
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return Response.json({ error: "Valid email required" }, { status: 400 });
    }

    // Ensure directory exists
    const dir = path.dirname(REWARDS_FILE);
    await fs.mkdir(dir, { recursive: true });

    // Append to rewards file
    const timestamp = new Date().toISOString();
    await fs.appendFile(REWARDS_FILE, JSON.stringify({ email, timestamp }) + "\n");

    return Response.json({ success: true, message: "Reward claimed successfully" });
  } catch (error) {
    console.error("Reward claim error:", error);
    return Response.json({ error: "Failed to claim reward" }, { status: 500 });
  }
}
