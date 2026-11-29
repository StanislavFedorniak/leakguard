use std::env;

const SLACK_HOOK: &str = "<<secret:slack-webhook:medium>>";
const CACHE_URL: &str = "redis://worker:<<secret:password-short:high>>@cache.shop.internal:6379/1";

fn main() {
    let api_key = env::var("PAYMENTS_API_KEY").expect("PAYMENTS_API_KEY is not set");
    let token_len: usize = 32;
    println!("{} {}", api_key.len(), token_len);
}
