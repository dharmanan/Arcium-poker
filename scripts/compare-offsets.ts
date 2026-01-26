import { getCompDefAccOffset } from "@arcium-hq/client";

const circuits = [
  "shuffle_and_deal_cards",
  "shuffle_and_deal_cards_v3",
  "prove_entry_fee",
  "evaluate_hand_v2",
];

console.log("Circuit offset comparison:\n");
for (const name of circuits) {
  const offsetBytes = getCompDefAccOffset(name);
  const offset = Buffer.from(offsetBytes).readUInt32LE(0);
  console.log(`${name}: offset = ${offset} (hex: 0x${offset.toString(16)})`);
}
