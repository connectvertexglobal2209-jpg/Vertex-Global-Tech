$port = 8085
$distFile = 'C:\Users\Dhaval\.gemini\antigravity\scratch\vertex-global-tech-gas\dist\index.html'
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$port/")
$listener.Start()
Write-Host "Vertex Global Tech Web App running at http://localhost:$port/"

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  $res = $ctx.Response
  $bytes = [System.IO.File]::ReadAllBytes($distFile)
  $res.ContentType = 'text/html; charset=utf-8'
  $res.ContentLength64 = $bytes.Length
  $res.OutputStream.Write($bytes, 0, $bytes.Length)
  $res.OutputStream.Close()
}
