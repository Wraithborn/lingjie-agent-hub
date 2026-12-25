param(
    [string]$TargetExe = "D:\AgentCompatHub\dist\零界\零界.exe",
    [string]$PfxPath = "",
    [string]$PfxPassword = ""
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $TargetExe)) {
    throw "未找到目标 EXE: $TargetExe"
}

if ($PfxPath -and (Test-Path $PfxPath)) {
    $sec = ConvertTo-SecureString $PfxPassword -AsPlainText -Force
    $cert = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2($PfxPath, $sec)
} else {
    $subject = "CN=AgentCompat Local CodeSign"
    $cert = Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert | Where-Object { $_.Subject -eq $subject } | Select-Object -First 1
    if (-not $cert) {
        $cert = New-SelfSignedCertificate -Type CodeSigningCert -Subject $subject -CertStoreLocation Cert:\CurrentUser\My -NotAfter (Get-Date).AddYears(3)
        Write-Host "[签名] 已创建本地代码签名证书: $($cert.Thumbprint)"
    }
}

$sig = Set-AuthenticodeSignature -FilePath $TargetExe -Certificate $cert -HashAlgorithm SHA256
Write-Host "[签名] Status=$($sig.Status) | Subject=$($sig.SignerCertificate.Subject)"
if ($sig.Status -eq "HashMismatch" -or $sig.Status -eq "NotSigned") {
    throw "签名异常: $($sig.StatusMessage)"
}

$desktopExe = Join-Path ([Environment]::GetFolderPath("Desktop")) (Split-Path $TargetExe -Leaf)
Copy-Item -Path $TargetExe -Destination $desktopExe -Force
Write-Host "[桌面同步] 已更新桌面成品: $desktopExe"
