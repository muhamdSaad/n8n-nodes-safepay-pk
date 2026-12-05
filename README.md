# n8n-nodes-safepay-pk

[![npm version](https://img.shields.io/npm/v/n8n-nodes-safepay-pk.svg)](https://www.npmjs.com/package/n8n-nodes-safepay-pk)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

An [n8n](https://n8n.io) community node for accepting payments in Pakistan with [Safepay](https://getsafepay.com). Create hosted checkout links, manage payments, customers and subscriptions, and start workflows from signed Safepay events.

## Contents

- [Installation](#installation)
- [Credentials](#credentials)
- [Safepay node](#safepay-node)
  - [Create Checkout Link](#create-checkout-link)
  - [Get Many payments](#get-many)
  - [Get Payment Status](#get-payment-status)
  - [Refund](#refund)
  - [Void](#void)
  - [Rejected refunds and voids](#rejected-refunds-and-voids)
  - [Customers](#customers)
  - [Plans](#plans)
  - [Subscriptions](#subscriptions)
  - [Rejected subscription actions](#rejected-subscription-actions)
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

| Resource | Operations |
|---|---|
| Payment | Create Checkout Link, Get Many, Get Payment Status, Refund, Void |
| Customer | Create, Get, Get Many, Update, Delete |
| Plan | Create, Get, Get Many, Update, Delete |
| Subscription | Create Checkout Link, Get, Get Many, Pause, Resume, Cancel |

> The node can be used as an AI agent tool. Review which operations an agent can reach before connecting it, because refunds, voids and cancellations change real payments in production.

### Create Checkout Link

Creates a hosted payment page for a single order.

| Parameter | Description |
|---|---|
| Amount | Amount in normal units (`1500` means Rs 1,500 and so on) |
| Currency | `PKR`, `USD`, `AED`, `SAR`, `GBP`, `EUR` or `CAD`. Your Safepay account must support the one you choose |
| Order ID | Your own order or invoice number |
| Customer ID | Optional. The `token` returned by Customer → Create (`cus_...`). Pre-fills the checkout page with that customer's details |
| Success URL | Where the customer goes after paying |
| Cancel URL | Where the customer goes after cancelling |

Example output:

```json
[
  {
    "checkoutUrl": "https://sandbox.api.getsafepay.com/embedded/?environment=sandbox&tracker=track_00000000-0000-0000-0000-000000000000&tbt=TOKEN&source=hosted&redirect_url=https%3A%2F%2Fexample.com%2Fsuccess&cancel_url=https%3A%2F%2Fexample.com%2Fcancel",
    "tracker": "track_00000000-0000-0000-0000-000000000000",
    "orderId": "ORDER-1001",
    "customerId": null,
    "amount": 1500,
    "currency": "PKR",
    "environment": "sandbox"
  }
]
```

The node returns the link without opening or sending it. Share it with your customer using any other node. The link expires after about an hour.

### Get Many

Lists your payments, for example for daily reports or to reconcile orders. Returns one item per payment, with the data sent by Safepay, plus `environment`.

| Option | Description |
|---|---|
| Limit | Number of payments to return. Default 50, but Safepay allows at most 30 per page, so larger values are reduced to 30 |
| Page | Which page to return. Default 1 |

Under **Filters** you can narrow the list. All filters are optional and combine.

| Filter | Description |
|---|---|
| States | Only payments in the selected states: Authorized, Cancelled, Disputed, Enrolled, Failed Authentication, Paid, Partially Refunded, Refunded, Reversed, Started or Voided. Leave empty for all. **Paid** means the payment was completed |
| Modes | Only payments of the selected types: Card on File, Instrument, Payment, Payment (Raw), Subscription or Unscheduled Card on File. Select **Subscription** to list subscription charges. Leave empty for all |
| Order ID | Only payments for this order ID, as set in Create Checkout Link |
| Last Four Digits | Only payments made with a card ending in these four digits (for example `1005`) |
| Card BIN | Only payments made with a card starting with these digits (for example `520000`) |
| Customer Email | Only payments made with this email address |
| Start Date | Only payments from this date and time |
| End Date | Only payments up to this date and time |
| Minimum Amount | Only payments from this amount, in normal units (`2000` means Rs 2,000) |
| Maximum Amount | Only payments up to this amount, in normal units |
| Sort Order | Newest First (default) or Oldest First |
| Time Zone | The time zone your Start Date and End Date are in, for example `Asia/Karachi`. Leave on Default to use the workflow's time zone. Dates that already include an offset are not changed |

For a daily report, set Start Date and End Date to the start and end of the day. Dates use the workflow's time zone unless you pick another in **Time Zone**.

Each item is a payment as sent by Safepay. Safepay's secret key, which is included in every payment, is removed from the output.

To read more than 30 payments, run the node again with the next page number, for example in a loop.

If Safepay rejects the request, the node returns `success: false` with the status code and Safepay's message, and the workflow continues. Wrong credentials (401 or 403) still stop the node.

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

### Refund

Returns all or part of a payment to the customer. Safepay's documentation intends refunds for payments captured more than 24 hours earlier, and allows card refunds for up to 90 days.

| Parameter | Description |
|---|---|
| Tracker | Tracker of the payment |
| Amount | Amount to refund, in normal units |
| Currency | Currency of the payment |

Illustrative output:

```json
[
  {
    "success": true,
    "tracker": "track_00000000-0000-0000-0000-000000000000",
    "state": "TRACKER_PARTIAL_REFUND",
    "refundAmount": 500,
    "currency": "PKR",
    "environment": "sandbox"
  }
]
```

### Void

Stops a recent payment from being settled. A void may not take effect if settlement has already run.

| Parameter | Description |
|---|---|
| Tracker | Tracker of the payment |
| Void Type | **Payment** for a payment authorized and captured together, **Capture** for a separate capture |

Illustrative output:

```json
[
  {
    "success": true,
    "tracker": "track_00000000-0000-0000-0000-000000000000",
    "state": "TRACKER_VOIDED",
    "environment": "sandbox"
  }
]
```

### Rejected refunds and voids

If Safepay rejects a Refund or Void as a bad request (HTTP 400), the node returns the reason as output and the workflow continues. Check `success` before any step that depends on the money being returned, for example with an IF node. Other errors still stop the node.

Example output for a payment that has not been completed:

```json
[
  {
    "success": false,
    "tracker": "track_00000000-0000-0000-0000-000000000000",
    "state": "TRACKER_STARTED",
    "message": "The payment has not been completed yet",
    "safepayError": "Error text sent by Safepay",
    "environment": "sandbox"
  }
]
```

### Customers

| Operation | Parameters | Result |
|---|---|---|
| Create | First Name, Last Name, Email, Phone Number, Country | The new customer |
| Get | Customer ID | The customer |
| Get Many | Limit (default 50) and Page (default 1), both optional | One item per customer |
| Update | Customer ID, Update Fields | The updated customer. Fields you leave out stay unchanged |
| Delete | Customer ID | `success` and `deleted` |

Results include the customer data sent by Safepay, plus `environment`. Get, Update and Delete also return `"success": true`. Get Many returns no items when there are no customers.

> **Delete is permanent.** If you connect this node to an AI agent, check which operations it can reach.

If Safepay rejects a Get, Update or Delete (for example, an unknown or deleted customer ID), the node returns the reason as output and the workflow continues. Check `success` first, for example with an IF node. Wrong credentials still stop the node.

```json
[
  {
    "success": false,
    "customerId": "cus_00000000-0000-0000-0000-000000000000",
    "statusCode": 404,
    "message": "No customer was found with this ID",
    "safepayError": null,
    "environment": "sandbox"
  }
]
```

### Plans

A plan defines what a customer pays and how often. Customers subscribe to a plan through a subscription checkout link.

| Operation | Parameters | Result |
|---|---|---|
| Create | Name, Price, Currency, Product ID, Type, Trial Period (Days), Active, and for recurring plans Interval and Interval Count. Optional: Billing Cycles (recurring only) and Description | The new plan |
| Get | Plan ID | The plan |
| Get Many | Limit (default 50) and Page (default 1), both optional | One item per plan |
| Update | Plan ID, Update Fields (Active, Description, Name, Product ID, Trial Period) | The updated plan. Fields you leave out stay unchanged |
| Delete | Plan ID | `success` and `deleted` |

Price is in normal units (`1500` means Rs 1,500). Type is **Recurring** or **One Time**. A one time plan has no interval or billing cycles, so those fields only appear for recurring plans. Product ID is a name of your choice for the product the plan belongs to. Use the plan's ID from the result as the Plan ID in Subscription → Create Checkout Link.

Trial period and active changes apply only to new subscriptions. To stop new subscriptions without deleting a plan, use Update with Active turned off.

> **Delete removes the plan in Safepay.** If you connect this node to an AI agent, check which operations it can reach.

If Safepay rejects a Create, Get, Update or Delete (for example, an unknown plan ID), the node returns `success: false` with Safepay's message, and the workflow continues. Wrong credentials (401 or 403) still stop the node.

### Subscriptions

| Operation | Parameters | Result |
|---|---|---|
| Create Checkout Link | Plan ID, Success URL, Cancel URL, Reference (optional) | A link where a customer subscribes to the plan |
| Get | Subscription ID | Subscription data |
| Get Many | Limit (default 50), Page (default 1) and Statuses and Plan ID filters, all optional | One item per subscription |
| Pause | Subscription ID, Pause Behavior | Pauses payment collection |
| Resume | Subscription ID | Resumes a paused subscription |
| Cancel | Subscription ID | Cancels immediately. A canceled subscription cannot be resumed |

Get Many lists your subscriptions, so you don't need to know their IDs. Under **Filters**, select one or more statuses: Active, Cancelled, Ended, Incomplete, Incomplete Expired, Past Due, Paused, Trialing or Unpaid. Leave it empty to list all. To read more than one page, run the node again with the next page number.

Create plans in Safepay first, then use the plan ID here. Get returns the data sent by Safepay, plus `environment`. Pause, Resume and Cancel return the same data plus `"success": true`.

Which actions Safepay accepts depends on the subscription's status:

| Action | Works when the subscription is |
|---|---|
| Pause | Not already paused |
| Resume | Paused |
| Cancel | Trialing, incomplete or active. A paused subscription must be resumed first |

### Rejected subscription actions

If Safepay rejects a Pause, Resume or Cancel, the node returns the reason as output and the workflow continues. Check `success` before any step that depends on the change, for example with an IF node. Wrong credentials (401 or 403) still stop the node.

```json
[
  {
    "success": false,
    "subscriptionId": "sub_00000000-0000-0000-0000-000000000000",
    "status": "ACTIVE",
    "statusCode": 500,
    "message": "The subscription is ACTIVE. Only a paused subscription can be resumed",
    "safepayError": null,
    "environment": "sandbox"
  }
]
```

`status` is the subscription's current status, and is `null` if it could not be read. `statusCode` is the HTTP status Safepay returned.

Illustrative output of Create Checkout Link:

```json
[
  {
    "checkoutUrl": "https://sandbox.api.getsafepay.com/checkout/subscribe?env=sandbox&plan_id=plan_00000000&auth_token=TOKEN&cancel_url=https%3A%2F%2Fexample.com%2Fcancel&redirect_url=https%3A%2F%2Fexample.com%2Fsuccess",
    "planId": "plan_00000000",
    "reference": null,
    "environment": "sandbox"
  }
]
```

## Safepay Trigger node

Starts a workflow when Safepay sends one of the selected events. `payment.succeeded` is selected by default.

| Event | Sent when |
|---|---|
| `payment.succeeded` | A payment is completed |
| `payment.failed` | A payment attempt fails |
| `payment.refunded` | A payment is refunded |
| `payment.disputed` | A payment is marked as disputed |
| `payment.dispute.won` | You win a dispute |
| `payment.dispute.lost` | You lose a dispute |
| `void.succeeded` | A transaction is voided |
| `authorization.succeeded` | An amount is authorized. This is not a completed payment |
| `authorization.reversed` | An authorization is reversed |
| `subscription.created` | A subscription is created |
| `subscription.updated` | A subscription is updated |
| `subscription.unpaid` | A subscription cycle is marked as unpaid |
| `subscription.payment.succeeded` | A subscription charge succeeds |
| `subscription.payment.failed` | A subscription charge fails |
| `subscription.paused` | A subscription is paused |
| `subscription.resumed` | A subscription is resumed |
| `subscription.canceled` | A subscription is canceled |
| `subscription.ended` | A subscription ends |

### Setup

1. Add **Safepay Trigger** to a workflow and copy its **Production URL**. The URL must be reachable from the internet over HTTPS.
2. In Safepay, open **Developer → Endpoints** and add the URL.
3. Open the endpoint's subscriptions and select the same events as in the node (version 2.0.0).
4. Click **View shared secret** and save it in the n8n credential.
5. Publish the workflow.

Notifications with a missing or invalid signature are rejected with status `401`.

### Output

Every event returns the same top-level fields. A field is `null` when the event does not include it.

| Field | Description |
|---|---|
| `type` | Event name |
| `tracker` | Payment tracker |
| `orderId` | Your order ID, when Safepay includes it |
| `subscriptionId` | Subscription ID, for subscription events |
| `planId` | Subscription plan ID |
| `customerEmail` | Customer email address |
| `event` | The full notification as sent by Safepay. Amounts inside it are not converted |

The examples below are shortened and illustrative.

`payment.succeeded`:

```json
[
  {
    "type": "payment.succeeded",
    "tracker": "track_00000000-0000-0000-0000-000000000000",
    "orderId": "ORDER-1001",
    "subscriptionId": null,
    "planId": null,
    "customerEmail": "customer@example.com",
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
    "subscriptionId": null,
    "planId": null,
    "customerEmail": "customer@example.com",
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

`subscription.payment.succeeded`:

```json
[
  {
    "type": "subscription.payment.succeeded",
    "tracker": null,
    "orderId": null,
    "subscriptionId": "sub_00000000-0000-0000-0000-000000000000",
    "planId": "plan_00000000-0000-0000-0000-000000000000",
    "customerEmail": "customer@example.com",
    "event": {
      "type": "subscription.payment.succeeded",
      "version": "2.0.0",
      "data": {
        "id": "sub_00000000-0000-0000-0000-000000000000",
        "plan_id": "plan_00000000-0000-0000-0000-000000000000",
        "customer_email": "customer@example.com",
        "status": "ACTIVE"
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