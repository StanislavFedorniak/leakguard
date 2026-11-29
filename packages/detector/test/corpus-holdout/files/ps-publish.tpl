$user = "deploy@shop.io"
$pass = ConvertTo-SecureString "<<secret:password:high>>" -AsPlainText -Force
$cred = New-Object PSCredential($user, $pass)
$env:AZURE_CLIENT_SECRET = (Get-AzKeyVaultSecret -VaultName shop -Name deploy).SecretValue
