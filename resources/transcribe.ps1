param([string]$AudioPath = $env:MURMUR_AUDIO_PATH)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$recognizer = $null
$recognizedId = 'murmur-recognized-' + [guid]::NewGuid().ToString('N')
$completedId = 'murmur-completed-' + [guid]::NewGuid().ToString('N')
try {
    Add-Type -AssemblyName System.Speech
    $installed = @([System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers())
    $chosen = $installed | Where-Object { $_.Culture.Name -eq 'en-US' } | Select-Object -First 1
    if (-not $chosen) { $chosen = $installed | Where-Object { $_.Culture.TwoLetterISOLanguageName -eq 'en' } | Select-Object -First 1 }
    if (-not $chosen) { throw 'Install a Windows English speech recognizer to use local dictation.' }
    $recognizer = New-Object System.Speech.Recognition.SpeechRecognitionEngine($chosen)
    $recognizer.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
    $recognizer.SetInputToWaveFile($AudioPath)
    $parts = New-Object 'System.Collections.Generic.List[string]'
    Register-ObjectEvent -InputObject $recognizer -EventName SpeechRecognized -SourceIdentifier $recognizedId | Out-Null
    Register-ObjectEvent -InputObject $recognizer -EventName RecognizeCompleted -SourceIdentifier $completedId | Out-Null
    $recognizer.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
    $finished = $false
    $deadline = [DateTime]::UtcNow.AddSeconds(75)
    while (-not $finished -and [DateTime]::UtcNow -lt $deadline) {
        Wait-Event -Timeout 1 | Out-Null
        foreach ($event in @(Get-Event -ErrorAction SilentlyContinue)) {
            if ($event.SourceIdentifier -eq $recognizedId) {
                $result = $event.SourceEventArgs.Result
                if ($result.Confidence -ge 0.15) { $parts.Add($result.Text) }
                Remove-Event -EventIdentifier $event.EventIdentifier
            } elseif ($event.SourceIdentifier -eq $completedId) {
                if ($null -ne $event.SourceEventArgs.Error) { throw $event.SourceEventArgs.Error }
                $finished = $true
                Remove-Event -EventIdentifier $event.EventIdentifier
            }
        }
    }
    if (-not $finished) { throw 'Dictation timed out. Try a shorter recording.' }
    @{ text = ($parts -join ' '); language = $chosen.Culture.Name } | ConvertTo-Json -Compress
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
} finally {
    Unregister-Event -SourceIdentifier $recognizedId -ErrorAction SilentlyContinue
    Unregister-Event -SourceIdentifier $completedId -ErrorAction SilentlyContinue
    if ($null -ne $recognizer) { $recognizer.Dispose() }
}
