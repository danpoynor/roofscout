# RoofScout

Turn satellite imagery into roofing leads.

RoofScout is a working prototype built for Stanford Continuing Studies TECH 41, Building AI Products Through Rapid Prototyping (Fall 2026). Enter any US street address and the app pulls a satellite image of the property, asks Claude to assess the roof the way a roofing estimator would, and turns the result into a lead card with a score, a priority, an estimated job range, and a draft letter to the homeowner. Saved leads go into a simple pipeline that can be sent to a contractor or exported as CSV. A contractor waitlist captures demand on the other side of the marketplace.

## Course Submission

The six page write up submitted for the course, with screenshots, business model, metrics, and limitations, is in [docs/TECH41-Final-Project-RoofScout-dan-poynor.pdf](docs/TECH41-Final-Project-RoofScout-dan-poynor.pdf).

## The Problem

Roofing contractors spend heavily on door knocking, mailers, and purchased lead lists that have no idea what condition a roof is in. Homeowners rarely look at their own roof until it leaks. Aerial imagery already exists for nearly every home, and vision models can now read it well enough to spot aging, patching, staining, and debris. Putting those two things together creates a pre qualified lead before anyone has to climb a ladder.

## How It Works

1. Geocode. The address is resolved to coordinates with OpenStreetMap Nominatim, falling back to the US Census Geocoder. Both are free and need no API key.
2. Pull imagery. An 800 by 800 satellite image covering roughly 215 feet around the point is fetched from the Esri World Imagery export service.
3. AI assessment. The image and address go to Claude with a system prompt that frames it as a roofing lead analyst and asks for a strict JSON result. The result includes a 0 to 100 condition score, a Hot, Warm, or Cold lead priority, observations, visible issues, material and age guesses, an estimated roof area and job range, a confidence level, a homeowner proposal letter, and a one line contractor pitch.
4. Deliver the lead. The result renders as a lead card. Users can edit the proposal, save the lead, mark it sent to a contractor, and export the pipeline.

If no Anthropic API key is configured, the app runs in demo mode and returns a deterministic simulated assessment so the full flow can still be demonstrated. The header pill shows which mode is active.

## Neighborhood Scan

The Neighborhood tab pulls a wider view, about 650 feet across, and asks Claude to review every rooftop in it and circle up to six that look like they need attention, worst first. Each circle is reverse geocoded with Nominatim to a street address, and a Scan this roof button runs the detailed analysis on it. Circle positions are the model's estimate of where each roof sits in the image and can be off by a house, which is why each one is matched to an address and can be rescanned up close.

## Things to Try

1. Open the live app. The pill in the header should read AI: Live.
2. On the Scan tab, click a sample address chip and press Scan roofs.
3. Add your own address, or several addresses one per line.
4. Edit the homeowner letter, copy it, then save it as a lead.
5. Open Neighborhood, press Scan neighborhood, then press Scan this roof on circle 1.
6. Open Leads, mark a lead as sent, and export the CSV.
7. Open Contractors and join the waitlist.

## Stack

- Next.js 15 (App Router) deployed on Vercel
- Two serverless routes, `app/api/analyze/route.js` for one roof and `app/api/neighborhood/route.js` for a street
- Claude vision through the official `@anthropic-ai/sdk`
- Esri World Imagery for satellite tiles
- OpenStreetMap Nominatim and US Census Geocoder for geocoding
- Browser localStorage for the prototype's lead pipeline and contractor waitlist

## Run Locally

```bash
npm install
cp .env.example .env.local   # add ANTHROPIC_API_KEY for live analysis
npm run dev
```

Open http://localhost:3000.

## Deploy

```bash
npx vercel --prod
```

Live at https://roofscout-zeta.vercel.app

Set `ANTHROPIC_API_KEY` in the Vercel project's environment variables to enable live analysis. `CLAUDE_MODEL` is optional and defaults to `claude-sonnet-5-5`.

## Business Model Options

- Pay per lead. Contractors buy Hot and Warm leads individually or subscribe to a territory. Lowest friction. Quotes stay approximate because each contractor prices their own work.
- Partner contractors. Sign contractors to agreed price schedules per market, the way a paving franchise works. RoofScout can then send homeowners near exact quotes and the contractor receives a job that is already priced and pre sold.

The same engine extends to other trades that can be qualified from above. Patio and deck shade structures, parking lot repaving and restriping, pool installs, landscaping, and rooftop solar.

## Known Limitations

- Satellite imagery cannot see under eaves, inside gutters, or beneath tarps. Scores are estimates and the proposal always offers an in person inspection.
- Esri imagery dates vary by area and can be a few years old.
- The Census geocoder interpolates along the street centerline, so the point can land in front of the house. The prompt tells Claude the target is the nearest rooftop to center, and the UI draws a crosshair at that point.
- Leads and waitlist entries live in the browser's localStorage. A real product would use a database and authentication.
- No rate limiting or abuse protection on the API route.

## AI Use Disclosure

This project was built with Claude Code (Anthropic) acting as a pair programmer, including scaffolding, the analysis prompt, the UI, and this README. Roof assessments inside the app are produced by Claude at request time. All course material was authored by the student and the design decisions, product idea, and business framing are the student's own.

## Author

Dan Poynor, December 2026.
