import { getEnrichedUniverse } from "../src/lib/universe";
import { currentCampaignDay, generateDailyXPost } from "../src/lib/x-content";

async function main() {
  const dayArg = Number(process.argv[2] || currentCampaignDay());
  const { items, stats } = await getEnrichedUniverse({ forceRefresh: true });
  const post = generateDailyXPost(dayArg, items, stats);

  console.log(`=== ${post.theme} (${post.dateIso}) ===`);
  console.log(post.postText);
  console.log(`\n[${post.characterCount} characters]`);
}

main().catch((err) => {
  console.error("Failed to generate X post:", err);
  process.exit(1);
});
