/** What the release scripts ask Windows: signatures of files, values of the registry, targets of shortcuts. */
import { spawnSync } from 'node:child_process';

/** Runs a PowerShell expression and returns what it gives back, as JSON; null when it gives nothing. */
export function askPowerShell(expression, environment = {}) {
  // The error stream is closed: a key that does not exist is an answer, not a failure.
  const script = `[Console]::OutputEncoding = [Text.Encoding]::UTF8\n$ErrorActionPreference = 'SilentlyContinue'\n${expression} | ConvertTo-Json -Compress -Depth 4`;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
    // PowerShell 7 hands its own module path down, with which Windows PowerShell cannot load its modules.
    env: { ...process.env, PSModulePath: '', ...environment },
  });
  const text = (result.stdout ?? '').trim();
  return text === '' ? null : JSON.parse(text);
}

/**
 * The Authenticode signature of a file. `signed` says that the file carries one; `trusted` that this
 * computer accepts it, which a certificate made for a trial never is.
 */
export function signatureOf(file) {
  const answer = askPowerShell(
    'Get-AuthenticodeSignature -LiteralPath $env:ARC_FILE | Select-Object @{n="status";e={"$($_.Status)"}}, @{n="subject";e={$_.SignerCertificate.Subject}}, @{n="timestamp";e={$null -ne $_.TimeStamperCertificate}}',
    { ARC_FILE: file },
  );
  if (!answer) return { signed: false, trusted: false, status: 'unknown', subject: null, timestamp: false };
  return { signed: Boolean(answer.subject), trusted: answer.status === 'Valid', status: answer.status, subject: answer.subject ?? null, timestamp: Boolean(answer.timestamp) };
}
