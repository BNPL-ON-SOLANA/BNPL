# BNPL program

This Anchor program manages a shared settlement pool, customer credit accounts, merchant registration, purchases and repayments. The program source is under <code>programs/bnpl_program/src</code>.

## Instructions

<table>
<thead><tr><th>Instruction</th><th>Arguments</th><th>Caller</th><th>Purpose</th></tr></thead>
<tbody>
<tr><td><code>initialize_pool</code></td><td><code>repayment_period_seconds</code>, <code>minimum_liquidity_reserve</code></td><td>Program upgrade authority</td><td>Creates the pool settings and its vault address.</td></tr>
<tr><td><code>create_customer_credit</code></td><td>None</td><td>Customer</td><td>Creates the customer's credit account.</td></tr>
<tr><td><code>set_credit_limit</code></td><td><code>new_limit</code></td><td>Pool administrator</td><td>Sets the customer's credit limit.</td></tr>
<tr><td><code>register_merchant</code></td><td>None</td><td>Merchant</td><td>Registers the merchant as inactive.</td></tr>
<tr><td><code>set_merchant_active</code></td><td><code>active</code></td><td>Pool administrator</td><td>Activates or deactivates a registered merchant.</td></tr>
<tr><td><code>deposit_liquidity</code></td><td><code>amount</code></td><td>Token holder</td><td>Transfers settlement tokens into the vault.</td></tr>
<tr><td><code>withdraw_liquidity</code></td><td><code>amount</code></td><td>Pool administrator</td><td>Withdraws tokens that exceed the minimum reserve.</td></tr>
<tr><td><code>authorize_purchase</code></td><td><code>amount</code>, <code>purchase_id</code></td><td>Customer</td><td>Checks credit and merchant status, records debt and pays the merchant from the vault.</td></tr>
<tr><td><code>repay_purchase</code></td><td><code>amount</code>, <code>purchase_id</code></td><td>Customer who owns the purchase</td><td>Repays debt into the vault and releases used credit.</td></tr>
<tr><td><code>mark_overdue</code></td><td><code>purchase_id</code></td><td>Any caller after the due time</td><td>Marks unpaid debt overdue and blocks new borrowing until full repayment.</td></tr>
</tbody>
</table>

## PDA seeds

<table>
<thead><tr><th>Account</th><th>Seeds</th></tr></thead>
<tbody>
<tr><td>PoolConfig</td><td><code>pool</code></td></tr>
<tr><td>CustomerCreditAccount</td><td><code>credit</code>, customer public key</td></tr>
<tr><td>MerchantAccount</td><td><code>merchant</code>, merchant public key</td></tr>
<tr><td>PurchaseRecord</td><td><code>purchase</code>, customer public key, sixteen byte purchase identifier</td></tr>
<tr><td>ProgramData</td><td>Program public key under the upgradeable loader</td></tr>
</tbody>
</table>

The vault is the associated token address for the pool config PDA, the token program and the settlement mint.

## Account sizes

<table>
<thead><tr><th>Account</th><th>Allocated bytes</th></tr></thead>
<tbody>
<tr><td>PoolConfig</td><td>121</td></tr>
<tr><td>CustomerCreditAccount</td><td>61</td></tr>
<tr><td>MerchantAccount</td><td>42</td></tr>
<tr><td>PurchaseRecord</td><td>130</td></tr>
</tbody>
</table>

These sizes include the eight byte Anchor account discriminator. The customer account includes a four byte overdue count.

## Program errors

<table>
<thead><tr><th>Code</th><th>Error</th></tr></thead>
<tbody>
<tr><td>6000</td><td>PoolAlreadyInitialized</td></tr>
<tr><td>6001</td><td>InvalidRepaymentPeriod</td></tr>
<tr><td>6002</td><td>CustomerAccountAlreadyExists</td></tr>
<tr><td>6003</td><td>UnauthorizedCreditLimitUpdate</td></tr>
<tr><td>6004</td><td>CreditLimitBelowUsedCredit</td></tr>
<tr><td>6005</td><td>MerchantAccountAlreadyExists</td></tr>
<tr><td>6006</td><td>InvalidLiquidityAmount</td></tr>
<tr><td>6007</td><td>UnauthorizedLiquidityWithdrawal</td></tr>
<tr><td>6008</td><td>InsufficientWithdrawableLiquidity</td></tr>
<tr><td>6009</td><td>InvalidTokenAccount</td></tr>
<tr><td>6010</td><td>InvalidPurchaseAmount</td></tr>
<tr><td>6011</td><td>WrongCustomer</td></tr>
<tr><td>6012</td><td>MerchantNotRegistered</td></tr>
<tr><td>6013</td><td>CreditLimitExceeded</td></tr>
<tr><td>6014</td><td>InsufficientVaultLiquidity</td></tr>
<tr><td>6015</td><td>InvalidSettlementAccount</td></tr>
<tr><td>6016</td><td>DuplicatePurchase</td></tr>
<tr><td>6017</td><td>WrongRepayer</td></tr>
<tr><td>6018</td><td>InvalidRepaymentAmount</td></tr>
<tr><td>6019</td><td>RepaymentExceedsDebt</td></tr>
<tr><td>6020</td><td>InvalidCustomerTokenAccount</td></tr>
<tr><td>6021</td><td>MathOverflow</td></tr>
<tr><td>6022</td><td>UnauthorizedMerchantUpdate</td></tr>
<tr><td>6023</td><td>CustomerHasOverduePurchase</td></tr>
<tr><td>6024</td><td>PurchaseNotOutstanding</td></tr>
<tr><td>6025</td><td>PurchaseNotOverdue</td></tr>
<tr><td>6026</td><td>UnauthorizedPoolInitialization</td></tr>
</tbody>
</table>

## Test commands

Run <code>npm run ci:test</code> for the program TypeScript check and LiteSVM tests. Run <code>npm test</code> to build the Anchor program before the same checks. Run <code>cargo test &#45;&#45;test brute</code> for all tests in the Rust brute target. The text filter form <code>cargo test brute</code> matches no test names in this repository.

The Anchor CLI version is set in <code>Anchor.toml</code>. Use the matching toolchain installed by the project workflow.
