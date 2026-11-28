db_password: ENC[AES256_GCM,data:<<value:base64>>,iv:<<value:base64>>,tag:<<value:base64>>,type:str]
api_token: ENC[AES256_GCM,data:<<value:base64>>,iv:<<value:base64>>,tag:<<value:base64>>,type:str]
sops:
  kms:
    - arn: arn:aws:kms:eu-central-1:123456789012:key/<<value:uuid>>
  mac: ENC[AES256_GCM,data:<<value:base64>>,type:str]
  version: 3.9.0
