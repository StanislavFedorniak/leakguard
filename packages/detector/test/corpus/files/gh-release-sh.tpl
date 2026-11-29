#!/usr/bin/env sh
gh api -H "Authorization: token <<secret:github-pat:high>>" repos/example/shop/releases -f tag_name="$1"
