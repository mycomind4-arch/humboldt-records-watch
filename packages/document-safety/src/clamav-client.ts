import { createConnection } from "node:net";
import type { Readable } from "node:stream";
import { DEFAULT_MAX_CAPTURE_BYTES } from "@records-watch/object-storage";

export type ScanResult =
  | { status: "clean" }
  | { status: "infected"; signature: string }
  | { status: "scan_failed"; error: string };

export interface MalwareScanner {
  scan(stream: Readable): Promise<ScanResult>;
}

export interface ClamAvOptions {
  host: string;
  port: number;
  timeoutMs?: number;
  maxBytes?: number;
}

export class ClamAvClient implements MalwareScanner {
  constructor(private readonly options: ClamAvOptions) {}

  async scan(stream: Readable): Promise<ScanResult> {
    const timeoutMs = this.options.timeoutMs ?? 10_000;
    const maxBytes = this.options.maxBytes ?? DEFAULT_MAX_CAPTURE_BYTES;
    return new Promise<ScanResult>((resolve) => {
      let settled = false;
      let response = "";
      let total = 0;
      const socket = createConnection({ host: this.options.host, port: this.options.port });
      const finish = (result: ScanResult) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        resolve(result);
      };
      socket.setTimeout(timeoutMs, () => finish({ status: "scan_failed", error: "scanner timeout" }));
      socket.on("error", (error) => finish({ status: "scan_failed", error: error.message }));
      socket.on("data", (chunk) => { response += chunk.toString("utf8"); });
      socket.on("end", () => {
        const normalized = response.replace(/\0/g, "").trim();
        if (normalized.endsWith("OK")) finish({ status: "clean" });
        else if (normalized.includes("FOUND")) {
          const signature = normalized.replace(/^stream:\s*/i, "").replace(/\s+FOUND$/i, "");
          finish({ status: "infected", signature });
        } else finish({ status: "scan_failed", error: normalized || "empty scanner response" });
      });
      socket.on("connect", async () => {
        try {
          socket.write("zINSTREAM\0");
          for await (const chunk of stream) {
            const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
            total += buffer.byteLength;
            if (total > maxBytes) {
              finish({ status: "scan_failed", error: "capture exceeds maximum byte limit" });
              return;
            }
            const length = Buffer.allocUnsafe(4);
            length.writeUInt32BE(buffer.byteLength, 0);
            socket.write(length);
            socket.write(buffer);
          }
          socket.end(Buffer.alloc(4));
        } catch (error) {
          finish({ status: "scan_failed", error: error instanceof Error ? error.message : "scanner stream failure" });
        }
      });
    });
  }
}

export async function scanStream(stream: Readable, options: ClamAvOptions): Promise<ScanResult> {
  return new ClamAvClient(options).scan(stream);
}
