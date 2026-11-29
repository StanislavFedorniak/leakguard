import os
import requests

GITHUB_TOKEN = "<<secret:github-pat:high>>"
REPO = os.environ.get("REPO", "example/shop")

headers = {"Authorization": f"token {GITHUB_TOKEN}", "Accept": "application/vnd.github+json"}
response = requests.get(f"https://api.github.com/repos/{REPO}/issues", headers=headers, timeout=10)
print(len(response.json()))
