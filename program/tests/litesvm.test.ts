import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createClient } from "@solana/kit";
import { litesvm } from "@solana/kit-plugin-litesvm";
import { generatedSigner } from "@solana/kit-plugin-signer";

describe("program LiteSVM smoke test", () => {
  it("starts an in process Solana VM", async () => {
    const client = await createClient().use(generatedSigner()).use(litesvm());

    assert.equal(typeof client.svm.latestBlockhash(), "string");
  });
});
