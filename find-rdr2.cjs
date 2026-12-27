
const fs = require("fs");
const { loadEnvConfig } = require("@next/env");

loadEnvConfig(process.cwd());

async function main() {
  const apiKey = process.env.OPENXBL_API_KEY;

  if (!apiKey) {
    throw new Error("OPENXBL_API_KEY missing from .env.local");
  }

  const titleId = "591405932";

  const response = await fetch(
    `https://xbl.io/api/v2/achievements/stats/${titleId}`,
    {
      headers: {
        "X-Authorization": apiKey,
        Accept: "application/json",
        "Accept-Language": "en-US",
      },
    }
  );

  const data = await response.json();

  console.log("HTTP Status:", response.status);
  console.log("\nFull API Response:");
  console.log(JSON.stringify(data, null, 2));

  if (!response.ok) {
    console.log("\nAPI request failed.");
  }
}

main().catch((error) => {
  console.error("Error:", error.message);
});
