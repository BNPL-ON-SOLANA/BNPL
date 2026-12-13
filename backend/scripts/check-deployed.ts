import { Connection, PublicKey } from "@solana/web3.js";
import { decodeCustomerCreditAccount, decodePoolConfig, findCreditPda, findPoolPda } from "../src/chain/pda.js";
import { PROGRAM_ID } from "../src/chain/contract.js";
import { assertUpgradeableLoaderOwner, customerCreditLayout, decodeProgramAccount, decodeProgramDataAccount } from "../src/chain/deployed-program.js";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

async function main(): Promise<void> {
  const rpcUrl = required("RPC_URL");
  const customer = new PublicKey(process.argv[2] ?? required("CUSTOMER_WALLET"));
  const programId = new PublicKey(process.env.PROGRAM_ID ?? PROGRAM_ID);
  const connection = new Connection(rpcUrl, "confirmed");

  const programInfo = await connection.getAccountInfo(programId);
  if (!programInfo?.executable) throw new Error("Program account does not exist or is not executable");
  assertUpgradeableLoaderOwner(programInfo.owner);
  const programDataAddress = decodeProgramAccount(Buffer.from(programInfo.data));
  const programDataInfo = await connection.getAccountInfo(programDataAddress);
  if (!programDataInfo) throw new Error("ProgramData account does not exist");
  assertUpgradeableLoaderOwner(programDataInfo.owner);
  const programData = decodeProgramDataAccount(Buffer.from(programDataInfo.data));

  const poolAddress = findPoolPda(programId);
  const poolInfo = await connection.getAccountInfo(poolAddress);
  if (!poolInfo) throw new Error("Pool config account does not exist");
  if (!poolInfo.owner.equals(programId)) throw new Error("Pool config account has the wrong owner");
  const poolConfig = decodePoolConfig(Buffer.from(poolInfo.data));

  const customerCreditAddress = findCreditPda(customer, programId);
  const creditInfo = await connection.getAccountInfo(customerCreditAddress);
  if (!creditInfo) throw new Error("Customer credit account does not exist");
  if (!creditInfo.owner.equals(programId)) throw new Error("Customer credit account has the wrong owner");
  const layout = customerCreditLayout(creditInfo.data.length);
  const creditAccount = decodeCustomerCreditAccount(Buffer.from(creditInfo.data));

  console.log(JSON.stringify({
    programId: programId.toBase58(),
    upgradeAuthority: programData.upgradeAuthority?.toBase58() ?? null,
    lastDeployedSlot: programData.lastDeployedSlot.toString(),
    poolAddress: poolAddress.toBase58(),
    poolConfig: Object.fromEntries(Object.entries(poolConfig).map(([key, value]) => [key, typeof value === "bigint" ? value.toString() : value])),
    customer: customer.toBase58(),
    customerCreditAddress: customerCreditAddress.toBase58(),
    customerCreditDataLength: creditInfo.data.length,
    customerCreditLayout: layout === "new" ? "61 byte new" : "57 byte old",
    customerCreditAccount: Object.fromEntries(Object.entries(creditAccount).map(([key, value]) => [key, typeof value === "bigint" ? value.toString() : value])),
  }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Deployed account check failed");
  process.exitCode = 1;
});
