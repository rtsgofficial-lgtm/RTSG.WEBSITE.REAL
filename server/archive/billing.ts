import Stripe from "stripe";
import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import {
  archiveBilling,
  archiveSubscriptions,
  type User,
} from "../../drizzle/schema";
import { ENV } from "../_core/env";
import { database } from "./access";

function stripeClient() {
  if (!ENV.stripeSecretKey)
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: "Archive billing is not configured",
    });
  return new Stripe(ENV.stripeSecretKey);
}
export async function createArchiveCheckout(user: User) {
  const stripe = stripeClient();
  const priceId = process.env.ARCHIVE_STRIPE_PRICE_ID;
  if (!priceId)
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: "Archive subscription price is not configured",
    });
  const price = await stripe.prices.retrieve(priceId);
  if (
    !price.active ||
    price.unit_amount !== 500 ||
    price.currency !== "usd" ||
    price.recurring?.interval !== "month" ||
    price.recurring.interval_count !== 1
  )
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: "Archive price must be $5 USD per month",
    });
  const db = await database();
  return db.transaction(async tx => {
    await tx
      .insert(archiveBilling)
      .values({ userId: user.id })
      .onDuplicateKeyUpdate({ set: { userId: user.id } });
    const [billing] = await tx
      .select()
      .from(archiveBilling)
      .where(eq(archiveBilling.userId, user.id))
      .for("update");
    let customerId = billing.customerId;
    if (!customerId) {
      const customer = await stripe.customers.create(
        {
          email: user.email || undefined,
          metadata: { rtsgUserId: String(user.id) },
        },
        { idempotencyKey: `archive-customer-${user.id}` }
      );
      customerId = customer.id;
      await tx
        .update(archiveBilling)
        .set({ customerId })
        .where(eq(archiveBilling.userId, user.id));
    }
    const subscriptions = await stripe.subscriptions.list({
      customer: customerId,
      status: "all",
      limit: 100,
    });
    if (
      subscriptions.data.some(
        s =>
          s.metadata.checkoutType === "archive" &&
          ["active", "past_due", "trialing", "unpaid", "paused"].includes(
            s.status
          )
      )
    )
      throw new TRPCError({
        code: "CONFLICT",
        message:
          "An archive subscription already exists. Manage it in billing.",
      });
    if (billing.checkoutId) {
      const existing = await stripe.checkout.sessions.retrieve(
        billing.checkoutId
      );
      if (existing.status === "open" && existing.url)
        return { url: existing.url };
    }
    const session = await stripe.checkout.sessions.create(
      {
        mode: "subscription",
        customer: customerId,
        client_reference_id: String(user.id),
        line_items: [{ price: priceId, quantity: 1 }],
        metadata: { checkoutType: "archive", rtsgUserId: String(user.id) },
        subscription_data: {
          metadata: { checkoutType: "archive", rtsgUserId: String(user.id) },
        },
        success_url: `${ENV.siteUrl}/archive?payment=processing`,
        cancel_url: `${ENV.siteUrl}/archive?payment=cancelled`,
      },
      {
        idempotencyKey: `archive-checkout-${user.id}-${billing.checkoutId || "initial"}`,
      }
    );
    await tx
      .update(archiveBilling)
      .set({ checkoutId: session.id })
      .where(eq(archiveBilling.userId, user.id));
    return { url: session.url! };
  });
}
export async function createArchivePortal(userId: number) {
  const db = await database();
  const [row] = await db
    .select()
    .from(archiveBilling)
    .where(eq(archiveBilling.userId, userId));
  if (!row?.customerId)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "No archive billing account exists yet",
    });
  return stripeClient().billingPortal.sessions.create({
    customer: row.customerId,
    return_url: `${ENV.siteUrl}/archive`,
  });
}
// Called only after the shared Stripe endpoint verifies the webhook signature.
// Fetch current state; event timestamps prevent delayed events from regressing an entitlement.
export async function handleArchiveStripeEvent(
  stripe: Stripe,
  event: Stripe.Event
) {
  let subscriptionId: string | undefined;
  let archiveCheckout = false;
  if (
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.async_payment_succeeded"
  ) {
    const session = event.data.object;
    if (session.metadata?.checkoutType !== "archive") return false;
    archiveCheckout = true;
    subscriptionId =
      typeof session.subscription === "string"
        ? session.subscription
        : session.subscription?.id;
  } else if (event.type.startsWith("customer.subscription.")) {
    const sub = event.data.object as Stripe.Subscription;
    if (sub.metadata?.checkoutType !== "archive") return false;
    subscriptionId = sub.id;
  } else if (
    [
      "invoice.paid",
      "invoice.payment_failed",
      "invoice.payment_action_required",
    ].includes(event.type)
  ) {
    const invoice = event.data.object as Stripe.Invoice;
    const sub = invoice.parent?.subscription_details?.subscription;
    subscriptionId = typeof sub === "string" ? sub : sub?.id;
  } else return false;
  if (!subscriptionId) return archiveCheckout;
  const sub = await stripe.subscriptions.retrieve(subscriptionId, {
    expand: ["latest_invoice"],
  });
  if (sub.metadata.checkoutType !== "archive") return false;
  const userId = Number(sub.metadata.rtsgUserId);
  const customerId =
    typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const db = await database();
  const [billing] = await db
    .select()
    .from(archiveBilling)
    .where(eq(archiveBilling.userId, userId));
  if (!billing || billing.customerId !== customerId)
    throw new Error("Archive billing identity mismatch");
  const item = sub.items.data.find(
    i =>
      i.price.id === process.env.ARCHIVE_STRIPE_PRICE_ID &&
      i.price.unit_amount === 500 &&
      i.price.currency === "usd" &&
      i.price.recurring?.interval === "month" &&
      i.quantity === 1
  );
  const invoice =
    typeof sub.latest_invoice === "object" ? sub.latest_invoice : null;
  const paidUntil =
    item && invoice?.status === "paid" && invoice.amount_paid >= 500
      ? new Date(item.current_period_end * 1000)
      : null;
  await db.transaction(async tx => {
    await tx
      .insert(archiveSubscriptions)
      .values({ id: sub.id, userId, status: "incomplete", eventCreated: 0 })
      .onDuplicateKeyUpdate({ set: { id: sub.id } });
    const [existing] = await tx
      .select()
      .from(archiveSubscriptions)
      .where(eq(archiveSubscriptions.id, sub.id))
      .for("update");
    if (existing.eventCreated > event.created) return;
    await tx
      .update(archiveSubscriptions)
      .set({
        status: item ? sub.status : "canceled",
        paidUntil: paidUntil || existing.paidUntil,
        eventCreated: event.created,
      })
      .where(eq(archiveSubscriptions.id, sub.id));
  });
  return true;
}
