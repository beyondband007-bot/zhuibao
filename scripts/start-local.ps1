param(
  [string]$ImageName = "clipforge-local:server-config",
  [string]$ContainerName = "clipforge",
  [int]$Port = 3000,
  [string]$AptMirror = "mirrors.aliyun.com",
  [string]$NpmRegistry = "https://registry.npmmirror.com"
)

$ErrorActionPreference = "Stop"

$repoDir = Split-Path -Parent $PSScriptRoot
$aiWorkspaceName = "AI$([char]0x5DE5)$([char]0x4F5C)$([char]0x53F0)"
$aiWorkspaceDir = Join-Path "D:\" $aiWorkspaceName
$rootEnvFile = Join-Path $aiWorkspaceDir ".env"
$backendEnvFile = Join-Path $aiWorkspaceDir "backend\.env"
$volumeName = "clipforge-data"

$allowedVariables = @(
  "QWEN_API_KEY",
  "QWEN_BASE_URL",
  "QWEN_MODEL",
  "DASHSCOPE_API_KEY",
  "KIE_API_KEY",
  "KIE_KEY",
  "ARK_API_KEY",
  "MINIMAX_API_KEY",
  "MINIMAX_BASE_URL",
  "MINIMAX_GROUP_ID",
  "CLIPFORGE_LLM_API_KEY",
  "CLIPFORGE_LLM_BASE_URL",
  "CLIPFORGE_LLM_MODEL",
  "CLIPFORGE_LLM_VISION_MODEL",
  "CLIPFORGE_VOLCENGINE_API_KEY",
  "CLIPFORGE_ALIBABA_API_KEY",
  "CLIPFORGE_KIE_API_KEY",
  "CLIPFORGE_KIE_BASE_URL",
  "CLIPFORGE_KIE_UPLOAD_BASE_URL",
  "CLIPFORGE_ARTICLE_IMAGE_PROVIDER",
  "CLIPFORGE_ARTICLE_IMAGE_MODEL",
  "CLIPFORGE_ARTICLE_IMAGE_RESOLUTION",
  "CLIPFORGE_KIE_IMAGE_RESOLUTION",
  "CLIPFORGE_TTS_API_KEY",
  "CLIPFORGE_TTS_BASE_URL",
  "CLIPFORGE_TTS_MODEL",
  "CLIPFORGE_TTS_VOICE",
  "CLIPFORGE_DEFAULT_IMAGE_MODEL",
  "CLIPFORGE_DEFAULT_VIDEO_MODEL"
)

function Import-SelectedDotEnv {
  param([string]$Path)

  if (-not (Test-Path -LiteralPath $Path)) {
    throw "Required env file not found: $Path"
  }

  foreach ($line in Get-Content -LiteralPath $Path) {
    if ($line -notmatch '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$') {
      continue
    }

    $name = $matches[1]
    if ($allowedVariables -notcontains $name) {
      continue
    }

    $value = $matches[2].Trim()
    if (
      $value.Length -ge 2 -and
      (($value.StartsWith('"') -and $value.EndsWith('"')) -or
       ($value.StartsWith("'") -and $value.EndsWith("'")))
    ) {
      $value = $value.Substring(1, $value.Length - 2)
    }

    if (-not [string]::IsNullOrWhiteSpace($value)) {
      [Environment]::SetEnvironmentVariable($name, $value, "Process")
    }
  }
}

Import-SelectedDotEnv -Path $rootEnvFile
Import-SelectedDotEnv -Path $backendEnvFile

$required = @("QWEN_API_KEY", "ARK_API_KEY", "DASHSCOPE_API_KEY", "MINIMAX_API_KEY")
foreach ($name in $required) {
  if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($name, "Process"))) {
    throw "Required variable is not configured: $name"
  }
}

Push-Location $repoDir
try {
  docker build `
    --build-arg "APT_MIRROR=$AptMirror" `
    --build-arg "NPM_REGISTRY=$NpmRegistry" `
    --tag $ImageName .
  if ($LASTEXITCODE -ne 0) {
    throw "Docker build failed"
  }

  $existing = docker ps -a --filter "name=^${ContainerName}$" --format "{{.Names}}"
  if ($existing -eq $ContainerName) {
    docker rm --force $ContainerName | Out-Null
    if ($LASTEXITCODE -ne 0) {
      throw "Unable to replace container: $ContainerName"
    }
  }

  $dockerArgs = @(
    "run",
    "--detach",
    "--name", $ContainerName,
    "--restart", "unless-stopped",
    "--publish", "${Port}:3000",
    "--volume", "${volumeName}:/data"
  )

  foreach ($name in $allowedVariables) {
    if (-not [string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($name, "Process"))) {
      $dockerArgs += @("--env", $name)
    }
  }

  $dockerArgs += $ImageName
  & docker @dockerArgs
  if ($LASTEXITCODE -ne 0) {
    throw "Docker run failed"
  }
} finally {
  Pop-Location
  foreach ($name in $allowedVariables) {
    [Environment]::SetEnvironmentVariable($name, $null, "Process")
  }
}
