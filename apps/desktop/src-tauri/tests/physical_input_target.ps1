param(
    [Parameter(Mandatory = $true)][string]$Root,
    [Parameter(Mandatory = $true)][int]$Left,
    [Parameter(Mandatory = $true)][int]$Top,
    [Parameter(Mandatory = $true)][string]$Title
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$form = New-Object System.Windows.Forms.Form
$form.Text = $Title
$form.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
$form.Location = New-Object System.Drawing.Point($Left, $Top)
$form.Size = New-Object System.Drawing.Size(520, 260)
$form.TopMost = $true
$form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::FixedDialog
$form.MaximizeBox = $false
$form.MinimizeBox = $false

$textBox = New-Object System.Windows.Forms.TextBox
$textBox.Location = New-Object System.Drawing.Point(60, 55)
$textBox.Size = New-Object System.Drawing.Size(390, 30)
$button = New-Object System.Windows.Forms.Button
$button.Text = 'RemoteDesk safe click target'
$button.Location = New-Object System.Drawing.Point(140, 130)
$button.Size = New-Object System.Drawing.Size(240, 45)
$form.Controls.Add($textBox)
$form.Controls.Add($button)

$button.Add_Click({ [System.IO.File]::WriteAllText((Join-Path $Root 'clicked'), 'clicked') })
$textBox.Add_TextChanged({ [System.IO.File]::WriteAllText((Join-Path $Root 'text'), $textBox.Text) })
$form.Add_Shown({
    $form.Activate()
    $buttonPoint = $button.PointToScreen((New-Object System.Drawing.Point([int]($button.Width / 2), [int]($button.Height / 2))))
    $textPoint = $textBox.PointToScreen((New-Object System.Drawing.Point([int]($textBox.Width / 2), [int]($textBox.Height / 2))))
    $coordinates = @{
        handle = $form.Handle.ToInt64()
        buttonX = $buttonPoint.X
        buttonY = $buttonPoint.Y
        textX = $textPoint.X
        textY = $textPoint.Y
    } | ConvertTo-Json -Compress
    [System.IO.File]::WriteAllText((Join-Path $Root 'coordinates.json'), $coordinates)
})

$deadline = [DateTime]::UtcNow.AddSeconds(30)
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 100
$timer.Add_Tick({
    if ((Test-Path -LiteralPath (Join-Path $Root 'stop')) -or [DateTime]::UtcNow -ge $deadline) {
        $form.Close()
    }
})
$timer.Start()
[System.Windows.Forms.Application]::Run($form)
