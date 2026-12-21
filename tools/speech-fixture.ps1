$ErrorActionPreference='Stop'
$dir=Join-Path (Get-Location).Path 'tools\check\spoken-test'
if(!(Test-Path -LiteralPath $dir)){New-Item -ItemType Directory -Path $dir | Out-Null}
Add-Type -AssemblyName System.Speech
$voice=New-Object -TypeName System.Speech.Synthesis.SpeechSynthesizer
try{
    $voice.SelectVoice("Microsoft Irina Desktop")
    $voice.Rate=1
    $text=@('Сначала выберем лучшие дубли.','Стоп.','Сначала выберем лучшие дубли.','Теперь добавим субтитры и музыку.')
    for($i=0;$i -lt $text.Count;$i++){
        $file=Join-Path $dir ("voice"+$i+".wav")
        $voice.SetOutputToWaveFile($file)
        $voice.Speak($text[$i])
        $voice.SetOutputToNull()
    }
}finally{$voice.Dispose()}
$video=Join-Path $dir 'source.mp4'
ffmpeg -hide_banner -loglevel error -y -f lavfi -i "color=c=0x2B2740:size=960x540:rate=30" -i (Join-Path $dir 'voice0.wav') -i (Join-Path $dir 'voice1.wav') -i (Join-Path $dir 'voice2.wav') -i (Join-Path $dir 'voice3.wav') -filter_complex '[1:a]apad=pad_dur=1.35[a];[2:a]apad=pad_dur=1.12[b];[3:a]apad=pad_dur=1.3[c];[a][b][c][4:a]concat=n=4:v=0:a=1,volume=4dB[aud]' -map '0:v:0' -map '[aud]' -c:v libx264 -preset ultrafast -pix_fmt yuv420p -c:a aac -ar 48000 -ac 2 -shortest $video
if($LASTEXITCODE -ne 0){throw 'Could not create the fixture'}
ffprobe -v error -show_entries format=duration -of csv=p=0 $video
