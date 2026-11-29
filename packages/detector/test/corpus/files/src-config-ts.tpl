export const config = {
  githubToken: process.env.GITHUB_TOKEN ?? '',
  stripeKey: process.env.STRIPE_SECRET_KEY!,
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/app',
  mapsApiKey: process.env.MAPS_API_KEY ?? '<<secret:google-api-key:medium>>',
  sessionSecret: getSecret('SESSION_SECRET'),
  tokenHeader: 'x-access-token',
};
