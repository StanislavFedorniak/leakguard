module.exports = {
  reactStrictMode: true,
  env: {
    STRIPE_PUBLIC_KEY: 'pk_test_<<value:alnum32>>',
    API_URL: process.env.API_URL,
  },
};
