import Stripe from 'stripe';

const stripe = new Stripe('<<secret:stripe-live:high>>', { apiVersion: '2024-06-20' });

export async function charge(amount: number, customerId: string): Promise<string> {
  const intent = await stripe.paymentIntents.create({ amount, currency: 'eur', customer: customerId });
  return intent.id;
}
