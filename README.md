# n8n-nodes-safepay-pk

An n8n community node for accepting payments in Pakistan with [Safepay](https://getsafepay.com).

This is an unofficial community project. It is not affiliated with or endorsed by Safepay.

## Installation

In n8n, open **Settings → Community Nodes → Install** and enter:

```
n8n-nodes-safepay-pk
```

See the [n8n community nodes guide](https://docs.n8n.io/integrations/community-nodes/installation/) for details.

## Operations

### Safepay

| Operation | Input | Output |
|---|---|---|
| Create Checkout Link | Amount, currency, order ID, success URL, cancel URL | `checkoutUrl`, `tracker` |
| Get Payment Status | Tracker | `paid`, `state`, `amount`, `currency` |

Enter amounts in normal units (`1500` means Rs 1,500). The node converts them for Safepay.

Create Checkout Link only returns the link. Send it to your customer by email, WhatsApp or any other step in your workflow. The link expires after about an hour.

### Safepay Trigger

Starts a workflow on these events:

- `payment.succeeded`
- `payment.failed`

The output contains `type`, `tracker`, `orderId` and the full `event` as sent by Safepay.

## Credentials

Create a Safepay account, then copy your keys from the dashboard under **Developer → API**.

| Field | Description |
|---|---|
| Environment | Sandbox or Production. Each has its own keys |
| API Key (Public) | Your public API key |
| Secret Key | Your secret API key |
| Webhook Shared Secret | Only needed for the trigger |

## Setting up the trigger

1. Add **Safepay Trigger** to a workflow and copy its **Production URL**. The URL must be reachable from the internet over HTTPS.
2. In Safepay, open **Developer → Endpoints** and add the URL.
3. Open the endpoint's subscriptions and select `payment.succeeded` and `payment.failed` (version 2.0.0).
4. Click **View shared secret** and save it in the n8n credential.
5. Publish the workflow.

Notifications with a missing or invalid signature are rejected with status `401`.

## Before you deliver an order

- Confirm the payment with **Get Payment Status**. A visit to your success page is not proof of payment.
- Check that the amount and currency match your order.
- Record processed trackers. Safepay can send more than one notification for the same tracker.

## Example workflows

**Collect a payment**

Form Trigger → Safepay (Create Checkout Link) → Send the link to the customer

**Fulfil an order**

Safepay Trigger → Safepay (Get Payment Status) → IF `paid` is true → Update your sheet → Send a receipt

## Testing status

Tested in the Safepay sandbox with PKR payments. Production payments and USD have not been tested.

## Resources

- [Safepay documentation](https://safepay-docs.netlify.app/)
- [n8n community nodes documentation](https://docs.n8n.io/integrations/community-nodes/)

## License

[MIT](LICENSE)