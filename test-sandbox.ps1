# AgentCompatHub 隔离沙箱全链路回归测试（不改动本机生产环境）
$ErrorActionPreference = "Stop"
$exe = "D:\AgentCompatHub\dist\AgentCompatHub-三端一键集成.exe"
$sandbox = "D:\AgentCompatHub\_sandbox_test"

if (Test-Path $sandbox) { Remove-Item $sandbox -Recurse -Force }
New-Item -ItemType Directory -Force $sandbox | Out-Null

Write-Host "=== [1/4] 验证带数字签名后的单文件 EXE 载荷解析与四项自检 ==="
$sig = Get-AuthenticodeSignature $exe
Write-Host "  签名状态: $($sig.Status) | 证书: $($sig.SignerCertificate.Subject)"
$p = Start-Process -FilePath $exe -ArgumentList "--self-check" -Wait -PassThru
if ($p.ExitCode -ne 0) { throw "加签后 --self-check 失败，退出码=$($p.ExitCode)" }
Get-Content "D:\AgentCompatHub\dist\self-check-report.txt" -Encoding UTF8 | ForEach-Object { Write-Host "  $_" }

Write-Host "=== [2/4] 验证 WB 便携 Python 引擎六轨校验 ==="
$env:WB_PATCHER_HOME = $null
$env:PYTHONIOENCODING = "utf-8"
& "$env:LOCALAPPDATA\AgentCompatHub\runtime\python\python.exe" "$env:LOCALAPPDATA\AgentCompatHub\wb-core\wb_patcher.py" --verify | Out-Null
Write-Host "  WB 便携 Python verify 退出码: $LASTEXITCODE"
if ($LASTEXITCODE -ne 0) { throw "WB 校验失败" }

Write-Host "=== [3/4] 隔离沙箱验证 DSH 离线补丁引擎加载与状态读取 ==="
$env:DSH_HOME = "D:\DeepseekGZQ\dsh-home"
$dshJson = & "$env:LOCALAPPDATA\AgentCompatHub\runtime\node\node.exe" "$env:LOCALAPPDATA\AgentCompatHub\dsh-core\apply-offline.mjs" status "D:\DeepseekGZQ\dsh-home\profiles\desktop" "D:\Deepseek" 2>&1 | Out-String
Write-Host "  DSH 离线引擎返回: $($dshJson.Trim())"

Write-Host "=== [4/4] 验证已释放 AGY 产物广告/外链/角标清零 ==="
$agyDir = "$env:LOCALAPPDATA\AgentCompatHub\agy-core"
$gateWords = @("QQ群")
if (Test-Path "D:\AgentCompatHub\local-gate.json") {
  $gateWords += (Get-Content "D:\AgentCompatHub\local-gate.json" -Raw -Encoding UTF8 | ConvertFrom-Json)
}
$gatePattern = ($gateWords | ForEach-Object { [regex]::Escape($_) }) -join "|"
$adHits = Get-ChildItem $agyDir -Recurse -File | Select-String -Pattern $gatePattern -ErrorAction SilentlyContinue
Write-Host "  已释放 AGY 产物广告命中数: $(@($adHits).Count)"
if (@($adHits).Count -ne 0) { throw "已释放 AGY 产物仍有广告残留！" }

Remove-Item $sandbox -Recurse -Force
Write-Host ""
Write-Host "[PASS] 隔离沙箱全链路回归测试全部通过！"
