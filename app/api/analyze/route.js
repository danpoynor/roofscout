import { NextResponse } from "next/server";
import {
  MODEL,
  geocode,
  fetchImagery,
  analyzeWithClaude,
  demoAnalysis,
  hasLiveKey,
} from "@/lib/analyze";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET() {
  return NextResponse.json({
    mode: hasLiveKey() ? "live" : "demo",
    model: hasLiveKey() ? MODEL : null,
  });
}

export async function POST(req) {
  let address = "";
  try {
    const body = await req.json();
    address = typeof body?.address === "string" ? body.address.trim() : "";
  } catch {
    address = "";
  }
  if (address.length < 6) {
    return NextResponse.json({ error: "Enter a street address." }, { status: 400 });
  }

  try {
    const geo = await geocode(address);
    if (!geo) {
      return NextResponse.json(
        { error: "Could not find that address. Try adding the city, state, and ZIP." },
        { status: 404 }
      );
    }

    const img = await fetchImagery(geo.lat, geo.lng);

    let analysis;
    let mode;
    if (hasLiveKey()) {
      try {
        analysis = await analyzeWithClaude({
          address: geo.matchedAddress,
          imageBase64: img.base64,
          precision: geo.precision,
        });
        mode = "live";
      } catch (err) {
        console.error("Claude analysis failed, using demo analysis instead:", err);
        analysis = demoAnalysis(address);
        mode = "demo-fallback";
      }
    } else {
      analysis = demoAnalysis(address);
      mode = "demo";
    }

    return NextResponse.json({
      id: crypto.randomUUID(),
      inputAddress: address,
      matchedAddress: geo.matchedAddress,
      lat: geo.lat,
      lng: geo.lng,
      geocoder: geo.source,
      precision: geo.precision,
      imageDataUrl: `data:image/jpeg;base64,${img.base64}`,
      imageryUrl: img.url,
      mode,
      model: mode === "live" ? MODEL : null,
      analysis,
      scannedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { error: err?.message || "Scan failed. Please try again." },
      { status: 500 }
    );
  }
}
