#!/usr/bin/env sh
curl -fsS https://api.example.com/health -H "Cookie: session=<<secret:jwt:medium>>"
