declare module "autocannon" {
  export interface CannonResult {
    requests: { total: number; average: number };
    errors: number; non2xx: number;
    latency: { p2_5: number; p50: number; p97_5: number; p99: number };
  }
  interface Opts { url: string; connections: number; duration: number; headers?: Record<string,string>; }
  export function autocannon(opts: Opts, cb: (err: Error|null, res: CannonResult) => void): void;
}
