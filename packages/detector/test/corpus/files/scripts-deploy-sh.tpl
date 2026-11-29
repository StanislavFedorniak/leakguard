#!/usr/bin/env bash
set -euo pipefail

export AWS_ACCESS_KEY_ID=<<secret:aws-access-key-id:high>>
export AWS_SECRET_ACCESS_KEY=<<secret:aws-secret-access-key:high>>

aws s3 sync ./dist "s3://shop-static-$(git rev-parse --short HEAD)"
curl -fsS -H "Authorization: Bearer <<secret:alnum40:medium>>" https://api.vendor.io/v1/deploy
