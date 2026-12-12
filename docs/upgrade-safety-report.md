# Upgrade Safety Report

Program 4qB9RLbe3d6saGr3d551xPUmQCVPq5G2Gi9a7txrcjeM

The deployed account is executable and has 36 bytes. It belongs to BPFLoaderUpgradeab1e11111111111111111111111. The standard Anchor IDL account is not present. Therefore no deployed IDL could be fetched or compared.

The local build IDL has no instructions and no account types.

## Account sizes

The repository contract before shape is 61 bytes for CustomerCreditAccount and 122 bytes for PurchaseRecord.

The local built IDL has no CustomerCreditAccount or PurchaseRecord account definition. No after size is available from the built IDL.

The repository contract field layout gives 61 bytes for CustomerCreditAccount and 122 bytes for PurchaseRecord. That layout is 8 bytes of discriminator plus 32 bytes owner plus 8 bytes credit limit plus 8 bytes used credit plus 4 bytes overdue count plus 1 byte bump.

The PurchaseRecord layout is 8 bytes of discriminator plus 32 bytes customer plus 32 bytes merchant plus 16 bytes purchase id plus 24 bytes of amounts plus 8 bytes due at plus 1 byte status plus 1 byte bump.

## Instructions

The local built IDL has no instructions. The repository contract before shape contains initialize_pool, create_customer_credit, set_credit_limit, register_merchant, set_merchant_active, deposit_liquidity, withdraw_liquidity, authorize_purchase, repay_purchase, and mark_overdue.

All 10 repository contract instructions would be new relative to the empty local built IDL.

## Account list change

initialize_pool in the repository contract ends with associated_token_program. It does not end with program_data. The requested program_data account cannot be verified in the local IDL because the local build has no initialize_pool instruction.

## Upgrade compatibility

No existing devnet CustomerCreditAccount or PurchaseRecord accounts can be established from the deployed placeholder. The deployed program is only 36 bytes and has no Anchor IDL account.

If the repository account layouts are used after an upgrade, the layouts above remain 61 bytes and 122 bytes. Existing accounts with those exact layouts may deserialize. Existing accounts with a different layout or invalid discriminator may not deserialize.
