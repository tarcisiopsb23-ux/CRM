$filePath = "c:\automacoes\C8 Control\supabase\functions\c8-forgot-password\index.ts"
$content = Get-Content $filePath -Raw -Encoding UTF8
$lines = $content -split "`n"

# Remove lines 293..319 (0-indexed) which are:
#   // Build HTML
#   let html = "";
#   let subject = "...";
#   (blank)
#   const tmpl = ...
#   if (tmpl) { ... } else { ... }
# Replace them with the direct inline version

$before = $lines[0..292]
$after  = $lines[320..($lines.Count - 1)]

$newLines = @(
    '      // Build HTML'
    '      let html = `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px">'
    '  <h2 style="color:#2D8CC7">Redefini&#xE7;&#xE3;o de senha &#x2014; C8 Control</h2>'
    '  <p>Ol&#xE1;, <strong>${target.clientName}</strong>!</p>'
    '  <p>Clique no bot&#xE3;o abaixo para redefinir sua senha (v&#xE1;lido por 1 hora):</p>'
    '  <div style="margin:24px 0;text-align:center">'
    '    <a href="${target.link}" style="background:#2D8CC7;color:white;padding:14px 32px;text-decoration:none;border-radius:8px;font-weight:bold;font-size:15px;display:inline-block">Redefinir minha senha</a>'
    '  </div>'
    '  <p style="color:#64748b;font-size:13px">Se voc&#xEA; n&#xE3;o solicitou a redefini&#xE7;&#xE3;o, ignore este e-mail.</p>'
    '</div>`;'
    "      const subject = 'Redefinição de senha — C8 Control';"
)

$combined = $before + $newLines + $after
$newContent = $combined -join "`n"
Set-Content $filePath -Value $newContent -NoNewline -Encoding UTF8
Write-Output "Done"
