<#
Makes the zip `pnpm mod-update` reads from an SF+ update: the .utoc, .ucas, .pak, .yml and .uplugin files,
without KModelLib (3D models, over 1 GB, never read), so it fits the 400 MB a file that staging takes.

Run it on the PC: drag the SF+ zip or its unzipped folder onto make-update-zip.cmd, or
  powershell -ExecutionPolicy Bypass -File make-update-zip.ps1 <zip or folder> [<output folder>]
It writes sfplus-<version>-update.zip next to the source (or in the output folder), and splits it into
byte-exact .part01, .part02... of 380,000,000 bytes if it is over 390,000,000. It reads the source only.
Works in Windows PowerShell 5.1 and PowerShell 7.
#>
param([Parameter(Mandatory = $true)][string]$Source, [string]$OutDir)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$Source = (Resolve-Path -LiteralPath $Source).Path
$isZip = -not (Test-Path -LiteralPath $Source -PathType Container)
if (-not $OutDir) { $OutDir = Split-Path -Parent $Source }
$keep = '\.(utoc|ucas|pak|yml|uplugin)$'
$skip = '(^|/)KModelLib/'

# Each file to take: its name in the new zip and a way to open it.
$items = New-Object System.Collections.ArrayList
if ($isZip) {
    $src = [System.IO.Compression.ZipFile]::OpenRead($Source)
    foreach ($e in $src.Entries) {
        $name = $e.FullName.Replace('\', '/')
        if ($name -match $keep -and $name -notmatch $skip) { [void]$items.Add(@{ Name = $name; Entry = $e }) }
    }
} else {
    $root = $Source.TrimEnd('\', '/')
    foreach ($f in Get-ChildItem -LiteralPath $root -Recurse -File) {
        $name = $f.FullName.Substring($root.Length + 1).Replace('\', '/')
        if ($name -match $keep -and $name -notmatch $skip) { [void]$items.Add(@{ Name = $name; Path = $f.FullName }) }
    }
}
function Open-Item($item) {
    if ($item.Entry) { return $item.Entry.Open() }
    return [System.IO.File]::OpenRead($item.Path)
}

$plugin = $items | Where-Object { $_.Name -match '(^|/)SatisfactoryPlus\.uplugin$' }
if (@($plugin).Count -ne 1) { throw "expected one SatisfactoryPlus.uplugin in $Source, found $(@($plugin).Count)" }
$reader = New-Object System.IO.StreamReader (Open-Item $plugin)
$version = ($reader.ReadToEnd() | ConvertFrom-Json).VersionName
$reader.Close()

$out = Join-Path $OutDir "sfplus-$version-update.zip"
if (Test-Path -LiteralPath $out) { throw "$out exists already" }
$zip = [System.IO.Compression.ZipFile]::Open($out, 'Create')
try {
    foreach ($item in $items) {
        $entry = $zip.CreateEntry($item.Name, [System.IO.Compression.CompressionLevel]::Optimal)
        $to = $entry.Open(); $from = Open-Item $item
        try { $from.CopyTo($to) } finally { $from.Close(); $to.Close() }
    }
} finally { $zip.Dispose(); if ($isZip) { $src.Dispose() } }

$size = (Get-Item -LiteralPath $out).Length
$hash = (Get-FileHash -LiteralPath $out -Algorithm SHA256).Hash.ToLower()
Write-Output "SF+ $version`: $($items.Count) files in $out, $size bytes, sha256 $hash"
if ($size -gt 390000000) {
    $part = 380000000; $buffer = New-Object byte[] 4194304; $in = [System.IO.File]::OpenRead($out); $i = 0
    try {
        while ($in.Position -lt $in.Length) {
            $i++; $name = '{0}.part{1:D2}' -f $out, $i; $o = [System.IO.File]::Create($name); $left = $part
            while ($left -gt 0) {
                $n = $in.Read($buffer, 0, [Math]::Min($buffer.Length, $left)); if ($n -le 0) { break }
                $o.Write($buffer, 0, $n); $left -= $n
            }
            $o.Close(); Write-Output "  $name, $((Get-Item -LiteralPath $name).Length) bytes"
        }
    } finally { $in.Close() }
    Write-Output "Stage the parts in order: pnpm mod-update takes them all and joins them."
}
