import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { NextResponse, type NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MARKETING_ROOT = path.resolve(process.cwd(), "marketing-pages");

function resolveMarketingFile(slugParts: string[] | undefined): string | null {
  const safeSegments: string[] = [];
  for (const raw of slugParts ?? []) {
    const seg = decodeURIComponent(raw).toLowerCase();
    if (!seg || seg === "." || seg === ".." || seg.includes("/") || seg.includes("\\") || seg.includes("\0")) {
      return null;
    }
    safeSegments.push(seg);
  }

  const candidate =
    safeSegments.length === 0
      ? path.resolve(MARKETING_ROOT, "index.html.gz")
      : path.resolve(MARKETING_ROOT, ...safeSegments, "index.html.gz");

  // Strict path-traversal boundary check
  if (candidate !== MARKETING_ROOT && !candidate.startsWith(MARKETING_ROOT + path.sep)) {
    return null;
  }

  if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
    return null;
  }
  return candidate;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug?: string[] }> }
) {
  const { slug } = await context.params;
  const gzFile = resolveMarketingFile(slug);

  if (!gzFile) {
    return new NextResponse("Not Found", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const gzBuffer = fs.readFileSync(gzFile);
  const acceptEncoding = request.headers.get("accept-encoding") || "";

  if (/\bgzip\b/i.test(acceptEncoding)) {
    return new NextResponse(new Uint8Array(gzBuffer), {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Encoding": "gzip",
        Vary: "Accept-Encoding",
        "Cache-Control": "public, max-age=0, must-revalidate",
      },
    });
  }

  const htmlBuffer = zlib.gunzipSync(gzBuffer);
  return new NextResponse(new Uint8Array(htmlBuffer), {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      Vary: "Accept-Encoding",
      "Cache-Control": "public, max-age=0, must-revalidate",
    },
  });
}
