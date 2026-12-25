# endue CLI: expose the packaged commands for this PowerShell session (ADR 0446).
# -Persist also adds this folder to your PATH, for every terminal you open from now on.
param([switch]$Persist)
$ErrorActionPreference = 'Stop'
foreach ($name in 'endue', 'desk') {
    $owned = Join-Path $PSScriptRoot "$name.exe"
    if (-not (Test-Path -LiteralPath $owned -PathType Leaf)) {
        throw "Missing packaged command: $owned"
    }
    $active = Get-Command $name -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($active -and ($active.CommandType -ne 'Application' -or $active.Path -ne $owned)) {
        throw "$name already resolves to $($active.Definition). Run $owned directly."
    }
}
if (($env:PATH -split ';') -notcontains $PSScriptRoot) {
    $env:PATH = "$PSScriptRoot;$env:PATH"
}
if ($Persist) {
    # The registry keeps unexpanded entries such as %USERPROFILE%\bin as they are.
    $key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment')
    try {
        $saved = $key.GetValue('Path', '', 'DoNotExpandEnvironmentNames')
        $entries = @($saved -split ';' | Where-Object { $_ })
        if ($entries -contains $PSScriptRoot) {
            "endue and desk are on your PATH."
            return
        }
        $kind = if ($saved) { $key.GetValueKind('Path') } else { 'ExpandString' }
        $key.SetValue('Path', ((@($PSScriptRoot) + $entries) -join ';'), $kind)
    } finally {
        $key.Close()
    }
    # Setting a variable through .NET tells open programs that the environment changed.
    [Environment]::SetEnvironmentVariable('ENDUE_CLI_ACTIVATED', '1', 'User')
    [Environment]::SetEnvironmentVariable('ENDUE_CLI_ACTIVATED', $null, 'User')
    "Added $PSScriptRoot to your PATH. Open a new terminal to use endue and desk."
}
