import { NextResponse } from "next/server";
import {
  MODEL,
  geocode,
  fetchNeighborhoodImagery,
  analyzeNeighborhoodWithClaude,
  demoNeighborhood,
  hasLiveKey,
  reverseGeocode,
  pctToLatLng,
} from "@/lib/analyze";

export const runtime = "nodejs";
export const maxDuration = 60;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
    const img = await fetchNeighborhoodImagery(geo.lat, geo.lng);

    let result;
    let mode;
    if (hasLiveKey()) {
      try {
        result = await analyzeNeighborhoodWithClaude({ address: geo.matchedAddress, imageBase64: img.base64 });
        mode = "live";
      } catch (err) {
        console.error("Neighborhood analysis failed, using demo:", err);
        result = demoNeighborhood();
        mode = "demo-fallback";
      }
    } else {
      result = demoNeighborhood();
      mode = "demo";
    }

    // Turn each flagged position into coordinates and, where possible, a street address.
    const flagged = [];
    for (let i = 0; i < result.flagged.length; i++) {
      const f = result.flagged[i];
      const x = Math.max(0, Math.min(100, Number(f.x_pct) || 0));
      const y = Math.max(0, Math.min(100, Number(f.y_pct) || 0));
      const { lat, lng } = pctToLatLng(img.bbox, x, y);
      let addr = null;
      try {
        if (i > 0) await sleep(1100);
        addr = await reverseGeocode(lat, lng);
      } catch {
        addr = null;
      }
      flagged.push({ ...f, x_pct: x, y_pct: y, lat, lng, address: addr });
    }

    return NextResponse.json({
      id: crypto.randomUUID(),
      inputAddress: address,
      matchedAddress: geo.matchedAddress,
      lat: geo.lat,
      lng: geo.lng,
      imageDataUrl: `data:image/jpeg;base64,${img.base64}`,
      imageryUrl: img.url,
      mode,
      model: mode === "live" ? MODEL : null,
      summary: result.summary,
      roofs_seen_estimate: result.roofs_seen_estimate,
      flagged,
      scannedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: err?.message || "Neighborhood scan failed." }, { status: 500 });
  }
}
