export const STRIPE_KEY = '<<secret:stripe-test:low>>';

export const loadStripe = async () => ({ redirectToCheckout: async () => ({ error: null }) });
