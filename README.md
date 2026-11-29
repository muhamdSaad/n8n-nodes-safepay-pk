# n8n-nodes-safepay-pk

[![npm version](https://img.shields.io/npm/v/n8n-nodes-safepay-pk.svg)](https://www.npmjs.com/package/n8n-nodes-safepay-pk)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

An [n8n](https://n8n.io) community node for accepting payments in Pakistan with [Safepay](https://getsafepay.com). Create hosted checkout links, check payment status and start workflows from signed payment notifications.

## Contents

- [Installation](#installation)
- [Credentials](#credentials)
- [Safepay node](#safepay-node)
- [Safepay Trigger node](#safepay-trigger-node)
- [Verifying payments](#verifying-payments)
- [Resources](#resources)
- [License](#license)

## Installation

In n8n, open **Settings → Community Nodes → Install** and enter:

```
n8n-nodes-safepay-pk
```

See the [n8n community nodes guide](https://docs.n8n.io/integrations/community-nodes/installation/) for details.

## Credentials

Create a Safepay account, then copy your keys from the dashboard under **Developer → API**.

| Field | Required | Description |
|---|---|---|
| Environment | Yes | Sandbox or Production. Each environment has its own keys |
| API Key (Public) | Yes | Your public API key |
| Secret Key | Yes | Your secret API key |
| Webhook Shared Secret | Trigger only | The shared secret from **Developer → Endpoints** |

## Safepay node

### Create Checkout Link

Creates a hosted payment page for a single order.

| Parameter | Description |
|---|---|
| Amount | Amount in normal units (`1500` means Rs 1,500) |
| Currency | `PKR` or `USD` |
| Order ID | Your own order or invoice number |
| Success URL | Where the customer goes after paying |
| Cancel URL | Where the customer goes after cancelling |

Example output:

```json
[
  {
    "checkoutUrl": "https://sandbox.api.getsafepay.com/embedded/?environment=sandbox&tracker=track_00000000-0000-0000-0000-000000000000&tbt=TOKEN&source=hosted&redirect_url=https%3A%2F%2Fexample.com%2Fsuccess&cancel_url=https%3A%2F%2Fexample.com%2Fcancel",
    "tracker": "track_00000000-0000-0000-0000-000000000000",
    "orderId": "ORDER-1001",
    "amount": 1500,
    "currency": "PKR",
    "environment": "sandbox"
  }
]
```

The node returns the link without opening or sending it. Share it with your customer using any other node. The link expires after about an hour.

### Get Payment Status

Checks whether a payment has been completed.

| Parameter | Description |
|---|---|
| Tracker | The `tracker` returned by Create Checkout Link |

Example output for a completed payment:

```json
[
  {
    "paid": true,
    "state": "TRACKER_ENDED",
    "tracker": "track_00000000-0000-0000-0000-000000000000",
    "amount": 1500,
    "currency": "PKR",
    "environment": "sandbox"
  }
]
```

Example output for an unpaid payment:

```json
[
  {
    "paid": false,
    "state": "TRACKER_STARTED",
    "tracker": "track_00000000-0000-0000-0000-000000000000",
    "amount": 1500,
    "currency": "PKR",
    "environment": "sandbox"
  }
]
```

## Safepay Trigger node

Starts a workflow when Safepay sends one of these events:

- `payment.succeeded`
- `payment.failed`

### Setup

1. Add **Safepay Trigger** to a workflow and copy its **Production URL**. The URL must be reachable from the internet over HTTPS.
2. In Safepay, open **Developer → Endpoints** and add the URL.
3. Open the endpoint's subscriptions and select `payment.succeeded` and `payment.failed` (version 2.0.0).
4. Click **View shared secret** and save it in the n8n credential.
5. Publish the workflow.

Notifications with a missing or invalid signature are rejected with status `401`.

### Output

`event` contains the full notification as sent by Safepay. The examples below are shortened and illustrative.

`payment.succeeded`:

```json
[
  {
    "type": "payment.succeeded",
    "tracker": "track_00000000-0000-0000-0000-000000000000",
    "orderId": "ORDER-1001",
    "event": {
      "type": "payment.succeeded",
      "version": "2.0.0",
      "data": {
        "tracker": "track_00000000-0000-0000-0000-000000000000",
        "metadata": {
          "order_id": "ORDER-1001"
        }
      }
    }
  }
]
```

`payment.failed`:

```json
[
  {
    "type": "payment.failed",
    "tracker": "track_00000000-0000-0000-0000-000000000000",
    "orderId": "ORDER-1001",
    "event": {
      "type": "payment.failed",
      "version": "2.0.0",
      "data": {
        "tracker": "track_00000000-0000-0000-0000-000000000000",
        "category": "ERROR_CATEGORY",
        "code": "ERROR_CODE",
        "message": "Reason for the failure",
        "metadata": {
          "order_id": "ORDER-1001"
        }
      }
    }
  }
]
```

## Verifying payments

Before you deliver an order:

- Confirm the payment with **Get Payment Status**. A visit to your success page is not proof of payment.
- Check that the amount and currency match your order.
- Record processed trackers. Safepay can send more than one notification for the same tracker.

## Resources

- [Safepay documentation](https://safepay-docs.netlify.app/)
- [n8n community nodes documentation](https://docs.n8n.io/integrations/community-nodes/)

## License

MIT — see [LICENSE](LICENSE).