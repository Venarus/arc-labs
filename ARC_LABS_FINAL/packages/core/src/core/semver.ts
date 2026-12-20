export interface SemVer {
  major: number;
  minor: number;
  patch: number;
}

const expression = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/;

export function parseSemVer(value: unknown): SemVer | null {
  if (typeof value !== 'string') return null;
  const match = expression.exec(value);
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

export function compareSemVer(a: SemVer, b: SemVer): number {
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch;
}

/**
 * A consumer built against contract `target` works on a host implementing
 * contract `host` when the MAJOR versions match and the host is not older
 * than the target (MINOR releases only add optional features).
 */
export function isContractCompatible(target: string, host: string): boolean {
  const targetVersion = parseSemVer(target);
  const hostVersion = parseSemVer(host);
  if (!targetVersion || !hostVersion) return false;
  return targetVersion.major === hostVersion.major && targetVersion.minor <= hostVersion.minor;
}
