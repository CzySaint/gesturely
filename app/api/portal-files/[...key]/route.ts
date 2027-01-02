import { MAX_VIDEO_BYTES } from "@/lib/contribute/contract";
import { getPortal } from "@/lib/portal";
import { portalConfig } from "@/lib/portal/config";
import { guarded } from "@/lib/portal/http";
import { Refusal } from "@/lib/portal/service";
import { LocalStorage } from "@/lib/portal/storage";

// Plays the part of R2 for the local test copy. Online, files go straight to R2 and this is always 404.

type Context = { params: Promise<{ key: string[] }> };

async function open(request: Request, { params }: Context) {
  if (portalConfig().mode !== "local") throw new Refusal(404, "Not found.");
  const { storage } = await getPortal();
  const key = (await params).key.join("/");
  if (!(storage instanceof LocalStorage)) throw new Refusal(404, "Not found.");
  const type = request.headers.get("content-type");
  if (!storage.allowed(request.method, key, new URL(request.url).searchParams, type)) throw new Refusal(403, "This address is not valid or has expired.");
  return { storage, key, type: type ?? "" };
}

export const PUT = (request: Request, context: Context) =>
  guarded("portal-files", async () => {
    const { storage, key, type } = await open(request, context);
    const announced = Number(new URL(request.url).searchParams.get("bytes"));
    if (announced > MAX_VIDEO_BYTES || Number(request.headers.get("content-length")) !== announced) throw new Refusal(403, "The size does not match.");
    const data = new Uint8Array(await request.arrayBuffer());
    if (data.byteLength !== announced) throw new Refusal(403, "The size does not match.");
    return new Response(null, { status: (await storage.write(key, data, type)) === "exists" ? 412 : 200 });
  });

export const GET = (request: Request, context: Context) =>
  guarded("portal-files", async () => {
    const { storage, key } = await open(request, context);
    const file = await storage.head(key);
    if (!file) throw new Refusal(404, "Not found.");
    const data = (await storage.read(key)) as Uint8Array<ArrayBuffer>;
    const headers = { "Content-Type": file.contentType, "Cache-Control": "private, no-store", "Accept-Ranges": "bytes" };
    // Safari plays a video only if it can ask for parts of it.
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get("range") ?? "");
    if (!range) return new Response(data, { headers });
    const start = Number(range[1]);
    const end = Math.min(range[2] ? Number(range[2]) : file.bytes - 1, file.bytes - 1);
    if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${file.bytes}` } });
    return new Response(data.slice(start, end + 1), { status: 206, headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${file.bytes}` } });
  });
