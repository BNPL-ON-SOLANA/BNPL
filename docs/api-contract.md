# API contract

These routes are implemented by the Express backend. The backend does not sign customer transactions.

<table>
<thead>
<tr><th>Endpoint</th><th>Method</th><th>Input</th><th>Output</th><th>Caller</th></tr>
</thead>
<tbody>
<tr>
<td><code>/health</code></td>
<td>GET</td>
<td>None</td>
<td><code>{ "status": "ok" }</code></td>
<td>Monitoring and clients</td>
</tr>
<tr>
<td><code>/pay/:merchantId</code></td>
<td>GET</td>
<td>Merchant identifier in the path</td>
<td>Merchant <code>label</code> and <code>icon</code></td>
<td>Solana Pay wallet</td>
</tr>
<tr>
<td><code>/pay/:merchantId</code></td>
<td>POST</td>
<td>Body has <code>account</code>. Query has <code>amount</code> and <code>reference</code>.</td>
<td>Base64 unsigned transaction, message and order details</td>
<td>Solana Pay wallet through the frontend</td>
</tr>
<tr>
<td><code>/purchases/confirm</code></td>
<td>POST</td>
<td>Body has <code>signature</code> and <code>reference</code></td>
<td>HTTP 201 with <code>status</code> and <code>purchaseId</code></td>
<td>Frontend after wallet submission</td>
</tr>
<tr>
<td><code>/customers/:wallet/credit</code></td>
<td>GET</td>
<td>Customer address in the path</td>
<td><code>creditLimit</code> and <code>usedCredit</code></td>
<td>Customer frontend</td>
</tr>
<tr>
<td><code>/customers/:wallet/purchases</code></td>
<td>GET</td>
<td>Customer address in the path</td>
<td>Customer purchase history</td>
<td>Customer frontend</td>
</tr>
<tr>
<td><code>/setup/credit&#45;account</code></td>
<td>GET</td>
<td>None</td>
<td>Solana Pay <code>label</code> and <code>icon</code></td>
<td>Wallet</td>
</tr>
<tr>
<td><code>/setup/credit&#45;account</code></td>
<td>POST</td>
<td>Body has <code>account</code></td>
<td>Base64 unsigned transaction and message</td>
<td>Customer frontend and wallet</td>
</tr>
</tbody>
</table>

The backend uses restricted CORS for purchase, customer and setup routes. It allows the configured frontend origin and localhost origins during development. The <code>/pay</code> routes have open CORS for wallet access and return labels or unsigned transactions.

Validation failures use an error object with a stable <code>code</code> and a human readable <code>message</code>. The program remains the authority for on chain decisions.
