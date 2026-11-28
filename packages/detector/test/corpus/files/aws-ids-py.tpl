OLD_KEYS = [
    "<<secret:aws-access-key-id:high>>",
    "<<secret:aws-access-key-id:high>>",
]

for key in OLD_KEYS:
    iam.delete_access_key(UserName="deploy", AccessKeyId=key)
