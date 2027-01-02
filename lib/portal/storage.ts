import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, open, readFile, rename, rm, rmdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { AwsV4Signer } from "aws4fetch";

export const PUT_SECONDS = 15 * 60;
export const GET_SECONDS = 5 * 60;

/** A one-time place to send a file to. The browser must send exactly these headers. */
export interface UploadTarget {
  url: string;
  headers: Record<string, string>;
}
export interface StoredFile {
  bytes: number;
  contentType: string;
}

/** Private file storage. Nothing in it can be opened without an address signed for a few minutes. */
export interface Storage {
  uploadTarget(key: string, file: StoredFile): Promise<UploadTarget>;
  downloadUrl(key: string): Promise<string>;
  head(key: string): Promise<StoredFile | null>;
  /** The whole file, or its first `bytes` */
  read(key: string, bytes?: number): Promise<Uint8Array>;
  /** Succeeds if the file is already gone */
  remove(key: string): Promise<void>;
}

const KEY = /^clips\/[0-9a-f-]{36}\/(video\.(webm|mp4)|landmarks\.json)$/;
export const validKey = (key: string) => KEY.test(key);

export interface R2Config {
  accountId: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export function r2Storage({ accountId, bucket, accessKeyId, secretAccessKey }: R2Config): Storage {
  const sign = async (method: string, key: string, seconds: number, headers: Record<string, string> = {}) => {
    if (!validKey(key)) throw new Error("Unknown kind of file");
    const url = `https://${accountId}.r2.cloudflarestorage.com/${bucket}/${key}?X-Amz-Expires=${seconds}`;
    const signer = new AwsV4Signer({
      url, method, headers, accessKeyId, secretAccessKey, service: "s3", region: "auto", signQuery: true,
      // Without this, aws4fetch leaves the type and size out of the signature.
      allHeaders: true,
    });
    return (await signer.sign()).url.toString();
  };
  // These headers are not signed, because Cloudflare may rewrite accept-encoding on the way.
  const ask = async (method: string, key: string, headers: Record<string, string> = {}) =>
    fetch(await sign(method, key, 60), {
      method, headers: { "accept-encoding": "identity", ...headers }, cache: "no-store", signal: AbortSignal.timeout(20_000),
    });
  const failed = (what: string, { status }: Response) => new Error(`R2 ${what} failed with status ${status}`);

  return {
    uploadTarget: async (key, { bytes, contentType }) => {
      // "if-none-match: *" means a file can be written once and never replaced, even by the same address.
      const headers = { "content-type": contentType, "if-none-match": "*" };
      // Browsers set content-length themselves and refuse to let a page set it, but it is signed here.
      return { url: await sign("PUT", key, PUT_SECONDS, { ...headers, "content-length": String(bytes) }), headers };
    },
    downloadUrl: (key) => sign("GET", key, GET_SECONDS),
    head: async (key) => {
      const response = await ask("HEAD", key);
      if (response.status === 404) return null;
      if (!response.ok) throw failed("check", response);
      const length = response.headers.get("content-length");
      if (length === null) throw failed("size check", response);
      return { bytes: Number(length), contentType: response.headers.get("content-type") ?? "" };
    },
    read: async (key, bytes) => {
      const response = await ask("GET", key, bytes ? { range: `bytes=0-${bytes - 1}` } : {});
      if (!response.ok) throw failed("read", response);
      return new Uint8Array(await response.arrayBuffer());
    },
    remove: async (key) => {
      const response = await ask("DELETE", key);
      if (!response.ok && response.status !== 404) throw failed("delete", response);
    },
  };
}

/** Files in a folder, behind signed addresses of this site. For trying the flow without Cloudflare. */
export class LocalStorage implements Storage {
  private readonly secret = randomBytes(32);

  constructor(private readonly folder: string, private readonly now: () => number = Date.now) {}

  private file(key: string): string {
    if (!validKey(key)) throw new Error("Unknown kind of file");
    return path.join(this.folder, key);
  }

  private token(method: string, key: string, expires: number, file?: StoredFile): string {
    return createHmac("sha256", this.secret).update([method, key, expires, file?.bytes, file?.contentType].join("\n")).digest("hex");
  }

  private address(method: string, key: string, seconds: number, file?: StoredFile): string {
    const expires = this.now() + seconds * 1000;
    const query = new URLSearchParams({ expires: String(expires), token: this.token(method, key, expires, file) });
    if (file) query.set("bytes", String(file.bytes));
    return `/api/portal-files/${key}?${query}`;
  }

  /** Whether a request to /api/portal-files carries a valid, unexpired address. */
  allowed(method: string, key: string, query: URLSearchParams, contentType: string | null): boolean {
    const expires = Number(query.get("expires"));
    if (!validKey(key) || !(expires > this.now())) return false;
    const file = method === "PUT" ? { bytes: Number(query.get("bytes")), contentType: contentType ?? "" } : undefined;
    const [given, wanted] = [query.get("token") ?? "", this.token(method, key, expires, file)].map((text) => Buffer.from(text));
    return given.length === wanted.length && timingSafeEqual(given, wanted);
  }

  async uploadTarget(key: string, file: StoredFile): Promise<UploadTarget> {
    this.file(key);
    return { url: this.address("PUT", key, PUT_SECONDS, file), headers: { "content-type": file.contentType, "if-none-match": "*" } };
  }
  async downloadUrl(key: string): Promise<string> {
    this.file(key);
    return this.address("GET", key, GET_SECONDS);
  }
  async write(key: string, data: Uint8Array, contentType: string): Promise<"written" | "exists"> {
    const file = this.file(key);
    if (await this.head(key)) return "exists";
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(`${file}.type`, contentType);
    // Renaming last means a broken upload never looks finished.
    await writeFile(`${file}.part`, data);
    await rename(`${file}.part`, file);
    return "written";
  }
  async head(key: string): Promise<StoredFile | null> {
    const file = this.file(key);
    try {
      return { bytes: (await stat(file)).size, contentType: await readFile(`${file}.type`, "utf8") };
    } catch {
      return null;
    }
  }
  async read(key: string, bytes?: number): Promise<Uint8Array> {
    if (!bytes) return readFile(this.file(key));
    const handle = await open(this.file(key));
    try {
      const { buffer, bytesRead } = await handle.read(new Uint8Array(bytes), 0, bytes, 0);
      return buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  }
  async remove(key: string): Promise<void> {
    const file = this.file(key);
    await Promise.all(["", ".type", ".part"].map((suffix) => rm(file + suffix, { force: true })));
    await rmdir(path.dirname(file)).catch(() => {}); // works only once the folder is empty
  }
}
