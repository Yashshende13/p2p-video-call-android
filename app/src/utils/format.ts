import type {LocalAddress} from '../native/types';

/** 75 -> "01:15", 3725 -> "1:02:05" */
export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const two = (n: number) => (n < 10 ? `0${n}` : String(n));
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
}

/** Whole seconds from `now` until `at`, rounded up, never negative. */
export function secondsUntil(at: number | null, now: number): number | null {
  if (at === null) {
    return null;
  }
  return Math.max(0, Math.ceil((at - now) / 1000));
}

export function formatEndpoint(ip: string, port: number): string {
  return `${ip}:${port}`;
}

export function describeAddress(address: LocalAddress, port: number): string {
  return `${formatEndpoint(address.ip, port)} (${address.iface})`;
}
