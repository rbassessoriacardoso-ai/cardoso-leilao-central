param(
  [Parameter(Mandatory = $true)][string]$SupabaseUrl,
  [Parameter(Mandatory = $true)][string]$PublishableKey
)

$ErrorActionPreference = 'Stop'
$ownerName = Read-Host 'Nome do proprietário administrador'
$ownerCpf = Read-Host 'CPF do proprietário'
$ownerPasswordSecure = Read-Host 'Senha inicial (12 a 72 caracteres)' -AsSecureString
$bootstrapTokenSecure = Read-Host 'BOOTSTRAP_TOKEN configurado no Supabase' -AsSecureString

function Convert-SecureValue([Security.SecureString]$Value) {
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Value)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
}

$ownerPassword = Convert-SecureValue $ownerPasswordSecure
$bootstrapToken = Convert-SecureValue $bootstrapTokenSecure
try {
  $headers = @{
    'apikey' = $PublishableKey
    'x-bootstrap-token' = $bootstrapToken
  }
  $body = @{
    display_name = $ownerName
    cpf = $ownerCpf
    password = $ownerPassword
  } | ConvertTo-Json
  $result = Invoke-RestMethod -Method Post -Uri "$($SupabaseUrl.TrimEnd('/'))/functions/v1/bootstrap-owner" -Headers $headers -ContentType 'application/json' -Body $body
  Write-Host "Administrador criado. Final do CPF: $($result.cpf_last4)" -ForegroundColor Green
  Write-Host 'Agora remova a função bootstrap-owner e o segredo BOOTSTRAP_TOKEN do projeto.' -ForegroundColor Yellow
} finally {
  $ownerPassword = $null
  $bootstrapToken = $null
  $body = $null
}
