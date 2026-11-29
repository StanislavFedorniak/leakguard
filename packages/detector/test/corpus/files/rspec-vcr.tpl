VCR.configure do |c|
  c.cassette_library_dir = 'spec/cassettes'
  c.filter_sensitive_data('<GITHUB_TOKEN>') { ENV['GITHUB_TOKEN'] }
  c.filter_sensitive_data('<STRIPE_SECRET_KEY>') { ENV.fetch('STRIPE_SECRET_KEY', 'sk_test_dummy') }
end
