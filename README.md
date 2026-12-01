# Atmos — Real-Time Weather

A polished, responsive weather dashboard powered by OpenWeatherMap data.

## Features
- Live current conditions and 5-day forecast
- Hourly forecast and precipitation probability
- City search with location suggestions
- Browser geolocation with automatic fallback
- Air quality and pollutant measurements
- Celsius/Fahrenheit switching
- Saved favorite locations
- Country-aware live briefing for weather, local headlines, stocks, and gold
- Regional headline coverage counts and publisher-supplied article photos
- Animated Atmos AI assistant with current web search and weather context
- Responsive, accessible dashboard design

The briefing supports India, the United States, the United Kingdom, Canada,
Australia, Japan, Singapore, the United Arab Emirates, Germany, and France.
Headlines are linked to their publishers. Photos are displayed only when a feed
provides a secure image URL; missing publisher images are not replaced with
unrelated stock photography. Regional counts summarize fetched headlines and
are not Google Trends search-volume data or live market quotes.

Live headline freshness depends on public news feeds and the browser-side RSS
bridge. A GitHub Actions workflow refreshes a regional offline briefing every
six hours so recent stories remain available if a live feed is temporarily down.
The refresh resolves Google News links to their publisher articles and uses
publisher Open Graph images when available. Generic Google News logos and
reused image URLs are discarded; stories without a verified photo show a
clear placeholder instead.

## Atmos AI setup

The animated assistant uses OpenAI's Responses API with web search for current
answers. Its API key is kept in a Cloudflare Worker secret, never in the
GitHub Pages JavaScript. To enable it:

1. Create a Cloudflare account and install Wrangler (`npm install --global wrangler`).
2. From the `worker` folder, run `wrangler login`.
3. Store your OpenAI key as a Worker secret with `wrangler secret put OPENAI_API_KEY`.
   Do not paste the key into chat or commit it to Git.
4. Deploy the Worker with `wrangler deploy` and note its `workers.dev` URL.
5. Set `AI_CHAT_ENDPOINT` in `script.js` to that URL followed by `/chat`, then
   publish the site. `ALLOWED_ORIGIN` in `worker/wrangler.toml` is already set
   to this GitHub Pages site; update it if you change the site's origin.

The Worker limits each client IP to 12 requests per minute per Cloudflare
location. This helps control usage but is not full authentication; monitor
OpenAI usage and set an API spending limit. Chat messages and the displayed
city/weather snapshot are sent to OpenAI through Cloudflare to produce answers.
Precise coordinates and chat history are not saved by the app. Live answers can
include clickable web sources; AI responses may still be inaccurate.

## Live demo
https://varnitasthana.github.io/Atmos-The-Real-Time-Weather-App/

## Stack
- HTML5
- Modern CSS
- Vanilla JavaScript
- OpenWeatherMap APIs
- GitHub Pages

## Privacy
Browser geolocation is requested only after the page loads. Precise coordinates
are used for weather requests but are not sent to Atmos AI. When the assistant
is enabled, the displayed city/weather snapshot and recent chat messages are
sent through the Cloudflare Worker to OpenAI; chat history is kept in memory
only and is not saved by the app.

